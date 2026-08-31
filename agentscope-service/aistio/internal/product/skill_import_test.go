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
// See the License for the specific License for the specific language governing
// permissions and limitations under the License.

package product

import (
	"archive/zip"
	"bytes"
	"strings"
	"testing"
)

const sampleSkillMD = "---\nname: contract-review\ndescription: Review contracts\n---\n\n# Contract review\n"

func zipBytes(t *testing.T, files map[string]string) []byte {
	t.Helper()
	buf := new(bytes.Buffer)
	zw := zip.NewWriter(buf)
	for name, content := range files {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write([]byte(content)); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestNormaliseSkillArchiveMarkdown(t *testing.T) {
	got, err := normaliseSkillArchive([]byte(sampleSkillMD), "SKILL.md")
	if err != nil {
		t.Fatal(err)
	}
	if got.Name != "contract-review" {
		t.Fatalf("name=%q", got.Name)
	}
	if !strings.Contains(got.Markdown, "Contract review") {
		t.Fatalf("markdown missing body")
	}
}

func TestNormaliseSkillArchiveZipRoot(t *testing.T) {
	data := zipBytes(t, map[string]string{
		"SKILL.md":             sampleSkillMD,
		"references/guide.md":  "# guide",
		"scripts/check.sh":     "#!/bin/sh\necho ok\n",
		"__MACOSX/._SKILL.md":  "junk",
	})
	got, err := normaliseSkillArchive(data, "contract-review.zip")
	if err != nil {
		t.Fatal(err)
	}
	if got.Name != "contract-review" {
		t.Fatalf("name=%q", got.Name)
	}
	if _, ok := got.Files["references/guide.md"]; !ok {
		t.Fatal("expected resource file")
	}
	if _, ok := got.Files["__MACOSX/._SKILL.md"]; ok {
		t.Fatal("macOS junk should be skipped")
	}
}

func TestNormaliseSkillArchiveZipOneLevel(t *testing.T) {
	data := zipBytes(t, map[string]string{
		"contract-review/SKILL.md":            sampleSkillMD,
		"contract-review/references/guide.md": "# guide",
	})
	got, err := normaliseSkillArchive(data, "pack.skill")
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := got.Files["SKILL.md"]; !ok {
		t.Fatal("SKILL.md should be at skill root after prefix strip")
	}
	if _, ok := got.Files["references/guide.md"]; !ok {
		t.Fatal("resources should be relative to skill root")
	}
}

func TestNormaliseSkillArchiveZipNestedRejected(t *testing.T) {
	data := zipBytes(t, map[string]string{
		"a/b/SKILL.md": sampleSkillMD,
	})
	_, err := normaliseSkillArchive(data, "nested.zip")
	if err == nil || !strings.Contains(err.Error(), "exactly one") {
		t.Fatalf("expected nested SKILL.md rejection, got %v", err)
	}
}

func TestNormaliseSkillArchiveUnsupported(t *testing.T) {
	_, err := normaliseSkillArchive([]byte("x"), "notes.txt")
	if err == nil || !strings.Contains(err.Error(), "Only .md") {
		t.Fatalf("got %v", err)
	}
}

func TestNormaliseSkillFolder(t *testing.T) {
	got, err := normaliseSkillFolder(map[string][]byte{
		"contract-review/SKILL.md":            []byte(sampleSkillMD),
		"contract-review/references/guide.md": []byte("# guide"),
	})
	if err != nil {
		t.Fatal(err)
	}
	if got.Name != "contract-review" {
		t.Fatalf("name=%q", got.Name)
	}
	if _, ok := got.Files["references/guide.md"]; !ok {
		t.Fatal("expected stripped resource path")
	}
}

func TestNormaliseSkillFolderMissingSkillMd(t *testing.T) {
	_, err := normaliseSkillFolder(map[string][]byte{
		"notes.md": []byte("# hi"),
	})
	if err == nil || !strings.Contains(err.Error(), "SKILL.md") {
		t.Fatalf("got %v", err)
	}
}

func TestSkillNameValidation(t *testing.T) {
	_, err := skillNameFromMarkdown("---\nname: Contract Review\n---\n", "fallback")
	if err == nil {
		t.Fatal("expected invalid name")
	}
}
