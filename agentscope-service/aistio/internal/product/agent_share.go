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
	"net/url"
	"path/filepath"
	"strings"

	"github.com/gin-gonic/gin"
)

const (
	shareTierOwner = "OWNER"
	shareTierEdit  = "EDIT"
	shareTierRun   = "RUN"
	shareTierClone = "CLONE"
)

func shareAllowsRun(tier string) bool {
	switch strings.ToUpper(strings.TrimSpace(tier)) {
	case shareTierOwner, shareTierEdit, shareTierRun, shareTierClone:
		return true
	default:
		return false
	}
}

func shareAllowsEdit(tier string) bool {
	switch strings.ToUpper(strings.TrimSpace(tier)) {
	case shareTierOwner, shareTierEdit:
		return true
	default:
		return false
	}
}

func shareAllowsClone(tier string) bool {
	switch strings.ToUpper(strings.TrimSpace(tier)) {
	case shareTierOwner, shareTierEdit, shareTierClone:
		return true
	default:
		return false
	}
}

func shareAllowsManageShares(tier string) bool {
	return strings.ToUpper(strings.TrimSpace(tier)) == shareTierOwner
}

// scrubURLForShare keeps only scheme+host so query tokens / userinfo never leave.
func scrubURLForShare(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return "[redacted]"
	}
	return u.Scheme + "://" + u.Host + "/…"
}

// scrubMcpServers removes connection secrets for shared viewers.
// Only name/type/transport/description and a redacted host hint remain —
// never headers/env/query/command/args or raw URLs with tokens.
func scrubMcpServers(raw any) any {
	list, ok := raw.([]any)
	if !ok {
		return []any{}
	}
	out := make([]any, 0, len(list))
	for _, item := range list {
		m, ok := item.(map[string]any)
		if !ok {
			continue
		}
		clean := gin.H{}
		for _, k := range []string{"name", "type", "transport", "description"} {
			if v, exists := m[k]; exists {
				clean[k] = v
			}
		}
		if u, ok := m["url"].(string); ok && strings.TrimSpace(u) != "" {
			clean["url"] = scrubURLForShare(u)
		}
		// command / args intentionally omitted — often carry --api-key secrets.
		out = append(out, clean)
	}
	return out
}

func scrubModelBinding(raw any) any {
	m, ok := raw.(map[string]any)
	if !ok || m == nil {
		return nil
	}
	clean := gin.H{}
	if v, ok := m["model"]; ok {
		clean["model"] = v
	}
	if v, ok := m["provider"]; ok {
		clean["provider"] = v
	}
	// credentialId / baseUrl belong to the owner; omit for shared viewers.
	return clean
}

func scrubVersionSnapshot(raw any) any {
	m, ok := raw.(map[string]any)
	if !ok || m == nil {
		return raw
	}
	out := make(map[string]any, len(m))
	for k, v := range m {
		out[k] = v
	}
	out["workspacePath"] = nil
	out["workspaceId"] = nil
	out["defaultVaultIds"] = []string{}
	out["defaultMemoryStoreIds"] = []string{}
	out["defaultEnvironmentId"] = nil
	if mcp, ok := out["mcpServers"]; ok {
		out["mcpServers"] = scrubMcpServers(mcp)
	}
	if mb, ok := out["modelBinding"]; ok {
		out["modelBinding"] = scrubModelBinding(mb)
	}
	return out
}

// toViewerJSON returns an agent payload appropriate for the caller's share tier.
// Owners receive the full DTO. Shared viewers never see workspace paths or MCP secrets.
func (a agentRow) toViewerJSON(tier string) gin.H {
	tier = strings.ToUpper(strings.TrimSpace(tier))
	if tier == "" || tier == shareTierOwner {
		out := a.toJSON()
		out["tierForCurrentUser"] = shareTierOwner
		return out
	}

	desc := ""
	if a.Description != nil {
		desc = *a.Description
	}
	category := ""
	if a.Category != nil {
		category = *a.Category
	}
	model := ""
	if a.Model != nil {
		model = *a.Model
	}

	out := gin.H{
		"id":                    a.AgentID,
		"name":                  a.Name,
		"description":           desc,
		"category":              category,
		"model":                 model,
		"scope":                 "user",
		"ownerId":               a.OwnerID,
		"version":               a.HeadVersion,
		"archivedAt":            nullMillis(a.ArchivedAt),
		"createdAt":             a.CreatedAt,
		"updatedAt":             a.UpdatedAt,
		"tierForCurrentUser":    tier,
		"workspacePath":         nil,
		"workspaceId":           nil,
		"defaultVaultIds":       []string{},
		"defaultMemoryStoreIds": []string{},
		"defaultEnvironmentId":  nil,
		"mcpServers":            []any{},
	}

	if shareAllowsEdit(tier) {
		system := ""
		if a.SysPrompt != nil {
			system = *a.SysPrompt
		}
		out["system"] = system
		out["maxIters"] = a.MaxIters
		out["tools"] = parseJSONRaw(deref(a.ToolsJSON))
		out["skills"] = parseJSONRaw(deref(a.SkillsJSON))
		out["mcpServers"] = scrubMcpServers(parseJSONRaw(deref(a.McpServersJSON)))
		out["modelBinding"] = scrubModelBinding(parseJSONRaw(deref(a.ModelBindingJSON)))
		if a.MultiagentJSON != nil && *a.MultiagentJSON != "" && *a.MultiagentJSON != "null" {
			out["multiagent"] = parseJSONRaw(*a.MultiagentJSON)
		}
	} else {
		// RUN / CLONE: enough to list and start a session, not enough to exfiltrate mounts.
		out["tools"] = []any{}
		out["skills"] = []any{}
		out["modelBinding"] = scrubModelBinding(parseJSONRaw(deref(a.ModelBindingJSON)))
		out["system"] = nil
		out["maxIters"] = a.MaxIters
	}
	return out
}

