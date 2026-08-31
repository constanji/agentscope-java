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

func TestCleanRelPathAllowsMarketplaceSidecar(t *testing.T) {
	got, err := cleanRelPath("skills/contract-ai-review/.marketplace.json")
	if err != nil {
		t.Fatal(err)
	}
	if got != "skills/contract-ai-review/.marketplace.json" {
		t.Fatalf("got %q", got)
	}
}

func TestSkillLibraryListItemReadsMarketplaceSidecar(t *testing.T) {
	files := map[string]string{
		"skills/contract-ai-review/SKILL.md":          "---\nname: 合同审查\ndescription: review\n---\n",
		"skills/contract-ai-review/.marketplace.json": `{"marketplaceId":"clawhub","type":"clawhub","skillName":"contract-ai-review"}`,
	}
	item := skillLibraryListItem("contract-ai-review", files["skills/contract-ai-review/SKILL.md"], files, nil)
	if item["origin"] != "marketplace" {
		t.Fatalf("origin=%v", item["origin"])
	}
	if item["name"] != "合同审查" {
		t.Fatalf("name=%v", item["name"])
	}
	from, ok := item["installedFrom"].(gin.H)
	if !ok || from["skillName"] != "contract-ai-review" {
		t.Fatalf("installedFrom=%v", item["installedFrom"])
	}
}

func TestSkillLibraryListItemFallsBackToWorkspaceSkillsJSON(t *testing.T) {
	files := map[string]string{
		"skills/foo/SKILL.md": "---\nname: Foo\n---\n",
	}
	names := marketplaceSkillNames(`[{"type":"marketplace","name":"foo","id":"foo"}]`)
	item := skillLibraryListItem("foo", files["skills/foo/SKILL.md"], files, names)
	if item["origin"] != "marketplace" {
		t.Fatalf("origin=%v names=%v", item["origin"], names)
	}
}

func TestSkillLibraryListItemKeepsUploadOrigin(t *testing.T) {
	files := map[string]string{
		"skills/local/SKILL.md": "---\nname: local\n---\n",
	}
	item := skillLibraryListItem("local", files["skills/local/SKILL.md"], files, map[string]bool{})
	if item["origin"] != "custom" {
		t.Fatalf("origin=%v", item["origin"])
	}
}
