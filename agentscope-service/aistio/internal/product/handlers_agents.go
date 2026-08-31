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
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
)

func (s *Server) registerAgents(r gin.IRouter) {
	r.GET("/api/agents", s.listAgents)
	r.POST("/api/agents", s.createAgent)
	r.GET("/api/agents/:id", s.getAgent)
	r.PUT("/api/agents/:id", s.updateAgent)
	r.DELETE("/api/agents/:id", s.deleteAgent)
	r.POST("/api/agents/:id/archive", s.archiveAgent)
	r.GET("/api/agents/:id/versions", s.listAgentVersions)
	r.GET("/api/agents/:id/versions/:version", s.getAgentVersion)
}

type agentCreateReq struct {
	ID            string  `json:"id"`
	Name          string  `json:"name"`
	Description   string  `json:"description"`
	Category      *string `json:"category"`
	System        string  `json:"system"`
	SysPrompt     string  `json:"sysPrompt"`
	Model         string  `json:"model"`
	MaxIters      *int    `json:"maxIters"`
	Tools         any     `json:"tools"`
	McpServers    any     `json:"mcpServers"`
	Skills        any     `json:"skills"`
	Multiagent    any     `json:"multiagent"`
	ModelBinding  any     `json:"modelBinding"`
	WorkspacePath string  `json:"workspacePath"`
	WorkspaceID   *string `json:"workspaceId"`
	Version       *int    `json:"version"`
	// Session defaults: omitted on update keeps previous; "" / [] clears.
	DefaultEnvironmentID  *string   `json:"defaultEnvironmentId"`
	DefaultVaultIDs       *[]string `json:"defaultVaultIds"`
	DefaultMemoryStoreIDs *[]string `json:"defaultMemoryStoreIds"`
}

type agentRow struct {
	OwnerID                   string
	AgentID                   string
	WorkspacePath             *string
	WorkspaceID               *string
	Name                      string
	Description               *string
	Category                  *string
	SysPrompt                 *string
	Model                     *string
	MaxIters                  *int
	ToolsJSON                 *string
	McpServersJSON            *string
	SkillsJSON                *string
	MultiagentJSON            *string
	ModelBindingJSON          *string
	DefaultEnvironmentID      *string
	DefaultVaultIDsJSON       *string
	DefaultMemoryStoreIDsJSON *string
	HeadVersion               int
	ArchivedAt                *int64
	CreatedAt                 int64
	UpdatedAt                 int64
}

func (a agentRow) toJSON() gin.H {
	system := ""
	if a.SysPrompt != nil {
		system = *a.SysPrompt
	}
	desc := ""
	if a.Description != nil {
		desc = *a.Description
	}
	model := ""
	if a.Model != nil {
		model = *a.Model
	}
	ws := ""
	if a.WorkspacePath != nil {
		ws = *a.WorkspacePath
	}
	wsID := ""
	if a.WorkspaceID != nil {
		wsID = *a.WorkspaceID
	}
	category := ""
	if a.Category != nil {
		category = *a.Category
	}
	out := gin.H{
		"id":                    a.AgentID,
		"name":                  a.Name,
		"description":           desc,
		"category":              category,
		"system":                system,
		"model":                 model,
		"maxIters":              a.MaxIters,
		"tools":                 parseJSONRaw(deref(a.ToolsJSON)),
		"mcpServers":            parseJSONRaw(deref(a.McpServersJSON)),
		"skills":                parseJSONRaw(deref(a.SkillsJSON)),
		"scope":                 "user",
		"ownerId":               a.OwnerID,
		"createdAt":             a.CreatedAt,
		"updatedAt":             a.UpdatedAt,
		"workspacePath":         ws,
		"workspaceId":           nullStr(wsID),
		"defaultEnvironmentId":  nullStr(deref(a.DefaultEnvironmentID)),
		"defaultVaultIds":       parseStringSlice(deref(a.DefaultVaultIDsJSON)),
		"defaultMemoryStoreIds": parseStringSlice(deref(a.DefaultMemoryStoreIDsJSON)),
		"version":               a.HeadVersion,
		"archivedAt":            nullMillis(a.ArchivedAt),
	}
	if a.MultiagentJSON != nil && *a.MultiagentJSON != "" && *a.MultiagentJSON != "null" {
		out["multiagent"] = parseJSONRaw(*a.MultiagentJSON)
	}
	out["modelBinding"] = parseJSONRaw(deref(a.ModelBindingJSON))
	return out
}

