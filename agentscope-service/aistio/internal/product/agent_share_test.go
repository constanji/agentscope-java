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
	"testing"

	"github.com/gin-gonic/gin"
)

func TestShareTierGates(t *testing.T) {
	if !shareAllowsRun(shareTierRun) || !shareAllowsRun(shareTierEdit) || !shareAllowsRun(shareTierOwner) {
		t.Fatal("RUN/EDIT/OWNER must allow run")
	}
	if shareAllowsEdit(shareTierRun) {
		t.Fatal("RUN must not allow edit")
	}
	if !shareAllowsEdit(shareTierEdit) || !shareAllowsEdit(shareTierOwner) {
		t.Fatal("EDIT/OWNER must allow edit")
	}
	if shareAllowsManageShares(shareTierEdit) {
		t.Fatal("EDIT must not manage shares")
	}
	if !shareAllowsManageShares(shareTierOwner) {
		t.Fatal("OWNER must manage shares")
	}
	if !shareAllowsClone(shareTierClone) || shareAllowsClone(shareTierRun) {
		t.Fatal("CLONE/EDIT allowed; RUN denied for clone")
	}
}

func TestScrubMcpServersDropsSecrets(t *testing.T) {
	raw := []any{
		map[string]any{
			"name":    "demo",
			"url":     "https://user:pass@mcp.example/path?token=secret",
			"command": "npx",
			"args":    []any{"--api-key", "secret"},
			"headers": map[string]any{"Authorization": "Bearer secret"},
			"env":     map[string]any{"TOKEN": "x"},
			"query":   map[string]any{"key": "y"},
		},
	}
	out := scrubMcpServers(raw).([]any)
	if len(out) != 1 {
		t.Fatalf("len=%d", len(out))
	}
	m, ok := out[0].(map[string]any)
	if !ok {
		if gh, ok2 := out[0].(gin.H); ok2 {
			m = map[string]any(gh)
		} else {
			t.Fatalf("unexpected type %T", out[0])
		}
	}
	if m["name"] != "demo" {
		t.Fatalf("missing name: %#v", m)
	}
	url, _ := m["url"].(string)
	if url != "https://mcp.example/…" {
		t.Fatalf("url not scrubbed: %q", url)
	}
	if _, ok := m["headers"]; ok {
		t.Fatal("headers must be scrubbed")
	}
	if _, ok := m["env"]; ok {
		t.Fatal("env must be scrubbed")
	}
	if _, ok := m["query"]; ok {
		t.Fatal("query must be scrubbed")
	}
	if _, ok := m["command"]; ok {
		t.Fatal("command must be omitted")
	}
	if _, ok := m["args"]; ok {
		t.Fatal("args must be omitted")
	}
}

func TestClonePathAllowed(t *testing.T) {
	if !clonePathAllowed("skills/demo/SKILL.md") {
		t.Fatal("skill md should be allowed")
	}
	if clonePathAllowed(".env") || clonePathAllowed("secrets/token.txt") || clonePathAllowed("run/out.bin") {
		t.Fatal("sensitive / binary paths must be denied")
	}
	if clonePathAllowed("src/main.go") {
		t.Fatal("arbitrary source must be denied")
	}
	if clonePathAllowed(".agentscope/secrets.json") {
		t.Fatal(".agentscope dumps must be denied unless named allowlist")
	}
	if !clonePathAllowed(".agentscope/agent.json") {
		t.Fatal("agent.json under .agentscope should be allowed")
	}
}

func TestViewerJSONScrubsSharedAgent(t *testing.T) {
	ws := "/host/path/secret"
	wsID := "ws_owner"
	sys := "secret system"
	mcp := mustJSON([]any{
		map[string]any{"name": "s", "url": "https://x.example/mcp?token=1", "args": []any{"--api-key", "k"}},
	})
	vault := mustJSON([]string{"vault_owner"})
	a := agentRow{
		OwnerID:             "owner",
		AgentID:             "ag_1",
		Name:                "Shared",
		WorkspacePath:       &ws,
		WorkspaceID:         &wsID,
		SysPrompt:           &sys,
		McpServersJSON:      &mcp,
		DefaultVaultIDsJSON: &vault,
		HeadVersion:         3,
		CreatedAt:           1,
		UpdatedAt:           2,
	}
	out := a.toViewerJSON(shareTierRun)
	if out["workspacePath"] != nil {
		t.Fatalf("workspacePath leaked: %#v", out["workspacePath"])
	}
	if out["system"] != nil {
		t.Fatalf("system leaked for RUN: %#v", out["system"])
	}
	if out["tierForCurrentUser"] != shareTierRun {
		t.Fatalf("tier=%v", out["tierForCurrentUser"])
	}
	ownerOut := a.toViewerJSON(shareTierOwner)
	if ownerOut["workspacePath"] != ws {
		t.Fatalf("owner should see workspacePath")
	}
	if ownerOut["tierForCurrentUser"] != shareTierOwner {
		t.Fatalf("owner tier=%v", ownerOut["tierForCurrentUser"])
	}
	editOut := a.toViewerJSON(shareTierEdit)
	if editOut["defaultEnvironmentId"] != nil {
		t.Fatalf("EDIT must not receive defaultEnvironmentId for rewrite safety")
	}
	mcpList, _ := editOut["mcpServers"].([]any)
	if len(mcpList) != 1 {
		t.Fatalf("edit mcp len=%d", len(mcpList))
	}
}