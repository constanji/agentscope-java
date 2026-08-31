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
	"strings"

	"github.com/gin-gonic/gin"
)

// AgentModelBinding is the durable model selection for an agent: the credential
// that supplies the endpoint and API key, the upstream model id to call, and a
// whitelisted set of sampling parameters. Provider is derived from the
// credential type rather than trusted from the client.
type AgentModelBinding struct {
	CredentialID string         `json:"credentialId"`
	Provider     string         `json:"provider,omitempty"`
	Model        string         `json:"model"`
	Parameters   map[string]any `json:"parameters,omitempty"`
}

// modelBindingParameterKeys is the closed set of sampling parameters the data
// plane forwards upstream. Both camelCase and snake_case spellings are accepted
// so a binding can be handed to either an OpenAI-style or a DashScope-style
// client without rewriting.
var modelBindingParameterKeys = map[string]bool{
	"temperature": true,
	"topP":        true,
	"top_p":       true,
	"maxTokens":   true,
	"max_tokens":  true,
	"timeoutMs":   true,
}

// sanitizeModelBindingParameters drops keys outside the whitelist and any value
// that is not a JSON scalar, so an agent definition cannot smuggle arbitrary
// request fields to the upstream provider.
func sanitizeModelBindingParameters(in map[string]any) map[string]any {
	if len(in) == 0 {
		return nil
	}
	out := map[string]any{}
	for k, v := range in {
		if !modelBindingParameterKeys[k] {
			continue
		}
		switch v.(type) {
		case float64, json.Number, bool, string, int, int64:
			out[k] = v
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

// normalizeModelBinding validates a modelBinding payload against the owner's
// credentials and returns the binding to persist. A nil binding with a nil
// error means "clear the binding" — an empty object or a blank credentialId.
func (s *Server) normalizeModelBinding(ctx context.Context, owner string, raw any) (*AgentModelBinding, error) {
	m, ok := raw.(map[string]any)
	if !ok {
		return nil, fmt.Errorf("modelBinding must be an object")
	}
	if len(m) == 0 {
		return nil, nil
	}
	credID := strings.TrimSpace(stringField(m, "credentialId"))
	model := strings.TrimSpace(stringField(m, "model"))
	if credID == "" {
		if model == "" {
			return nil, nil
		}
		if inferred := s.inferModelBinding(ctx, owner, model); inferred != nil {
			inferred.Parameters = sanitizeModelBindingParameters(paramsOf(m))
			return inferred, nil
		}
		return nil, fmt.Errorf("modelBinding.credentialId required")
	}
	cred, err := s.loadOwnedCredential(ctx, owner, credID)
	if err != nil {
		return nil, fmt.Errorf("modelBinding.credentialId not found")
	}
	if model == "" {
		return nil, fmt.Errorf("modelBinding.model required")
	}
	return &AgentModelBinding{
		CredentialID: cred.CredentialID,
		Provider:     cred.Type,
		Model:        model,
		Parameters:   sanitizeModelBindingParameters(paramsOf(m)),
	}, nil
}

func paramsOf(m map[string]any) map[string]any {
	params, _ := m["parameters"].(map[string]any)
	return params
}

func stringField(m map[string]any, key string) string {
	v, _ := m[key].(string)
	return v
}

// inferModelBinding finds an owned credential that lists model in its saved
// catalog. Used when a snapshot only stored the model id (no credentialId).
func (s *Server) inferModelBinding(ctx context.Context, owner, model string) *AgentModelBinding {
	model = strings.TrimSpace(model)
	if owner == "" || model == "" {
		return nil
	}
	rows, err := s.db.Pool.Query(ctx,
		credentialSelect+` WHERE v.owner_id=$1 AND v.archived_at IS NULL ORDER BY c.created_at ASC`,
		owner)
	if err != nil {
		return nil
	}
	defer rows.Close()
	for rows.Next() {
		r, serr := scanCredential(rows)
		if serr != nil {
			continue
		}
		for _, listed := range r.savedModels() {
			if listed == model {
				return &AgentModelBinding{
					CredentialID: r.CredentialID,
					Provider:     r.Type,
					Model:        model,
				}
			}
		}
	}
	return nil
}

// ensureSnapshotModelBinding fills a missing credentialId on the version
// snapshot so pinned sessions still resolve OpenAI-compatible endpoints.
func (s *Server) ensureSnapshotModelBinding(ctx context.Context, owner, agentID string, snap any) any {
	m, ok := snap.(map[string]any)
	if !ok {
		return snap
	}
	if mb, ok := m["modelBinding"].(map[string]any); ok {
		if strings.TrimSpace(stringField(mb, "credentialId")) != "" {
			return m
		}
	}
	if a, err := s.loadAgent(ctx, owner, agentID); err == nil {
		if binding := parseJSONRaw(deref(a.ModelBindingJSON)); binding != nil {
			if bm, ok := binding.(map[string]any); ok && strings.TrimSpace(stringField(bm, "credentialId")) != "" {
				m["modelBinding"] = binding
				return m
			}
		}
	}
	model := strings.TrimSpace(stringField(m, "model"))
	if mb, ok := m["modelBinding"].(map[string]any); ok {
		if bound := strings.TrimSpace(stringField(mb, "model")); bound != "" {
			model = bound
		}
	}
	if inferred := s.inferModelBinding(ctx, owner, model); inferred != nil {
		m["modelBinding"] = inferred
	}
	return m
}

// withModelBinding attaches the stored binding to an agent version snapshot so
// the data plane sees it when it resolves a session from agent_versions.
func withModelBinding(snap gin.H, bindingJSON string) gin.H {
	if v := parseJSONRaw(bindingJSON); v != nil {
		snap["modelBinding"] = v
	}
	return snap
}
