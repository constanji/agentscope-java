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
	"fmt"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
)

// These routes let the console add, update and remove a single MCP server
// without resending the whole agent. Each one is a read-modify-write guarded by
// baseVersion, and each bumps the agent head version and appends an
// agent_versions snapshot so the audit trail matches PUT /api/agents/:id.

func (s *Server) registerAgentMcp(r gin.IRouter) {
	r.POST("/api/agents/:id/mcp-servers", s.upsertAgentMcpServer)
	r.PUT("/api/agents/:id/mcp-servers/:name", s.updateAgentMcpServer)
	r.DELETE("/api/agents/:id/mcp-servers/:name", s.deleteAgentMcpServer)
}

type mcpServerWriteReq struct {
	BaseVersion   *int           `json:"baseVersion"`
	Server        map[string]any `json:"server"`
	EnableToolset *bool          `json:"enableToolset"`
}

type mcpServerDeleteReq struct {
	BaseVersion *int `json:"baseVersion"`
}

// checkBaseVersion enforces optimistic concurrency. The response carries the
// current head so the console can reload and retry without a second round trip.
func checkBaseVersion(c *gin.Context, baseVersion *int, head int) bool {
	if baseVersion == nil {
		writeTextErr(c, http.StatusBadRequest, "baseVersion required")
		return false
	}
	if *baseVersion != head {
		c.JSON(http.StatusConflict, gin.H{"error": "version conflict", "headVersion": head})
		return false
	}
	return true
}

// jsonArray reads a stored JSON array column as a slice, tolerating null and
// non-array content by returning an empty slice.
func jsonArray(raw string) []any {
	v := parseJSONRaw(raw)
	arr, ok := v.([]any)
	if !ok || arr == nil {
		return []any{}
	}
	return arr
}

func mcpServerName(entry any) string {
	m, ok := entry.(map[string]any)
	if !ok {
		return ""
	}
	name, _ := m["name"].(string)
	return strings.TrimSpace(name)
}

// upsertMcpServer replaces the entry with a matching name or appends a new one.
// Names are compared case-sensitively after trimming, matching how the data
// plane keys mcp_toolset references.
func upsertMcpServer(servers []any, server map[string]any) []any {
	name, _ := server["name"].(string)
	name = strings.TrimSpace(name)
	for i, existing := range servers {
		if mcpServerName(existing) == name {
			servers[i] = server
			return servers
		}
	}
	return append(servers, server)
}

func removeMcpServer(servers []any, name string) ([]any, bool) {
	out := make([]any, 0, len(servers))
	removed := false
	for _, existing := range servers {
		if mcpServerName(existing) == name {
			removed = true
			continue
		}
		out = append(out, existing)
	}
	return out, removed
}

func hasMcpToolset(tools []any, name string) bool {
	for _, t := range tools {
		m, ok := t.(map[string]any)
		if !ok {
			continue
		}
		if typ, _ := m["type"].(string); typ != "mcp_toolset" {
			continue
		}
		if server, _ := m["mcpServerName"].(string); strings.TrimSpace(server) == name {
			return true
		}
	}
	return false
}

// syncMcpToolset keeps tools[] consistent with the server list: enabled adds a
// single mcp_toolset entry for the server, disabled drops every entry naming it.
func syncMcpToolset(tools []any, name string, enabled bool) []any {
	if enabled {
		if hasMcpToolset(tools, name) {
			return tools
		}
		return append(tools, map[string]any{"type": "mcp_toolset", "mcpServerName": name})
	}
	out := make([]any, 0, len(tools))
	for _, t := range tools {
		m, ok := t.(map[string]any)
		if ok {
			if typ, _ := m["type"].(string); typ == "mcp_toolset" {
				if server, _ := m["mcpServerName"].(string); strings.TrimSpace(server) == name {
					continue
				}
			}
		}
		out = append(out, t)
	}
	return out
}

