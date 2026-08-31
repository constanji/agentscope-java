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
	"strings"

	"github.com/gin-gonic/gin"
)

// The credential facade is the console-facing view over vault_credentials. It
// hides vault plumbing: callers name a provider type, a label and a secret, and
// the server files the credential in an implicit per-owner vault. Secrets are
// write-only — every read path returns hasSecret plus a masked tail.

const (
	credentialTypeDashscope        = "dashscope"
	credentialTypeOpenAICompatible = "openai_compatible"

	// dashscopeTarget is the sentinel stored in vault_credentials.target for
	// DashScope credentials, which have no caller-supplied endpoint.
	dashscopeTarget = "default"

	// dashscopeBaseURL is the OpenAI-compatible DashScope endpoint used whenever
	// a DashScope credential needs a concrete URL.
	dashscopeBaseURL = "https://dashscope.aliyuncs.com/compatible-mode/v1"

	// defaultEndpointsRole marks the implicit vault backing this facade.
	defaultEndpointsRole = "default-endpoints"

	defaultEndpointsVaultName = "Default endpoints"
)

func (s *Server) registerCredentials(r gin.IRouter) {
	r.GET("/api/credential-schemas", s.listCredentialSchemas)
	r.GET("/api/credentials", s.listCredentialsFacade)
	r.POST("/api/credentials", s.createCredentialFacade)
	r.PATCH("/api/credentials/:id", s.patchCredentialFacade)
	r.DELETE("/api/credentials/:id", s.deleteCredentialFacade)
	r.POST("/api/credentials/:id/validate", s.validateCredentialFacade)
}

type credentialFieldSchema struct {
	Name        string `json:"name"`
	Label       string `json:"label"`
	Type        string `json:"type"`
	Required    bool   `json:"required"`
	Placeholder string `json:"placeholder,omitempty"`
	HelpText    string `json:"helpText,omitempty"`
}

type credentialSchema struct {
	Type            string                  `json:"type"`
	Label           string                  `json:"label"`
	Description     string                  `json:"description"`
	RequiresBaseURL bool                    `json:"requiresBaseUrl"`
	DefaultBaseURL  string                  `json:"defaultBaseUrl,omitempty"`
	Fields          []credentialFieldSchema `json:"fields"`
}

// credentialSchemas is deliberately limited to the two provider types the model
// picker supports. Other vault credential types stay on the vault API.
var credentialSchemas = []credentialSchema{
	{
		Type:            credentialTypeDashscope,
		Label:           "Alibaba Cloud DashScope",
		Description:     "Qwen models via the DashScope OpenAI-compatible endpoint. The endpoint is fixed, so only an API key is required.",
		RequiresBaseURL: false,
		DefaultBaseURL:  dashscopeBaseURL,
		Fields: []credentialFieldSchema{
			{Name: "label", Label: "Label", Type: "string", Required: true, Placeholder: "DashScope production"},
			{Name: "secret", Label: "API key", Type: "secret", Required: true, Placeholder: "sk-...", HelpText: "Stored encrypted; never returned by the API."},
		},
	},
	{
		Type:            credentialTypeOpenAICompatible,
		Label:           "OpenAI-compatible endpoint",
		Description:     "Any endpoint exposing the OpenAI chat completions API, including self-hosted gateways.",
		RequiresBaseURL: true,
		Fields: []credentialFieldSchema{
			{Name: "label", Label: "Label", Type: "string", Required: true, Placeholder: "Internal gateway"},
			{Name: "baseUrl", Label: "Base URL", Type: "url", Required: true, Placeholder: "https://api.example.com/v1", HelpText: "Without a trailing /models; the server appends it when listing models."},
			{Name: "secret", Label: "API key", Type: "secret", Required: true, Placeholder: "sk-...", HelpText: "Stored encrypted; never returned by the API."},
		},
	},
}

func supportedCredentialType(t string) bool {
	return t == credentialTypeDashscope || t == credentialTypeOpenAICompatible
}

