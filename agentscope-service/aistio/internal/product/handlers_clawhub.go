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
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

const (
	marketplaceTypeClawHub  = "clawhub"
	clawHubMarketplaceID    = "clawhub"
	clawHubDefaultBaseURL   = "https://clawhub.ai"
	clawHubDefaultLimit     = 20
	clawHubMaxLimit         = 200
	clawHubRequestTimeout   = 15 * time.Second
	clawHubMaxResponseBytes = 4 << 20
)

func builtinClawHubMarketplace() marketplaceRow {
	cfg := fmt.Sprintf(`{"baseUrl":%q}`, clawHubBaseURL())
	return marketplaceRow{
		MarketplaceID: clawHubMarketplaceID,
		Name:          "ClawHub",
		Type:          marketplaceTypeClawHub,
		ConfigJSON:    &cfg,
		Enabled:       true,
	}
}

func isBuiltinClawHub(id string) bool {
	return strings.EqualFold(strings.TrimSpace(id), clawHubMarketplaceID)
}

func clawHubBaseURL() string {
	if v := strings.TrimSpace(os.Getenv("CLAWHUB_BASE_URL")); v != "" {
		return strings.TrimRight(v, "/")
	}
	return clawHubDefaultBaseURL
}

func clawHubAPIToken() string {
	return strings.TrimSpace(os.Getenv("CLAWHUB_API_TOKEN"))
}

func clawHubAllowedHost(host string) bool {
	host = strings.ToLower(strings.TrimSpace(host))
	if host == "clawhub.ai" || strings.HasSuffix(host, ".clawhub.ai") {
		return true
	}
	u, err := url.Parse(clawHubBaseURL())
	return err == nil && strings.EqualFold(u.Hostname(), host)
}

func clampClawHubLimit(limit int) int {
	if limit <= 0 {
		return clawHubDefaultLimit
	}
	if limit > clawHubMaxLimit {
		return clawHubMaxLimit
	}
	return limit
}

func listClawHubSkills(ctx context.Context, q, cursor string, limit int) ([]map[string]any, *string, error) {
	limit = clampClawHubLimit(limit)
	params := url.Values{}
	params.Set("limit", fmt.Sprintf("%d", limit))
	path := "/api/v1/skills"
	if strings.TrimSpace(q) != "" {
		path = "/api/v1/search"
		params.Set("q", strings.TrimSpace(q))
	} else if strings.TrimSpace(cursor) != "" {
		params.Set("cursor", strings.TrimSpace(cursor))
	}
	body, err := clawHubGET(ctx, path, params)
	if err != nil {
		return nil, nil, err
	}
	return parseClawHubSkillPage(body, strings.TrimSpace(q) != "")
}

func parseClawHubSkillList(raw []byte) ([]map[string]any, error) {
	items, _, err := parseClawHubSkillPage(raw, false)
	return items, err
}

