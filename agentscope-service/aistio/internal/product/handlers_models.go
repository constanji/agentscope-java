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
// the model picker still offers something usable. Names match Python SDK
// `_models/*.yaml` cards — not a live provider catalog.
var staticModelFallback = map[string][]string{
	credentialTypeDashscope: {
		"qwen-plus", "qwen-flash", "qwen-long",
		"qwen3.8-max", "qwen3.7-plus", "qwen3.7-max", "qwen3.7-flash",
	},
	credentialTypeOpenAICompatible: {
		"gpt-4o", "gpt-4o-mini", "gpt-4.1", "gpt-4.1-mini",
	},
}

var staticModelsByHost = []struct {
	host   string
	models []string
}{
	{host: "deepseek.com", models: []string{
		"deepseek-chat", "deepseek-reasoner",
		"deepseek-v4-flash", "deepseek-v4-flash-vision-exp", "deepseek-v4-pro",
	}},
	{host: "moonshot.cn", models: []string{"kimi-k2.5", "kimi-k2.6", "moonshot-v1-128k"}},
	{host: "moonshot.ai", models: []string{"kimi-k2.5", "kimi-k2.6", "moonshot-v1-128k"}},
	{host: "x.ai", models: []string{"grok-3", "grok-3-mini", "grok-4.5"}},
	{host: "anthropic.com", models: []string{"claude-sonnet-4-5", "claude-opus-4-5", "claude-haiku-4-5"}},
	{host: "googleapis.com", models: []string{"gemini-2.5-flash", "gemini-2.5-pro", "gemini-3.5-flash"}},
	{host: "11434", models: []string{"qwen3.5-9b", "llama4", "deepseek-r1-14b"}},
}

func staticModelsFor(cred credentialRow) []string {
	if cred.Type == credentialTypeDashscope {
		return append([]string{}, staticModelFallback[credentialTypeDashscope]...)
	}
	haystack := strings.ToLower(cred.effectiveBaseURL())
	for _, entry := range staticModelsByHost {
		if strings.Contains(haystack, entry.host) {
			return append([]string{}, entry.models...)
		}
	}
	return append([]string{}, staticModelFallback[credentialTypeOpenAICompatible]...)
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
	for _, id := range staticModelsFor(cred) {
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

// fetchUpstreamModels lists models from an OpenAI-compatible base URL.
// Host-root bases (https://api.deepseek.com) must hit /v1/models first: the
// bare /models path is often a gateway 401, not the provider catalog.
func (s *Server) fetchUpstreamModels(ctx context.Context, baseURL, secret string) ([]string, error) {
	if err := assertRoutableBaseURL(baseURL); err != nil {
		return nil, err
	}
	var last error
	for _, endpoint := range openaiModelListURLs(baseURL) {
		ids, err := s.getUpstreamModelIDs(ctx, endpoint, secret)
		if err == nil {
			return ids, nil
		}
		last = err
	}
	if last == nil {
		return nil, fmt.Errorf("no model listing URL")
	}
	return nil, last
}

func openaiModelListURLs(baseURL string) []string {
	base := strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if base == "" {
		return nil
	}
	lower := strings.ToLower(base)
	if strings.HasSuffix(lower, "/v1") || strings.HasSuffix(lower, "/v1beta") ||
		strings.HasSuffix(lower, "/openai/v1") {
		return []string{base + "/models"}
	}
	return []string{base + "/v1/models", base + "/models"}
}

func (s *Server) getUpstreamModelIDs(ctx context.Context, endpoint, secret string) ([]string, error) {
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
		return nil, fmt.Errorf("request failed: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return nil, fmt.Errorf("authentication failed (%s)", resp.Status)
	}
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
		case isProxyFakeIPv4(v4):
			// Keep literal 198.18.0.0/15 out of stored baseUrl; the dialer
			// still allows it after DNS because Clash/Surge fake-ip uses it.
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

// isProxyFakeIPv4 reports Clash/Surge/Quantumult fake-ip (RFC 2544 198.18.0.0/15).
// Those resolvers hand out this range locally; the TUN device then intercepts
// the SYN. Treating it as "unroutable" makes every public LLM endpoint look down.
func isProxyFakeIPv4(v4 net.IP) bool {
	return v4 != nil && len(v4) == net.IPv4len && v4[0] == 198 && (v4[1] == 18 || v4[1] == 19)
}

func isProxyFakeIP(ip net.IP) bool {
	if ip == nil {
		return false
	}
	return isProxyFakeIPv4(ip.To4())
}

// guardDialAddress is the SSRF check applied to the resolved dial target.
// User-supplied literal IPs still go through isPublicIP (fake-ip blocked);
// DNS-resolved fake-ip is allowed so local proxies keep working.
func guardDialAddress(address string) error {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return fmt.Errorf("blocked address %q", address)
	}
	ip := net.ParseIP(host)
	if ip == nil {
		return fmt.Errorf("blocked address %q", address)
	}
	if isProxyFakeIP(ip) {
		return nil
	}
	if !isPublicIP(ip) {
		return fmt.Errorf("blocked address %q", address)
	}
	return nil
}

// guardedHTTPClient builds a client whose dialer refuses internal addresses and
// which never follows redirects, so an upstream cannot bounce the request onto
// the cluster network.
func guardedHTTPClient(timeout time.Duration) *http.Client {
	dialer := &net.Dialer{
		Timeout: timeout,
		Control: func(_network, address string, _ syscall.RawConn) error {
			return guardDialAddress(address)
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