// credentialRow is one vault_credentials row plus the vault it lives in. The
// table has no updated_at column, so created_at doubles as both timestamps in
// the summary DTO.
type credentialRow struct {
	CredentialID string
	VaultID      string
	Type         string
	Label        string
	Target       string
	Ciphertext   []byte
	CreatedAt    int64
	ModelsJSON   *string
}

// effectiveBaseURL is the URL a client should call for this credential, or ""
// when the credential carries no endpoint.
func (r credentialRow) effectiveBaseURL() string {
	if r.Type == credentialTypeDashscope {
		return dashscopeBaseURL
	}
	if r.Target == "" || r.Target == dashscopeTarget {
		return ""
	}
	return r.Target
}

// reportedBaseURL is the baseUrl echoed back to the console: nil for DashScope,
// whose endpoint is not caller-owned.
func (r credentialRow) reportedBaseURL() any {
	if r.Type == credentialTypeDashscope || r.Target == "" || r.Target == dashscopeTarget {
		return nil
	}
	return r.Target
}

// maskSecret renders a secret tail for display. Anything short enough that the
// tail would leak most of the value is masked entirely.
func maskSecret(secret string) string {
	if len(secret) > 4 {
		return "****" + secret[len(secret)-4:]
	}
	return "****"
}

// toSummary never includes the plaintext secret; it only reports whether one
// decrypts and its last four characters.
func (s *Server) toSummary(r credentialRow) gin.H {
	hasSecret := false
	masked := "****"
	if secret, err := decryptAESGCM(s.vaultKey, r.Ciphertext); err == nil && strings.TrimSpace(secret) != "" {
		hasSecret = true
		masked = maskSecret(secret)
	}
	return gin.H{
		"id":           r.CredentialID,
		"vaultId":      r.VaultID,
		"type":         r.Type,
		"label":        r.Label,
		"baseUrl":      r.reportedBaseURL(),
		"hasSecret":    hasSecret,
		"maskedSecret": masked,
		"models":       r.savedModels(),
		"createdAt":    r.CreatedAt,
		"updatedAt":    r.CreatedAt,
	}
}

func (r credentialRow) savedModels() []string {
	if r.ModelsJSON == nil {
		return []string{}
	}
	return normalizeCredentialModels(parseStringSlice(*r.ModelsJSON))
}

const maxCredentialModels = 128
const maxCredentialModelLen = 200

func normalizeCredentialModels(in []string) []string {
	seen := map[string]struct{}{}
	out := make([]string, 0, len(in))
	for _, m := range in {
		m = strings.TrimSpace(m)
		if m == "" {
			continue
		}
		if len(m) > maxCredentialModelLen {
			m = m[:maxCredentialModelLen]
		}
		if _, ok := seen[m]; ok {
			continue
		}
		seen[m] = struct{}{}
		out = append(out, m)
		if len(out) >= maxCredentialModels {
			break
		}
	}
	return out
}

const credentialSelect = `SELECT c.credential_id, c.vault_id, c.type, c.label, c.target, c.ciphertext, c.created_at, c.models_json
	FROM vault_credentials c JOIN vaults v ON v.vault_id = c.vault_id`

func scanCredential(sc interface{ Scan(dest ...any) error }) (credentialRow, error) {
	var r credentialRow
	err := sc.Scan(&r.CredentialID, &r.VaultID, &r.Type, &r.Label, &r.Target, &r.Ciphertext, &r.CreatedAt, &r.ModelsJSON)
	return r, err
}

// loadOwnedCredential finds a credential in any live vault owned by owner. The
// facade files new credentials in the implicit default vault, but credentials
// added through the vault API stay reachable.
func (s *Server) loadOwnedCredential(ctx context.Context, owner, credentialID string) (credentialRow, error) {
	if strings.TrimSpace(owner) == "" || strings.TrimSpace(credentialID) == "" {
		return credentialRow{}, fmt.Errorf("credential not found")
	}
	row := s.db.Pool.QueryRow(ctx,
		credentialSelect+` WHERE c.credential_id=$1 AND v.owner_id=$2 AND v.archived_at IS NULL`,
		credentialID, owner)
	return scanCredential(row)
}