// persistAgentCapabilityWrite stores new tools/mcpServers arrays, bumps the head
// version and appends the matching agent_versions snapshot. It mirrors the tail
// of updateAgent so partial capability edits share one version history.
func (s *Server) persistAgentCapabilityWrite(ctx context.Context, owner string, a agentRow, tools, mcp []any) (agentRow, error) {
	tx, err := s.db.Pool.Begin(ctx)
	if err != nil {
		return agentRow{}, err
	}
	defer tx.Rollback(ctx)
	newVer := a.HeadVersion + 1
	now := nowMillis()
	result, err := tx.Exec(ctx,
		`UPDATE agents SET tools_json=$1, mcp_servers_json=$2, head_version=$3, updated_at=$4
		 WHERE owner_id=$5 AND agent_id=$6 AND head_version=$7`,
		mustJSON(tools), mustJSON(mcp), newVer, now, owner, a.AgentID, a.HeadVersion)
	if err != nil {
		return agentRow{}, err
	}
	if result.RowsAffected() != 1 {
		return agentRow{}, fmt.Errorf("version conflict")
	}
	maxIters := 20
	if a.MaxIters != nil {
		maxIters = *a.MaxIters
	}
	snap := s.agentSnapshot(owner, a.AgentID, a.Name, deref(a.Description), deref(a.Category), deref(a.SysPrompt), deref(a.Model),
		maxIters, tools, mcp, parseJSONRaw(deref(a.SkillsJSON)), parseJSONRaw(deref(a.MultiagentJSON)),
		deref(a.WorkspacePath), deref(a.WorkspaceID), deref(a.DefaultEnvironmentID),
		parseStringSlice(deref(a.DefaultVaultIDsJSON)), parseStringSlice(deref(a.DefaultMemoryStoreIDsJSON)),
		newVer, a.CreatedAt, now)
	if _, err = tx.Exec(ctx,
		`INSERT INTO agent_versions (owner_id, agent_id, version, snapshot_json, created_at) VALUES ($1,$2,$3,$4,$5)`,
		owner, a.AgentID, newVer, mustJSON(withModelBinding(snap, deref(a.ModelBindingJSON))), now); err != nil {
		return agentRow{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return agentRow{}, err
	}
	return s.loadAgent(ctx, owner, a.AgentID)
}

func (s *Server) upsertAgentMcpServer(c *gin.Context) {
	owner := currentUserID(c)
	a, err := s.loadAgent(c.Request.Context(), owner, c.Param("id"))
	if err != nil {
		writeErr(c, http.StatusNotFound, "agent not found")
		return
	}
	var req mcpServerWriteReq
	if err := c.ShouldBindJSON(&req); err != nil {
		writeTextErr(c, http.StatusBadRequest, "invalid body")
		return
	}
	if !checkBaseVersion(c, req.BaseVersion, a.HeadVersion) {
		return
	}
	name, ok := normalizedMcpServerName(c, req.Server)
	if !ok {
		return
	}
	servers := upsertMcpServer(jsonArray(deref(a.McpServersJSON)), req.Server)
	tools := jsonArray(deref(a.ToolsJSON))
	if req.EnableToolset != nil {
		tools = syncMcpToolset(tools, name, *req.EnableToolset)
	}
	s.writeAgentMcpResult(c, owner, a, tools, servers)
}

func (s *Server) updateAgentMcpServer(c *gin.Context) {
	owner := currentUserID(c)
	a, err := s.loadAgent(c.Request.Context(), owner, c.Param("id"))
	if err != nil {
		writeErr(c, http.StatusNotFound, "agent not found")
		return
	}
	var req mcpServerWriteReq
	if err := c.ShouldBindJSON(&req); err != nil {
		writeTextErr(c, http.StatusBadRequest, "invalid body")
		return
	}
	if !checkBaseVersion(c, req.BaseVersion, a.HeadVersion) {
		return
	}
	pathName := strings.TrimSpace(c.Param("name"))
	if pathName == "" {
		writeTextErr(c, http.StatusBadRequest, "server name required")
		return
	}
	servers := jsonArray(deref(a.McpServersJSON))
	tools := jsonArray(deref(a.ToolsJSON))
	if req.Server != nil {
		// The path segment identifies the target; renaming must go through
		// delete + create so tools[] references cannot be silently orphaned.
		given := strings.TrimSpace(stringField(req.Server, "name"))
		if given != "" && given != pathName {
			writeTextErr(c, http.StatusBadRequest, "server.name must match the path segment")
			return
		}
		req.Server["name"] = pathName
		servers = upsertMcpServer(servers, req.Server)
	} else if req.EnableToolset == nil {
		writeTextErr(c, http.StatusBadRequest, "server or enableToolset required")
		return
	}
	if req.EnableToolset != nil {
		tools = syncMcpToolset(tools, pathName, *req.EnableToolset)
	}
	s.writeAgentMcpResult(c, owner, a, tools, servers)
}

func (s *Server) deleteAgentMcpServer(c *gin.Context) {
	owner := currentUserID(c)
	a, err := s.loadAgent(c.Request.Context(), owner, c.Param("id"))
	if err != nil {
		writeErr(c, http.StatusNotFound, "agent not found")
		return
	}
	// DELETE carries baseVersion in a JSON body so the guard is identical to the
	// write paths; an empty body is accepted only to report the missing field.
	var req mcpServerDeleteReq
	if c.Request.ContentLength != 0 {
		if err := c.ShouldBindJSON(&req); err != nil {
			writeTextErr(c, http.StatusBadRequest, "invalid body")
			return
		}
	}
	if !checkBaseVersion(c, req.BaseVersion, a.HeadVersion) {
		return
	}
	name := strings.TrimSpace(c.Param("name"))
	if name == "" {
		writeTextErr(c, http.StatusBadRequest, "server name required")
		return
	}
	servers, removed := removeMcpServer(jsonArray(deref(a.McpServersJSON)), name)
	if !removed {
		writeErr(c, http.StatusNotFound, "mcp server not found")
		return
	}
	tools := syncMcpToolset(jsonArray(deref(a.ToolsJSON)), name, false)
	s.writeAgentMcpResult(c, owner, a, tools, servers)
}

func normalizedMcpServerName(c *gin.Context, server map[string]any) (string, bool) {
	if server == nil {
		writeTextErr(c, http.StatusBadRequest, "server required")
		return "", false
	}
	name, _ := server["name"].(string)
	name = strings.TrimSpace(name)
	if name == "" {
		writeTextErr(c, http.StatusBadRequest, "server.name required")
		return "", false
	}
	server["name"] = name
	return name, true
}

func (s *Server) writeAgentMcpResult(c *gin.Context, owner string, a agentRow, tools, servers []any) {
	out, err := s.persistAgentCapabilityWrite(c.Request.Context(), owner, a, tools, servers)
	if err != nil {
		if strings.Contains(err.Error(), "version conflict") {
			if latest, loadErr := s.loadAgent(c.Request.Context(), owner, a.AgentID); loadErr == nil {
				c.JSON(http.StatusConflict, gin.H{"error": "version conflict", "headVersion": latest.HeadVersion})
				return
			}
			c.JSON(http.StatusConflict, gin.H{"error": "version conflict", "headVersion": a.HeadVersion + 1})
			return
		}
		writeTextErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	c.JSON(http.StatusOK, out.toJSON())
}