// resolveAgentAccess loads an agent for the viewer, returning the agent and share tier.
func (s *Server) resolveAgentAccess(ctx context.Context, viewer, agentID string) (agentRow, string, error) {
	a, err := s.loadAgent(ctx, viewer, agentID)
	if err == nil {
		return a, shareTierOwner, nil
	}
	a, err = s.loadAgentByID(ctx, agentID)
	if err != nil {
		return agentRow{}, "", err
	}
	tier, terr := s.shareTierForUser(ctx, a.OwnerID, a.AgentID, viewer)
	if terr != nil {
		return agentRow{}, "", terr
	}
	return a, strings.ToUpper(tier), nil
}

// assertSessionMountsOwned ensures env/vault/memory IDs belong to the session runner.
func (s *Server) assertSessionMountsOwned(ctx context.Context, owner, envID string, vaultIDs, memIDs []string) error {
	if strings.TrimSpace(envID) == "" {
		return errBadRequest
	}
	e, err := s.loadEnv(ctx, envID)
	if err != nil || e.OwnerID != owner || e.ArchivedAt != nil {
		return errForbiddenMount
	}
	for _, vid := range vaultIDs {
		vid = strings.TrimSpace(vid)
		if vid == "" {
			continue
		}
		var oid string
		err := s.db.Pool.QueryRow(ctx,
			`SELECT owner_id FROM vaults WHERE vault_id=$1 AND archived_at IS NULL`, vid).Scan(&oid)
		if err != nil || oid != owner {
			return errForbiddenMount
		}
	}
	for _, mid := range memIDs {
		mid = strings.TrimSpace(mid)
		if mid == "" {
			continue
		}
		var oid string
		err := s.db.Pool.QueryRow(ctx,
			`SELECT owner_id FROM memory_stores WHERE store_id=$1 AND archived_at IS NULL`, mid).Scan(&oid)
		if err != nil || oid != owner {
			return errForbiddenMount
		}
	}
	return nil
}

// cloneWorkspaceAllowExt is the closed set of text configs safe to fork across users.
var cloneWorkspaceAllowExt = map[string]bool{
	".md": true, ".txt": true, ".json": true, ".yaml": true, ".yml": true,
}

func clonePathLooksSensitive(rel string) bool {
	lower := strings.ToLower(filepath.ToSlash(rel))
	base := filepath.Base(lower)
	if strings.HasPrefix(base, ".env") {
		return true
	}
	for _, needle := range []string{"secret", "credential", "token", "passwd", "password", ".pem", ".key", "api_key", "apikey"} {
		if strings.Contains(lower, needle) {
			return true
		}
	}
	return false
}

func clonePathAllowed(rel string) bool {
	rel = filepath.ToSlash(rel)
	if clonePathLooksSensitive(rel) {
		return false
	}
	base := strings.ToLower(filepath.Base(rel))
	switch base {
	case "skill.md", "readme.md", "agents.md", "agent.json", "agent.yaml", "agent.yml":
		return true
	}
	ext := strings.ToLower(filepath.Ext(rel))
	if !cloneWorkspaceAllowExt[ext] {
		return false
	}
	// Skill docs only — never arbitrary project dumps or opaque .agentscope dumps.
	if strings.HasPrefix(rel, "skills/") || strings.Contains(rel, "/skills/") {
		return true
	}
	if strings.HasPrefix(rel, ".agentscope/") {
		switch base {
		case "agent.json", "agent.yaml", "agent.yml", "config.json":
			return true
		default:
			return false
		}
	}
	return false
}