// getOrCreateDefaultVault returns the implicit endpoints vault for owner,
// creating it on first use. The lookup runs inside a transaction with SELECT
// FOR UPDATE; the partial unique index on (owner_id, default_role) settles the
// race when two callers both find nothing.
func (s *Server) getOrCreateDefaultVault(ctx context.Context, owner string) (string, error) {
	if strings.TrimSpace(owner) == "" {
		return "", fmt.Errorf("owner required")
	}
	tx, err := s.db.Pool.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var id string
	err = tx.QueryRow(ctx,
		`SELECT vault_id FROM vaults
		 WHERE owner_id=$1 AND default_role=$2 AND archived_at IS NULL
		 ORDER BY created_at LIMIT 1 FOR UPDATE`, owner, defaultEndpointsRole).Scan(&id)
	if err == nil && id != "" {
		return id, tx.Commit(ctx)
	}

	// Vaults created before default_role existed carry the role in metadata.
	// Adopt one of those instead of creating a second implicit vault.
	err = tx.QueryRow(ctx,
		`SELECT vault_id FROM vaults
		 WHERE owner_id=$1 AND archived_at IS NULL AND default_role IS NULL
		   AND metadata_json IS NOT NULL AND metadata_json <> ''
		   AND metadata_json::jsonb ->> 'role' = $2
		 ORDER BY created_at LIMIT 1 FOR UPDATE`, owner, defaultEndpointsRole).Scan(&id)
	if err == nil && id != "" {
		if _, uerr := tx.Exec(ctx,
			`UPDATE vaults SET default_role=$1 WHERE vault_id=$2`, defaultEndpointsRole, id); uerr != nil {
			return "", uerr
		}
		return id, tx.Commit(ctx)
	}

	id = shortID("vault_")
	now := nowMillis()
	meta := mustJSON(map[string]any{"role": defaultEndpointsRole})
	if _, err := tx.Exec(ctx,
		`INSERT INTO vaults (vault_id, owner_id, display_name, metadata_json, default_role, created_at, updated_at)
		 VALUES ($1,$2,$3,$4,$5,$6,$6)`,
		id, owner, defaultEndpointsVaultName, meta, defaultEndpointsRole, now); err != nil {
		// A concurrent create won; the unique index rejected this insert and the
		// winner's row is committed, so read it back outside the failed tx.
		_ = tx.Rollback(ctx)
		var existing string
		if qerr := s.db.Pool.QueryRow(ctx,
			`SELECT vault_id FROM vaults
			 WHERE owner_id=$1 AND default_role=$2 AND archived_at IS NULL
			 ORDER BY created_at LIMIT 1`, owner, defaultEndpointsRole).Scan(&existing); qerr == nil && existing != "" {
			return existing, nil
		}
		return "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return "", err
	}
	return id, nil
}

func (s *Server) listCredentialSchemas(c *gin.Context) {
	c.JSON(http.StatusOK, credentialSchemas)
}

