// Copyright 2024-2026 the original author or authors.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

package product

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"
)

const (
	// upstreamModelsTimeout keeps the console responsive: a slow provider falls
	// back to the static list instead of holding the request open.
	upstreamModelsTimeout = 3 * time.Second

	// upstreamModelsMaxBytes caps the response we are willing to parse.
	upstreamModelsMaxBytes = 1 << 20
)

// staticModelFallback is used when the upstream listing cannot be fetched, so
// the model picker still offers something usable. Callers get a warning
// alongside it and must not treat it as authoritative.
var staticModelFallback = map[string][]string{
	credentialTypeDashscope: {
		"qwen-max", "qwen-plus", "qwen-turbo", "qwen-long", "qwen-vl-max",
	},
	credentialTypeOpenAICompatible: {
		"gpt-4o", "gpt-4o-mini", "gpt-4.1", "gpt-4.1-mini",
	},
}

func (s *Server) registerModels(r gin.IRouter) {
	r.GET("/api/models", s.listModels)
}

func (s *Server) listModels(c *gin.Context) {
	owner := currentUserID(c)
	credID := strings.TrimSpace(c.Query("credentialId"))
	if credID == "" {
		writeTextErr(c, http.StatusBadRequest, "credentialId required")
		return
	}
	cred, secret, err := s.resolveCredentialSecret(c.Request.Context(), owner, credID)
	if err != nil {
		writeErr(c, http.StatusNotFound, "credential not found")
		return
	}
	if !supportedCredentialType(cred.Type) {
		writeTextErr(c, http.StatusBadRequest, "credential type does not provide models")
		return
	}
	baseURL := cred.effectiveBaseURL()
	if baseURL == "" {
		c.JSON(http.StatusOK, staticModelsResponse(cred, "credential has no endpoint configured"))
		return
	}
	if err := assertRoutableBaseURL(baseURL); err != nil {
		// Do not turn an explicitly blocked destination into a harmless-looking
		// static fallback: callers must be able to distinguish policy rejection.
		c.JSON(http.StatusBadRequest, gin.H{"error": "model_ssrf_blocked", "message": "model endpoint is not allowed"})
		return
	}
	models, err := s.fetchUpstreamModels(c.Request.Context(), baseURL, secret)
	if err != nil {
		c.JSON(http.StatusOK, staticModelsResponse(cred, err.Error()))
		return
	}
	out := []gin.H{}
	for _, id := range models {
		out = append(out, gin.H{"id": id, "name": id})
	}
	c.JSON(http.StatusOK, gin.H{
		"credentialId": cred.CredentialID,
		"provider":     cred.Type,
		"baseUrl":      baseURL,
		"source":       "upstream",
		"models":       out,
	})
}

func staticModelsResponse(cred credentialRow, reason string) gin.H {
	out := []gin.H{}
	for _, id := range staticModelFallback[cred.Type] {
		out = append(out, gin.H{"id": id, "name": id})
	}
	return gin.H{
		"credentialId": cred.CredentialID,
		"provider":     cred.Type,
		"baseUrl":      cred.effectiveBaseURL(),
		"source":       "static",
		"warning":      "upstream model listing unavailable, showing built-in defaults: " + reason,
		"models":       out,
	}
}

// fetchUpstreamModels calls GET {baseURL}/models and returns the model ids.
// The request is bounded on every axis a hostile or misconfigured endpoint could
// abuse: a short timeout, no redirects, a response size cap, and a dialer that
// refuses to connect to internal addresses.
func (s *Server) fetchUpstreamModels(ctx context.Context, baseURL, secret string) ([]string, error) {
	if err := assertRoutableBaseURL(baseURL); err != nil {
		return nil, err
	}
	endpoint := strings.TrimRight(baseURL, "/") + "/models"
	reqCtx, cancel := context.WithTimeout(ctx, upstreamModelsTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, fmt.Errorf("invalid endpoint")
	}
	req.Header.Set("Accept", "application/json")
	if secret != "" {
		req.Header.Set("Authorization", "Bearer "+secret)
	}
	resp, err := guardedHTTPClient(upstreamModelsTimeout).Do(req)
	if err != nil {
		return nil, fmt.Errorf("request failed")
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return nil, fmt.Errorf("upstream returned %s", resp.Status)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, upstreamModelsMaxBytes))
	if err != nil {
		return nil, fmt.Errorf("cannot read response")
	}
	var parsed struct {
		Data []struct {
			ID string `json:"id"`
		} `json:"data"`
		Models []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"models"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, fmt.Errorf("unexpected response body")
	}
	ids := []string{}
	seen := map[string]bool{}
	add := func(id string) {
		id = strings.TrimSpace(id)
		if id == "" || seen[id] {
			return
		}
		seen[id] = true
		ids = append(ids, id)
	}
	for _, m := range parsed.Data {
		add(m.ID)
	}
	for _, m := range parsed.Models {
		if m.ID != "" {
			add(m.ID)
		} else {
			add(m.Name)
		}
	}
	if len(ids) == 0 {
		return nil, fmt.Errorf("upstream listed no models")
	}
	return ids, nil
}

