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
	"testing"
)

func TestIsExclusiveAgentDisk(t *testing.T) {
	s := &Server{cfg: Config{WorkspaceRoot: t.TempDir()}}
	owner, id := "u1", "ag_x"
	want := s.agentDiskRoot(owner, id)
	if !s.isExclusiveAgentDisk(owner, id, want) {
		t.Fatal("canonical path should be exclusive")
	}
	if s.isExclusiveAgentDisk(owner, id, filepath.Join(s.cfg.WorkspaceRoot, "other")) {
		t.Fatal("foreign path must not be exclusive")
	}
	if s.isExclusiveAgentDisk(owner, id, "") {
		t.Fatal("empty path must not be exclusive")
	}
}

func TestEnsureAgentDiskOnlyMarksNewExclusive(t *testing.T) {
	root := t.TempDir()
	exclusive := filepath.Join(root, "owner", "ag_1")

	created, err := ensureAgentDisk(exclusive, true)
	if err != nil {
		t.Fatal(err)
	}
	if created == "" {
		t.Fatal("new exclusive dir should be marked created")
	}
	if _, err := os.Stat(exclusive); err != nil {
		t.Fatal("dir should exist")
	}

	// Second call: already exists — never mark for rollback delete.
	created2, err := ensureAgentDisk(exclusive, true)
	if err != nil {
		t.Fatal(err)
	}
	if created2 != "" {
		t.Fatal("pre-existing exclusive dir must not be marked created")
	}

	reused := filepath.Join(root, "shared-reuse")
	if err := os.MkdirAll(reused, 0o755); err != nil {
		t.Fatal(err)
	}
	marker := filepath.Join(reused, "keep-me.txt")
	if err := os.WriteFile(marker, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	created3, err := ensureAgentDisk(reused, false)
	if err != nil {
		t.Fatal(err)
	}
	if created3 != "" {
		t.Fatal("reused non-exclusive path must not be marked")
	}
	rollbackCreatedDisk(created3)
	if _, err := os.Stat(marker); err != nil {
		t.Fatal("rollback must not delete reused workspace contents")
	}

	rollbackCreatedDisk(created)
	if _, err := os.Stat(exclusive); !os.IsNotExist(err) {
		t.Fatal("rollback should remove newly created exclusive dir")
	}
}
