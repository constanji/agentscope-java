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
	"os"
	"path/filepath"
	"strings"
)

// agentDiskRoot is the canonical on-disk workspace for an agent under WorkspaceRoot.
func (s *Server) agentDiskRoot(owner, agentID string) string {
	return filepath.Join(s.cfg.WorkspaceRoot, owner, agentID)
}

// isExclusiveAgentDisk reports whether path is exactly the managed private workspace
// for this agent (safe to RemoveAll on create rollback or agent delete).
func (s *Server) isExclusiveAgentDisk(owner, agentID, path string) bool {
	path = strings.TrimSpace(path)
	if path == "" || agentID == "" || owner == "" {
		return false
	}
	want, err := filepath.Abs(s.agentDiskRoot(owner, agentID))
	if err != nil {
		return false
	}
	got, err := filepath.Abs(path)
	if err != nil {
		return false
	}
	return filepath.Clean(want) == filepath.Clean(got)
}

// ensureAgentDisk prepares path for create. When the directory did not exist and is the
// exclusive agent disk root, createdExclusive is set so callers may safely RemoveAll it
// on transactional failure. Pre-existing or explicitly reused paths are never marked.
func ensureAgentDisk(path string, exclusive bool) (createdExclusive string, err error) {
	_, statErr := os.Stat(path)
	if statErr == nil {
		return "", nil
	}
	if !os.IsNotExist(statErr) {
		return "", statErr
	}
	if err := os.MkdirAll(path, 0o755); err != nil {
		return "", err
	}
	if exclusive {
		return path, nil
	}
	return "", nil
}

func rollbackCreatedDisk(createdExclusive string) {
	if createdExclusive == "" {
		return
	}
	_ = os.RemoveAll(createdExclusive)
}