// validateBaseURLShape checks that a stored baseUrl is a plain http(s) URL. It
// deliberately says nothing about routability: a private endpoint is a valid
// thing to register, because the data plane — not the control plane — is what
// ultimately calls it.
func validateBaseURLShape(raw string) error {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return fmt.Errorf("baseUrl is not a valid URL")
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return fmt.Errorf("baseUrl must use http or https")
	}
	if u.Hostname() == "" {
		return fmt.Errorf("baseUrl must include a host")
	}
	if u.User != nil {
		return fmt.Errorf("baseUrl must not embed credentials")
	}
	return nil
}

// assertRoutableBaseURL is the SSRF gate on the control plane's own outbound
// fetches. It runs before the request so the caller gets a specific error;
// guardedHTTPClient re-checks at dial time to close the DNS-rebinding window.
func assertRoutableBaseURL(raw string) error {
	if err := validateBaseURLShape(raw); err != nil {
		return err
	}
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return fmt.Errorf("baseUrl is not a valid URL")
	}
	host := u.Hostname()
	if isBlockedHostname(host) {
		return fmt.Errorf("baseUrl host is not routable from the control plane")
	}
	if ip := net.ParseIP(host); ip != nil && !isPublicIP(ip) {
		return fmt.Errorf("baseUrl host is not routable from the control plane")
	}
	return nil
}

func isBlockedHostname(host string) bool {
	h := strings.ToLower(strings.TrimSuffix(host, "."))
	switch h {
	case "localhost", "metadata", "metadata.google.internal":
		return true
	}
	return strings.HasSuffix(h, ".localhost") || strings.HasSuffix(h, ".internal") ||
		strings.HasSuffix(h, ".local")
}

// isPublicIP reports whether an address is safe to dial from the control plane.
// net.IP.IsPrivate misses carrier-grade NAT, the IPv4 metadata range and
// reserved space, so those are checked explicitly.
func isPublicIP(ip net.IP) bool {
	if ip == nil || ip.IsUnspecified() || ip.IsLoopback() || ip.IsPrivate() ||
		ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() ||
		ip.IsInterfaceLocalMulticast() || ip.IsMulticast() {
		return false
	}
	if v4 := ip.To4(); v4 != nil {
		switch {
		case v4[0] == 100 && v4[1] >= 64 && v4[1] <= 127: // 100.64.0.0/10 CGNAT
			return false
		case v4[0] == 192 && v4[1] == 0 && v4[2] == 0: // 192.0.0.0/24 IETF protocol assignments
			return false
		case v4[0] == 198 && (v4[1] == 18 || v4[1] == 19): // 198.18.0.0/15 benchmarking
			return false
		case v4[0] >= 240: // 240.0.0.0/4 reserved + broadcast
			return false
		}
		return true
	}
	// Unique-local and documentation prefixes have no IsPrivate equivalent.
	if len(ip) == net.IPv6len && (ip[0]&0xfe) == 0xfc {
		return false
	}
	return true
}

// guardedHTTPClient builds a client whose dialer refuses internal addresses and
// which never follows redirects, so an upstream cannot bounce the request onto
// the cluster network.
func guardedHTTPClient(timeout time.Duration) *http.Client {
	dialer := &net.Dialer{
		Timeout: timeout,
		Control: func(network, address string, _ syscall.RawConn) error {
			host, _, err := net.SplitHostPort(address)
			if err != nil {
				return fmt.Errorf("blocked address %q", address)
			}
			ip := net.ParseIP(host)
			if ip == nil || !isPublicIP(ip) {
				return fmt.Errorf("blocked address %q", address)
			}
			return nil
		},
	}
	return &http.Client{
		Timeout: timeout,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return fmt.Errorf("redirects are not followed")
		},
		Transport: &http.Transport{
			DialContext:           dialer.DialContext,
			TLSHandshakeTimeout:   timeout,
			ResponseHeaderTimeout: timeout,
			DisableKeepAlives:     true,
		},
	}
}
