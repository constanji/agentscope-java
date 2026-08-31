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
	"encoding/json"
	"testing"
)

func TestParseClawHubSkillList(t *testing.T) {
	raw := []byte(`{
		"items": [
			{
				"slug": "gifgrep",
				"summary": "Search GIFs by caption",
				"topics": ["media", "search"],
				"latestVersion": {"version": "0.20260729.110214"},
				"updatedAt": 1750000000000,
				"stats": {"installs": 12, "downloads": 40},
				"owner": {"handle": "alice", "displayName": "Alice"}
			},
			{"displayName": "no-slug-skipped"}
		]
	}`)
	got, err := parseClawHubSkillList(raw)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 {
		t.Fatalf("expected 1 card, got %d", len(got))
	}
	if got[0]["name"] != "gifgrep" {
		t.Fatalf("name=%v", got[0]["name"])
	}
	if got[0]["author"] != "Alice" {
		t.Fatalf("author=%v", got[0]["author"])
	}
	if got[0]["type"] != marketplaceTypeClawHub {
		t.Fatalf("type=%v", got[0]["type"])
	}
}

func TestParseClawHubSearchResults(t *testing.T) {
	raw := []byte(`{"results":[{"slug":"git","summary":"Git helper","version":"1.2.3"}]}`)
	got, err := parseClawHubSkillList(raw)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0]["name"] != "git" || got[0]["version"] != "1.2.3" {
		b, _ := json.Marshal(got)
		t.Fatalf("unexpected %s", b)
	}
}

func TestParseClawHubSkillPageCursor(t *testing.T) {
	raw := []byte(`{"items":[{"slug":"a","summary":"A"}],"nextCursor":"abc"}`)
	items, next, err := parseClawHubSkillPage(raw, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 1 || next == nil || *next != "abc" {
		t.Fatalf("items=%d next=%v", len(items), next)
	}
	_, searchNext, err := parseClawHubSkillPage(raw, true)
	if err != nil {
		t.Fatal(err)
	}
	if searchNext != nil {
		t.Fatal("search pages must not expose a catalog cursor")
	}
}

func TestIsBuiltinClawHub(t *testing.T) {
	if !isBuiltinClawHub("clawhub") || !isBuiltinClawHub("ClawHub") {
		t.Fatal("expected builtin id")
	}
	if isBuiltinClawHub("mkt_other") {
		t.Fatal("user marketplace is not builtin")
	}
}