func parseClawHubSkillPage(raw []byte, search bool) ([]map[string]any, *string, error) {
	var payload struct {
		Items      []json.RawMessage `json:"items"`
		Results    []json.RawMessage `json:"results"`
		NextCursor *string           `json:"nextCursor"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return nil, nil, fmt.Errorf("clawhub: unexpected catalog body")
	}
	records := payload.Items
	if len(records) == 0 {
		records = payload.Results
	}
	out := []map[string]any{}
	for _, rec := range records {
		item, err := clawHubCardFromRecord(rec)
		if err != nil || item == nil {
			continue
		}
		out = append(out, item)
	}
	var next *string
	if !search {
		next = payload.NextCursor
		if next != nil && strings.TrimSpace(*next) == "" {
			next = nil
		}
	}
	return out, next, nil
}

func clawHubCardFromRecord(raw json.RawMessage) (map[string]any, error) {
	var item map[string]any
	if err := json.Unmarshal(raw, &item); err != nil {
		return nil, err
	}
	slug, _ := item["slug"].(string)
	slug = strings.TrimSpace(slug)
	if slug == "" {
		return nil, nil
	}
	version := ""
	switch latest := item["latestVersion"].(type) {
	case map[string]any:
		version, _ = latest["version"].(string)
	case string:
		version = latest
	}
	if version == "" {
		version, _ = item["version"].(string)
	}
	summary, _ := item["summary"].(string)
	if summary == "" {
		summary, _ = item["description"].(string)
	}
	var tags []string
	if topics, ok := item["topics"].([]any); ok {
		for _, t := range topics {
			if s, ok := t.(string); ok && s != "" {
				tags = append(tags, s)
			}
		}
	}
	author := ""
	if owner, ok := item["owner"].(map[string]any); ok {
		author, _ = owner["displayName"].(string)
		if author == "" {
			author, _ = owner["handle"].(string)
		}
	}
	if author == "" {
		if native, ok := item["native"].(map[string]any); ok {
			if owner, ok := native["owner"].(map[string]any); ok {
				author, _ = owner["displayName"].(string)
				if author == "" {
					author, _ = owner["handle"].(string)
				}
			}
		}
	}
	if handle, ok := item["ownerHandle"].(string); ok && author == "" {
		author = handle
	}
	var installs any
	if stats, ok := item["stats"].(map[string]any); ok {
		installs = stats["installs"]
		if installs == nil {
			installs = stats["downloads"]
		}
	}
	if installs == nil {
		installs = item["downloads"]
	}
	var updatedAt any
	if v, ok := item["updatedAt"].(float64); ok {
		updatedAt = int64(v)
	}
	return map[string]any{
		"name":        slug,
		"dirName":     slug,
		"description": summary,
		"type":        marketplaceTypeClawHub,
		"version":     strings.TrimSpace(version),
		"tags":        tags,
		"author":      author,
		"installs":    installs,
		"updatedAt":   updatedAt,
	}, nil
}

func fetchClawHubSkillMarkdown(ctx context.Context, slug string) (string, error) {
	slug = strings.TrimSpace(slug)
	if slug == "" {
		return "", fmt.Errorf("skill name required")
	}
	params := url.Values{}
	params.Set("path", "SKILL.md")
	body, err := clawHubGET(ctx, "/api/v1/skills/"+url.PathEscape(slug)+"/file", params)
	if err != nil {
		return "", err
	}
	text := strings.TrimSpace(string(body))
	if text == "" {
		return "", fmt.Errorf("clawhub returned empty SKILL.md")
	}
	return text, nil
}

func (s *Server) installClawHubMarketplaceSkill(ctx context.Context, owner, scopeType, scopeID, diskRoot, skillName string) error {
	md, err := fetchClawHubSkillMarkdown(ctx, skillName)
	if err != nil {
		return err
	}
	m := marketplaceRow{MarketplaceID: clawHubMarketplaceID, Type: marketplaceTypeClawHub}
	if err := s.writeSkillMarketplaceMeta(ctx, owner, scopeType, scopeID, diskRoot, m, skillName, map[string]any{
		"baseUrl": clawHubBaseURL(),
	}); err != nil {
		return err
	}
	return s.putWorkspaceFile(ctx, owner, scopeType, scopeID, "skills/"+skillName+"/SKILL.md", md, diskRoot)
}

func clawHubGET(ctx context.Context, path string, params url.Values) ([]byte, error) {
	endpoint := clawHubBaseURL() + path
	if len(params) > 0 {
		endpoint += "?" + params.Encode()
	}
	reqCtx, cancel := context.WithTimeout(ctx, clawHubRequestTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, fmt.Errorf("clawhub: invalid request")
	}
	req.Header.Set("Accept", "application/json, text/plain, */*")
	if token := clawHubAPIToken(); token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := clawHubHTTPClient().Do(req)
	if err != nil {
		return nil, fmt.Errorf("clawhub unreachable")
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, clawHubMaxResponseBytes))
	if err != nil {
		return nil, fmt.Errorf("clawhub: cannot read response")
	}
	if resp.StatusCode == http.StatusNotFound {
		return nil, fmt.Errorf("skill not found on ClawHub")
	}
	if resp.StatusCode >= 300 {
		return nil, fmt.Errorf("clawhub returned %s", resp.Status)
	}
	return body, nil
}

func clawHubHTTPClient() *http.Client {
	return &http.Client{
		Timeout: clawHubRequestTimeout,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 2 {
				return fmt.Errorf("too many redirects")
			}
			host := strings.ToLower(req.URL.Hostname())
			if !clawHubAllowedHost(host) {
				return fmt.Errorf("redirect host not allowed")
			}
			return nil
		},
	}
}