func deref(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

func (s *Server) scanAgent(rows interface {
	Scan(dest ...any) error
}) (agentRow, error) {
	var a agentRow
	err := rows.Scan(
		&a.OwnerID, &a.AgentID, &a.WorkspacePath, &a.WorkspaceID, &a.Name, &a.Description,
		&a.Category, &a.SysPrompt, &a.Model, &a.MaxIters, &a.ToolsJSON, &a.McpServersJSON,
		&a.SkillsJSON, &a.MultiagentJSON, &a.ModelBindingJSON,
		&a.DefaultEnvironmentID, &a.DefaultVaultIDsJSON, &a.DefaultMemoryStoreIDsJSON,
		&a.HeadVersion, &a.ArchivedAt,
		&a.CreatedAt, &a.UpdatedAt,
	)
	return a, err
}

const agentSelect = `SELECT owner_id, agent_id, workspace_path, workspace_id, name, description, category, sys_prompt, model,
	max_iters, tools_json, mcp_servers_json, skills_json, multiagent_json, model_binding_json,
	default_environment_id, default_vault_ids_json, default_memory_store_ids_json,
	head_version, archived_at, created_at, updated_at FROM agents`

func parseAgentListVisibility(raw string) (string, bool) {
	visibility := strings.ToLower(strings.TrimSpace(raw))
	if visibility == "" {
		visibility = "owned"
	}
	switch visibility {
	case "owned", "shared", "all":
		return visibility, true
	default:
		return "", false
	}
}

func (s *Server) listAgents(c *gin.Context) {
	viewer := currentUserID(c)
	limit, offset, ok := pageParams(c)
	if !ok {
		writeErr(c, http.StatusBadRequest, "invalid limit/offset")
		return
	}
	visibility, ok := parseAgentListVisibility(c.Query("visibility"))
	if !ok {
		writeErr(c, http.StatusBadRequest, "visibility must be owned, shared, or all")
		return
	}

	list := []gin.H{}
	var total int64

	if visibility == "owned" || visibility == "all" {
		if err := s.db.Pool.QueryRow(c.Request.Context(),
			`SELECT COUNT(*) FROM agents WHERE owner_id=$1 AND archived_at IS NULL`, viewer).Scan(&total); err != nil {
			writeErr(c, http.StatusInternalServerError, err.Error())
			return
		}
		q := agentSelect + ` WHERE owner_id=$1 AND archived_at IS NULL ORDER BY updated_at DESC`
		args := []any{viewer}
		if visibility == "owned" {
			writeTotalCount(c, total)
			q, args = appendPage(q, limit, offset, args)
		}
		rows, err := s.db.Pool.Query(c.Request.Context(), q, args...)
		if err != nil {
			writeErr(c, http.StatusInternalServerError, err.Error())
			return
		}
		for rows.Next() {
			a, err := s.scanAgent(rows)
			if err != nil {
				rows.Close()
				writeErr(c, http.StatusInternalServerError, err.Error())
				return
			}
			list = append(list, a.toViewerJSON(shareTierOwner))
		}
		rows.Close()
		if visibility == "owned" {
			c.JSON(http.StatusOK, list)
			return
		}
	}

	if visibility == "shared" || visibility == "all" {
		var sharedTotal int64
		if err := s.db.Pool.QueryRow(c.Request.Context(),
			`SELECT COUNT(*) FROM agent_shares sh
			 JOIN agents a ON a.owner_id=sh.owner_id AND a.agent_id=sh.agent_id
			 WHERE sh.grantee_type='USER' AND sh.grantee_id=$1 AND a.archived_at IS NULL`,
			viewer).Scan(&sharedTotal); err != nil {
			writeErr(c, http.StatusInternalServerError, err.Error())
			return
		}
		if visibility == "shared" {
			total = sharedTotal
			writeTotalCount(c, total)
		} else {
			total += sharedTotal
			writeTotalCount(c, total)
		}

		q := `SELECT a.owner_id, a.agent_id, a.workspace_path, a.workspace_id, a.name, a.description, a.category,
			a.sys_prompt, a.model, a.max_iters, a.tools_json, a.mcp_servers_json, a.skills_json, a.multiagent_json,
			a.model_binding_json, a.default_environment_id, a.default_vault_ids_json, a.default_memory_store_ids_json,
			a.head_version, a.archived_at, a.created_at, a.updated_at, sh.tier
			FROM agent_shares sh
			JOIN agents a ON a.owner_id=sh.owner_id AND a.agent_id=sh.agent_id
			WHERE sh.grantee_type='USER' AND sh.grantee_id=$1 AND a.archived_at IS NULL
			ORDER BY a.updated_at DESC`
		args := []any{viewer}
		if visibility == "shared" {
			q, args = appendPage(q, limit, offset, args)
		}
		rows, err := s.db.Pool.Query(c.Request.Context(), q, args...)
		if err != nil {
			writeErr(c, http.StatusInternalServerError, err.Error())
			return
		}
		defer rows.Close()
		for rows.Next() {
			var a agentRow
			var tier string
			err := rows.Scan(
				&a.OwnerID, &a.AgentID, &a.WorkspacePath, &a.WorkspaceID, &a.Name, &a.Description,
				&a.Category, &a.SysPrompt, &a.Model, &a.MaxIters, &a.ToolsJSON, &a.McpServersJSON,
				&a.SkillsJSON, &a.MultiagentJSON, &a.ModelBindingJSON,
				&a.DefaultEnvironmentID, &a.DefaultVaultIDsJSON, &a.DefaultMemoryStoreIDsJSON,
				&a.HeadVersion, &a.ArchivedAt, &a.CreatedAt, &a.UpdatedAt, &tier,
			)
			if err != nil {
				writeErr(c, http.StatusInternalServerError, err.Error())
				return
			}
			list = append(list, a.toViewerJSON(tier))
		}
	}

	c.JSON(http.StatusOK, list)
}

func (s *Server) createAgent(c *gin.Context) {
	var req agentCreateReq
	if err := c.ShouldBindJSON(&req); err != nil || req.Name == "" {
		writeTextErr(c, http.StatusBadRequest, "name required")
		return
	}
	owner := currentUserID(c)
	agentID := req.ID
	if agentID == "" {
		agentID = shortID("ag_")
	}
	sys := req.System
	if sys == "" {
		sys = req.SysPrompt
	}
	maxIters := 20
	if req.MaxIters != nil {
		maxIters = *req.MaxIters
	}
	ws := s.agentDiskRoot(owner, agentID)
	if strings.TrimSpace(req.WorkspacePath) != "" {
		ws = req.WorkspacePath
	}
	createdExclusive, err := ensureAgentDisk(ws, s.isExclusiveAgentDisk(owner, agentID, ws))
	if err != nil {
		writeTextErr(c, http.StatusInternalServerError, "failed to create workspace: "+err.Error())
		return
	}

	now := nowMillis()
	toolsAny := req.Tools
	mcpAny := req.McpServers
	skillsAny := req.Skills
	sysPrompt := sys
	wsID := ""
	if req.WorkspaceID != nil {
		wsID = strings.TrimSpace(*req.WorkspaceID)
	}
	if wsID != "" {
		mat, merr := s.materializeFromWorkspace(c.Request.Context(), owner, wsID)
		if merr != nil {
			rollbackCreatedDisk(createdExclusive)
			writeTextErr(c, http.StatusBadRequest, merr.Error())
			return
		}
		if toolsAny == nil {
			toolsAny = mat.Tools
		}
		if mcpAny == nil {
			mcpAny = mat.McpServers
		}
		if skillsAny == nil {
			skillsAny = mat.Skills
		}
		if sysPrompt == "" && mat.System != "" {
			sysPrompt = mat.System
		}
		if mat.DiskPath != "" {
			// Linked workspace disk is the persisted path; drop unused exclusive dir we may have MkdirAll'd.
			if createdExclusive != "" && filepath.Clean(createdExclusive) != filepath.Clean(mat.DiskPath) {
				rollbackCreatedDisk(createdExclusive)
				createdExclusive = ""
			}
			ws = mat.DiskPath
		}
	}
	tools := mustJSON(toolsAny)
	mcp := mustJSON(mcpAny)
	skills := mustJSON(skillsAny)
	multi := mustJSON(req.Multiagent)
	model := req.Model
	bindingJSON := ""
	if req.ModelBinding != nil {
		binding, berr := s.normalizeModelBinding(c.Request.Context(), owner, req.ModelBinding)
		if berr != nil {
			rollbackCreatedDisk(createdExclusive)
			writeTextErr(c, http.StatusBadRequest, berr.Error())
			return
		}
		if binding != nil {
			bindingJSON = mustJSON(binding)
			model = binding.Model
		}
	}
	defEnv := ""
	if req.DefaultEnvironmentID != nil {
		defEnv = strings.TrimSpace(*req.DefaultEnvironmentID)
	}
	if defEnv == "" {
		ensured, eerr := s.ensureLocalEnvironment(c.Request.Context(), owner)
		if eerr != nil {
			rollbackCreatedDisk(createdExclusive)
			writeTextErr(c, http.StatusInternalServerError, eerr.Error())
			return
		}
		defEnv = ensured
	}
	defVault := []string{}
	if req.DefaultVaultIDs != nil {
		defVault = *req.DefaultVaultIDs
	}
	defMem := []string{}
	if req.DefaultMemoryStoreIDs != nil {
		defMem = *req.DefaultMemoryStoreIDs
	}
	category := "通用"
	if req.Category != nil {
		category = strings.TrimSpace(*req.Category)
		if category == "" {
			category = "通用"
		}
	}

	tx, err := s.db.Pool.Begin(c.Request.Context())
	if err != nil {
		rollbackCreatedDisk(createdExclusive)
		writeTextErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	defer tx.Rollback(c.Request.Context())

	if _, err := tx.Exec(c.Request.Context(),
		`INSERT INTO agents (owner_id, agent_id, workspace_path, workspace_id, name, description, category, sys_prompt, model,
		 max_iters, tools_json, mcp_servers_json, skills_json, multiagent_json, model_binding_json,
		 default_environment_id, default_vault_ids_json, default_memory_store_ids_json,
		 head_version, created_at, updated_at)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,1,$19,$19)`,
		owner, agentID, ws, nullStr(wsID), req.Name, nullStr(req.Description), nullStr(category), nullStr(sysPrompt), nullStr(model),
		maxIters, tools, mcp, skills, multi, nullStr(bindingJSON),
		nullStr(defEnv), mustJSON(defVault), mustJSON(defMem), now); err != nil {
		rollbackCreatedDisk(createdExclusive)
		writeTextErr(c, http.StatusInternalServerError, err.Error())
		return
	}

	snap := s.agentSnapshot(owner, agentID, req.Name, req.Description, category, sysPrompt, model, maxIters,
		toolsAny, mcpAny, skillsAny, req.Multiagent, ws, wsID, defEnv, defVault, defMem, 1, now, now)
	if _, err := tx.Exec(c.Request.Context(),
		`INSERT INTO agent_versions (owner_id, agent_id, version, snapshot_json, created_at) VALUES ($1,$2,1,$3,$4)`,
		owner, agentID, mustJSON(withModelBinding(snap, bindingJSON)), now); err != nil {
		rollbackCreatedDisk(createdExclusive)
		writeTextErr(c, http.StatusInternalServerError, "failed to write agent version: "+err.Error())
		return
	}
	if err := tx.Commit(c.Request.Context()); err != nil {
		rollbackCreatedDisk(createdExclusive)
		writeTextErr(c, http.StatusInternalServerError, err.Error())
		return
	}

	a, err := s.loadAgent(c.Request.Context(), owner, agentID)
	if err != nil {
		writeErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	c.JSON(http.StatusOK, a.toViewerJSON(shareTierOwner))
}

func nullStr(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func (s *Server) agentSnapshot(owner, id, name, desc, category, system, model string, maxIters int,
	tools, mcp, skills, multi any, ws, workspaceID, defaultEnv string, defaultVault, defaultMem []string,
	version int, created, updated int64) gin.H {
	if defaultVault == nil {
		defaultVault = []string{}
	}
	if defaultMem == nil {
		defaultMem = []string{}
	}
	return gin.H{
		"id": id, "name": name, "description": desc, "category": category, "system": system, "model": model,
		"maxIters": maxIters, "tools": tools, "mcpServers": mcp, "skills": skills,
		"multiagent": multi, "scope": "user", "ownerId": owner, "workspacePath": ws,
		"workspaceId":           nullStr(workspaceID),
		"defaultEnvironmentId":  nullStr(defaultEnv),
		"defaultVaultIds":       defaultVault,
		"defaultMemoryStoreIds": defaultMem,
		"version":               version, "createdAt": created, "updatedAt": updated,
	}
}

func (s *Server) loadAgent(ctx context.Context, owner, agentID string) (agentRow, error) {
	row := s.db.Pool.QueryRow(ctx, agentSelect+` WHERE owner_id=$1 AND agent_id=$2`, owner, agentID)
	return s.scanAgent(row)
}

func (s *Server) loadAgentByID(ctx context.Context, agentID string) (agentRow, error) {
	row := s.db.Pool.QueryRow(ctx, agentSelect+` WHERE agent_id=$1 AND archived_at IS NULL`, agentID)
	return s.scanAgent(row)
}

func (s *Server) shareTierForUser(ctx context.Context, agentOwner, agentID, viewer string) (string, error) {
	if agentOwner == viewer {
		return shareTierOwner, nil
	}
	var tier string
	err := s.db.Pool.QueryRow(ctx,
		`SELECT tier FROM agent_shares
		 WHERE owner_id=$1 AND agent_id=$2 AND grantee_type='USER' AND grantee_id=$3`,
		agentOwner, agentID, viewer).Scan(&tier)
	if err != nil {
		return "", err
	}
	return strings.ToUpper(tier), nil
}

func (s *Server) getAgent(c *gin.Context) {
	viewer := currentUserID(c)
	agentID := c.Param("id")
	a, tier, err := s.resolveAgentAccess(c.Request.Context(), viewer, agentID)
	if err != nil {
		writeErr(c, http.StatusNotFound, "agent not found")
		return
	}
	c.JSON(http.StatusOK, a.toViewerJSON(tier))
}

func (s *Server) updateAgent(c *gin.Context) {
	var req agentCreateReq
	if err := c.ShouldBindJSON(&req); err != nil || req.Name == "" {
		writeTextErr(c, http.StatusBadRequest, "name required")
		return
	}
	viewer := currentUserID(c)
	agentID := c.Param("id")
	a, tier, err := s.resolveAgentAccess(c.Request.Context(), viewer, agentID)
	if err != nil || !shareAllowsEdit(tier) {
		writeErr(c, http.StatusNotFound, "agent not found")
		return
	}
	owner := a.OwnerID
	isOwner := tier == shareTierOwner
	if req.Version != nil && *req.Version != a.HeadVersion {
		writeTextErr(c, http.StatusConflict, "version conflict")
		return
	}
	expectedVer := a.HeadVersion
	if req.Version != nil {
		expectedVer = *req.Version
	}

	sys := req.System
	if sys == "" {
		sys = req.SysPrompt
	}
	maxIters := 20
	if req.MaxIters != nil {
		maxIters = *req.MaxIters
	} else if a.MaxIters != nil {
		maxIters = *a.MaxIters
	}
	sysPrompt := sys
	category := deref(a.Category)
	if req.Category != nil {
		category = strings.TrimSpace(*req.Category)
	}

	// Defaults from stored agent — EDIT callers cannot overwrite sensitive mounts.
	ws := ""
	if a.WorkspacePath != nil {
		ws = *a.WorkspacePath
	}
	wsID := ""
	if a.WorkspaceID != nil {
		wsID = *a.WorkspaceID
	}
	toolsAny := parseJSONRaw(deref(a.ToolsJSON))
	mcpAny := parseJSONRaw(deref(a.McpServersJSON))
	skillsAny := parseJSONRaw(deref(a.SkillsJSON))
	multi := deref(a.MultiagentJSON)
	model := deref(a.Model)
	bindingJSON := deref(a.ModelBindingJSON)
	defEnv := deref(a.DefaultEnvironmentID)
	defVault := parseStringSlice(deref(a.DefaultVaultIDsJSON))
	defMem := parseStringSlice(deref(a.DefaultMemoryStoreIDsJSON))

	if req.Tools != nil {
		toolsAny = req.Tools
	}

	if isOwner {
		if req.WorkspacePath != "" {
			ws = req.WorkspacePath
		}
		if req.WorkspaceID != nil {
			wsID = strings.TrimSpace(*req.WorkspaceID)
		}
		if req.McpServers != nil {
			mcpAny = req.McpServers
		}
		if req.Skills != nil {
			skillsAny = req.Skills
		}
		if req.Multiagent != nil {
			multi = mustJSON(req.Multiagent)
		}
		model = req.Model
		if req.ModelBinding != nil {
			binding, berr := s.normalizeModelBinding(c.Request.Context(), owner, req.ModelBinding)
			if berr != nil {
				writeTextErr(c, http.StatusBadRequest, berr.Error())
				return
			}
			bindingJSON = ""
			if binding != nil {
				bindingJSON = mustJSON(binding)
			}
		}
		if binding := parseJSONRaw(bindingJSON); binding != nil {
			if m, ok := binding.(map[string]any); ok {
				if bound := strings.TrimSpace(stringField(m, "model")); bound != "" {
					model = bound
				}
			}
		}
		if req.DefaultEnvironmentID != nil {
			defEnv = strings.TrimSpace(*req.DefaultEnvironmentID)
		}
		if req.DefaultVaultIDs != nil {
			defVault = *req.DefaultVaultIDs
			if defVault == nil {
				defVault = []string{}
			}
		}
		if req.DefaultMemoryStoreIDs != nil {
			defMem = *req.DefaultMemoryStoreIDs
			if defMem == nil {
				defMem = []string{}
			}
		}
		if wsID != "" {
			mat, merr := s.materializeFromWorkspace(c.Request.Context(), owner, wsID)
			if merr != nil {
				writeTextErr(c, http.StatusBadRequest, merr.Error())
				return
			}
			if req.Tools == nil {
				toolsAny = mat.Tools
			}
			if req.McpServers == nil {
				mcpAny = mat.McpServers
			}
			if req.Skills == nil {
				skillsAny = mat.Skills
			}
			if sysPrompt == "" && mat.System != "" {
				sysPrompt = mat.System
			}
			if mat.DiskPath != "" {
				ws = mat.DiskPath
			}
		} else if req.WorkspaceID != nil {
			ws = filepath.Join(s.cfg.WorkspaceRoot, owner, agentID)
			_ = os.MkdirAll(ws, 0o755)
		}
	} else {
		// Shared EDIT: only name/description/category/system/maxIters/tools.
		// Sensitive fields from scrubbed client payloads are ignored server-side.
	}

	tools := mustJSON(toolsAny)
	mcp := mustJSON(mcpAny)
	skills := mustJSON(skillsAny)
	if multi == "" {
		multi = "null"
	}
	now := nowMillis()
	newVer := expectedVer + 1

	tx, err := s.db.Pool.Begin(c.Request.Context())
	if err != nil {
		writeTextErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	defer tx.Rollback(c.Request.Context())

	tag, err := tx.Exec(c.Request.Context(),
		`UPDATE agents SET name=$1, description=$2, category=$3, sys_prompt=$4, model=$5, max_iters=$6,
		 tools_json=$7, mcp_servers_json=$8, skills_json=$9, multiagent_json=$10,
		 model_binding_json=$11, workspace_path=$12, workspace_id=$13,
		 default_environment_id=$14, default_vault_ids_json=$15, default_memory_store_ids_json=$16,
		 head_version=$17, updated_at=$18
		 WHERE owner_id=$19 AND agent_id=$20 AND head_version=$21 AND archived_at IS NULL`,
		req.Name, nullStr(req.Description), nullStr(category), nullStr(sysPrompt), nullStr(model), maxIters,
		tools, mcp, skills, multi, nullStr(bindingJSON), nullStr(ws), nullStr(wsID),
		nullStr(defEnv), mustJSON(defVault), mustJSON(defMem),
		newVer, now, owner, agentID, expectedVer)
	if err != nil {
		writeTextErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	if tag.RowsAffected() != 1 {
		writeTextErr(c, http.StatusConflict, "version conflict")
		return
	}

	var multiAny any
	if req.Multiagent != nil && isOwner {
		multiAny = req.Multiagent
	} else {
		multiAny = parseJSONRaw(multi)
	}
	snap := s.agentSnapshot(owner, agentID, req.Name, req.Description, category, sysPrompt, model, maxIters,
		toolsAny, mcpAny, skillsAny, multiAny, ws, wsID, defEnv, defVault, defMem, newVer, a.CreatedAt, now)
	if _, err := tx.Exec(c.Request.Context(),
		`INSERT INTO agent_versions (owner_id, agent_id, version, snapshot_json, created_at) VALUES ($1,$2,$3,$4,$5)`,
		owner, agentID, newVer, mustJSON(withModelBinding(snap, bindingJSON)), now); err != nil {
		writeTextErr(c, http.StatusInternalServerError, "failed to write agent version: "+err.Error())
		return
	}
	if err := tx.Commit(c.Request.Context()); err != nil {
		writeTextErr(c, http.StatusInternalServerError, err.Error())
		return
	}

	out, err := s.loadAgent(c.Request.Context(), owner, agentID)
	if err != nil {
		writeErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	c.JSON(http.StatusOK, out.toViewerJSON(tier))
}

func (s *Server) deleteAgent(c *gin.Context) {
	owner := currentUserID(c)
	agentID := c.Param("id")
	a, err := s.loadAgent(c.Request.Context(), owner, agentID)
	if err != nil {
		writeErr(c, http.StatusNotFound, "agent not found")
		return
	}
	wsPath := ""
	if a.WorkspacePath != nil {
		wsPath = *a.WorkspacePath
	}
	exclusive := s.isExclusiveAgentDisk(owner, agentID, wsPath)

	tx, err := s.db.Pool.Begin(c.Request.Context())
	if err != nil {
		writeErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	defer tx.Rollback(c.Request.Context())

	tag, err := tx.Exec(c.Request.Context(),
		`DELETE FROM agents WHERE owner_id=$1 AND agent_id=$2`, owner, agentID)
	if err != nil {
		writeErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	if tag.RowsAffected() == 0 {
		writeErr(c, http.StatusNotFound, "agent not found")
		return
	}
	if _, err := tx.Exec(c.Request.Context(),
		`DELETE FROM agent_versions WHERE owner_id=$1 AND agent_id=$2`, owner, agentID); err != nil {
		writeErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	if _, err := tx.Exec(c.Request.Context(),
		`DELETE FROM agent_shares WHERE owner_id=$1 AND agent_id=$2`, owner, agentID); err != nil {
		writeErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	if err := tx.Commit(c.Request.Context()); err != nil {
		writeErr(c, http.StatusInternalServerError, err.Error())
		return
	}

	// Best-effort disk cleanup only for the managed private workspace.
	if exclusive {
		if err := os.RemoveAll(wsPath); err != nil && !os.IsNotExist(err) {
			// DB already committed — surface cleanup failure so clients can retry ops.
			writeTextErr(c, http.StatusInternalServerError,
				"agent deleted but workspace cleanup failed: "+err.Error())
			return
		}
	}
	c.Status(http.StatusNoContent)
}

func (s *Server) archiveAgent(c *gin.Context) {
	owner := currentUserID(c)
	now := nowMillis()
	tag, err := s.db.Pool.Exec(c.Request.Context(),
		`UPDATE agents SET archived_at=$1, updated_at=$1 WHERE owner_id=$2 AND agent_id=$3 AND archived_at IS NULL`,
		now, owner, c.Param("id"))
	if err != nil {
		writeErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	if tag.RowsAffected() == 0 {
		writeErr(c, http.StatusNotFound, "agent not found")
		return
	}
	a, _ := s.loadAgent(c.Request.Context(), owner, c.Param("id"))
	c.JSON(http.StatusOK, a.toJSON())
}

func (s *Server) listAgentVersions(c *gin.Context) {
	viewer := currentUserID(c)
	a, tier, err := s.resolveAgentAccess(c.Request.Context(), viewer, c.Param("id"))
	if err != nil || !shareAllowsEdit(tier) {
		writeErr(c, http.StatusNotFound, "agent not found")
		return
	}
	rows, err := s.db.Pool.Query(c.Request.Context(),
		`SELECT version, snapshot_json, created_at FROM agent_versions
		 WHERE owner_id=$1 AND agent_id=$2 ORDER BY version DESC`, a.OwnerID, a.AgentID)
	if err != nil {
		writeErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	list := []gin.H{}
	for rows.Next() {
		var ver int
		var snap string
		var created int64
		if err := rows.Scan(&ver, &snap, &created); err != nil {
			writeErr(c, http.StatusInternalServerError, err.Error())
			return
		}
		var snapshot any
		_ = json.Unmarshal([]byte(snap), &snapshot)
		if tier != shareTierOwner {
			snapshot = scrubVersionSnapshot(snapshot)
		}
		list = append(list, gin.H{"version": ver, "snapshot": snapshot, "createdAt": created})
	}
	c.JSON(http.StatusOK, list)
}

func (s *Server) getAgentVersion(c *gin.Context) {
	viewer := currentUserID(c)
	a, tier, err := s.resolveAgentAccess(c.Request.Context(), viewer, c.Param("id"))
	if err != nil || !shareAllowsEdit(tier) {
		writeErr(c, http.StatusNotFound, "agent not found")
		return
	}
	ver, err := strconv.Atoi(c.Param("version"))
	if err != nil {
		writeErr(c, http.StatusBadRequest, "invalid version")
		return
	}
	var snap string
	var created int64
	err = s.db.Pool.QueryRow(c.Request.Context(),
		`SELECT snapshot_json, created_at FROM agent_versions
		 WHERE owner_id=$1 AND agent_id=$2 AND version=$3`,
		a.OwnerID, a.AgentID, ver).Scan(&snap, &created)
	if err != nil {
		writeErr(c, http.StatusNotFound, "version not found")
		return
	}
	var snapshot any
	_ = json.Unmarshal([]byte(snap), &snapshot)
	if tier != shareTierOwner {
		snapshot = scrubVersionSnapshot(snapshot)
	}
	c.JSON(http.StatusOK, gin.H{"version": ver, "snapshot": snapshot, "createdAt": created})
}