func (s *Server) listCredentialsFacade(c *gin.Context) {
	owner := currentUserID(c)
	rows, err := s.db.Pool.Query(c.Request.Context(),
		credentialSelect+` WHERE v.owner_id=$1 AND v.archived_at IS NULL AND c.type = ANY($2)
		 ORDER BY c.created_at`,
		owner, []string{credentialTypeDashscope, credentialTypeOpenAICompatible})
	if err != nil {
		writeErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	list := []gin.H{}
	for rows.Next() {
		r, err := scanCredential(rows)
		if err != nil {
			writeErr(c, http.StatusInternalServerError, err.Error())
			return
		}
		list = append(list, s.toSummary(r))
	}
	c.JSON(http.StatusOK, list)
}

// credentialCreateReq carries no id: the server always mints one so a caller
// cannot collide with or overwrite another owner's credential.
type credentialCreateReq struct {
	Type    string `json:"type"`
	Label   string `json:"label"`
	Secret  string `json:"secret"`
	BaseURL string `json:"baseUrl"`
}

type credentialPatchReq struct {
	Label   *string   `json:"label"`
	BaseURL *string   `json:"baseUrl"`
	Secret  *string   `json:"secret"`
	Models  *[]string `json:"models"`
}

// credentialTarget maps the facade's baseUrl onto vault_credentials.target.
func credentialTarget(credType, baseURL string) (string, error) {
	baseURL = strings.TrimSpace(baseURL)
	switch credType {
	case credentialTypeDashscope:
		if baseURL != "" {
			return "", fmt.Errorf("baseUrl is not configurable for dashscope credentials")
		}
		return dashscopeTarget, nil
	case credentialTypeOpenAICompatible:
		if baseURL == "" {
			return "", fmt.Errorf("baseUrl required for openai_compatible credentials")
		}
		if err := validateBaseURLShape(baseURL); err != nil {
			return "", err
		}
		return strings.TrimRight(baseURL, "/"), nil
	default:
		return "", fmt.Errorf("unsupported credential type: %s", credType)
	}
}

func (s *Server) createCredentialFacade(c *gin.Context) {
	owner := currentUserID(c)
	var req credentialCreateReq
	if err := c.ShouldBindJSON(&req); err != nil {
		writeTextErr(c, http.StatusBadRequest, "invalid body")
		return
	}
	req.Type = strings.TrimSpace(req.Type)
	req.Label = strings.TrimSpace(req.Label)
	if !supportedCredentialType(req.Type) {
		writeTextErr(c, http.StatusBadRequest, "type must be dashscope or openai_compatible")
		return
	}
	if req.Label == "" {
		writeTextErr(c, http.StatusBadRequest, "label required")
		return
	}
	if strings.TrimSpace(req.Secret) == "" {
		writeTextErr(c, http.StatusBadRequest, "secret required")
		return
	}
	target, err := credentialTarget(req.Type, req.BaseURL)
	if err != nil {
		writeTextErr(c, http.StatusBadRequest, err.Error())
		return
	}
	vaultID, err := s.getOrCreateDefaultVault(c.Request.Context(), owner)
	if err != nil {
		writeTextErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	ct, err := encryptAESGCM(s.vaultKey, req.Secret)
	if err != nil {
		writeTextErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	id := shortID("cred_")
	now := nowMillis()
	if _, err := s.db.Pool.Exec(c.Request.Context(),
		`INSERT INTO vault_credentials (credential_id, vault_id, type, label, target, ciphertext, models_json, created_at)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
		id, vaultID, req.Type, req.Label, target, ct, "[]", now); err != nil {
		writeTextErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	c.JSON(http.StatusOK, s.toSummary(credentialRow{
		CredentialID: id, VaultID: vaultID, Type: req.Type, Label: req.Label,
		Target: target, Ciphertext: ct, CreatedAt: now,
	}))
}

func (s *Server) patchCredentialFacade(c *gin.Context) {
	owner := currentUserID(c)
	cred, err := s.loadOwnedCredential(c.Request.Context(), owner, c.Param("id"))
	if err != nil {
		writeErr(c, http.StatusNotFound, "credential not found")
		return
	}
	body, err := io.ReadAll(io.LimitReader(c.Request.Body, 1<<20))
	if err != nil {
		writeTextErr(c, http.StatusBadRequest, "invalid body")
		return
	}
	// The type of an existing credential is immutable: changing it would
	// reinterpret the stored target and secret. Reject the key rather than
	// silently ignoring it.
	var keys map[string]json.RawMessage
	if err := json.Unmarshal(body, &keys); err != nil {
		writeTextErr(c, http.StatusBadRequest, "invalid body")
		return
	}
	if _, present := keys["type"]; present {
		writeTextErr(c, http.StatusBadRequest, "type cannot be changed")
		return
	}
	var req credentialPatchReq
	if err := json.Unmarshal(body, &req); err != nil {
		writeTextErr(c, http.StatusBadRequest, "invalid body")
		return
	}

	label := cred.Label
	if req.Label != nil {
		label = strings.TrimSpace(*req.Label)
		if label == "" {
			writeTextErr(c, http.StatusBadRequest, "label cannot be empty")
			return
		}
	}
	target := cred.Target
	if req.BaseURL != nil {
		t, terr := credentialTarget(cred.Type, *req.BaseURL)
		if terr != nil {
			writeTextErr(c, http.StatusBadRequest, terr.Error())
			return
		}
		target = t
	}
	ct := cred.Ciphertext
	if req.Secret != nil {
		if strings.TrimSpace(*req.Secret) == "" {
			// An empty PATCH secret is an explicit no-op, allowing clients to send
			// optional form fields without rotating or clearing the stored key.
			req.Secret = nil
		} else {
			ct, err = encryptAESGCM(s.vaultKey, *req.Secret)
			if err != nil {
				writeTextErr(c, http.StatusInternalServerError, err.Error())
				return
			}
		}
	}
	modelsJSON := deref(cred.ModelsJSON)
	if modelsJSON == "" {
		modelsJSON = "[]"
	}
	if req.Models != nil {
		modelsJSON = mustJSON(normalizeCredentialModels(*req.Models))
	}
	if _, err := s.db.Pool.Exec(c.Request.Context(),
		`UPDATE vault_credentials SET label=$1, target=$2, ciphertext=$3, models_json=$4 WHERE credential_id=$5`,
		label, target, ct, modelsJSON, cred.CredentialID); err != nil {
		writeTextErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	cred.Label = label
	cred.Target = target
	cred.Ciphertext = ct
	cred.ModelsJSON = &modelsJSON
	c.JSON(http.StatusOK, s.toSummary(cred))
}

func (s *Server) deleteCredentialFacade(c *gin.Context) {
	owner := currentUserID(c)
	cred, err := s.loadOwnedCredential(c.Request.Context(), owner, c.Param("id"))
	if err != nil {
		writeErr(c, http.StatusNotFound, "credential not found")
		return
	}
	if _, err := s.db.Pool.Exec(c.Request.Context(),
		`DELETE FROM vault_credentials WHERE credential_id=$1`, cred.CredentialID); err != nil {
		writeErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	c.Status(http.StatusNoContent)
}

// validateCredentialFacade checks that the stored secret decrypts and, when the
// credential carries an endpoint, that the endpoint answers a bounded model
// listing. It never returns the secret.
func (s *Server) validateCredentialFacade(c *gin.Context) {
	owner := currentUserID(c)
	cred, err := s.loadOwnedCredential(c.Request.Context(), owner, c.Param("id"))
	if err != nil {
		writeErr(c, http.StatusNotFound, "credential not found")
		return
	}
	checks := gin.H{}
	ok := true
	secret, derr := decryptAESGCM(s.vaultKey, cred.Ciphertext)
	if derr != nil || strings.TrimSpace(secret) == "" {
		checks["decrypt"] = "failed"
		ok = false
	} else {
		checks["decrypt"] = "ok"
	}
	if ok {
		baseURL := cred.effectiveBaseURL()
		if baseURL == "" {
			checks["endpoint"] = "skipped"
		} else if models, ferr := s.fetchUpstreamModels(c.Request.Context(), baseURL, secret); ferr != nil {
			msg := ferr.Error()
			if strings.Contains(msg, "authentication failed") {
				checks["endpoint"] = "unauthorized: " + msg
			} else {
				checks["endpoint"] = "unreachable: " + msg
			}
			ok = false
		} else {
			checks["endpoint"] = "ok"
			checks["modelCount"] = len(models)
		}
	}
	c.JSON(http.StatusOK, gin.H{"ok": ok, "checks": checks, "checkedAt": nowMillis()})
}

// resolveCredentialSecret decrypts a credential the owner owns. Callers must
// never surface the result on a console-facing route.
func (s *Server) resolveCredentialSecret(ctx context.Context, owner, credentialID string) (credentialRow, string, error) {
	cred, err := s.loadOwnedCredential(ctx, owner, credentialID)
	if err != nil {
		return credentialRow{}, "", fmt.Errorf("credential not found")
	}
	secret, err := decryptAESGCM(s.vaultKey, cred.Ciphertext)
	if err != nil {
		return credentialRow{}, "", fmt.Errorf("credential secret cannot be decrypted")
	}
	return cred, secret, nil
}
