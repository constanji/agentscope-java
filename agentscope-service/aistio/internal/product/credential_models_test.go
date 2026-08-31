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
	"net"
	"testing"
)

func TestNormalizeCredentialModels(t *testing.T) {
	got := normalizeCredentialModels([]string{"  deepseek-chat ", "", "deepseek-chat", "qwen-plus"})
	if len(got) != 2 || got[0] != "deepseek-chat" || got[1] != "qwen-plus" {
		t.Fatalf("unexpected %v", got)
	}
	long := make([]byte, maxCredentialModelLen+10)
	for i := range long {
		long[i] = 'a'
	}
	trimmed := normalizeCredentialModels([]string{string(long)})
	if len(trimmed) != 1 || len(trimmed[0]) != maxCredentialModelLen {
		t.Fatalf("expected truncated id, got %#v", trimmed)
	}
}

func TestStaticModelsForDeepSeek(t *testing.T) {
	cred := credentialRow{Type: credentialTypeOpenAICompatible, Target: "https://api.deepseek.com/v1"}
	got := staticModelsFor(cred)
	found := false
	for _, id := range got {
		if id == "deepseek-v4-flash" {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("expected deepseek catalog, got %v", got)
	}
}

func TestOpenAIModelListURLsPrefersV1(t *testing.T) {
	got := openaiModelListURLs("https://api.deepseek.com")
	if len(got) != 2 || got[0] != "https://api.deepseek.com/v1/models" || got[1] != "https://api.deepseek.com/models" {
		t.Fatalf("host root should try /v1 first: %v", got)
	}
	got = openaiModelListURLs("https://api.deepseek.com/v1/")
	if len(got) != 1 || got[0] != "https://api.deepseek.com/v1/models" {
		t.Fatalf("versioned base should only hit /models: %v", got)
	}
}

func TestGuardDialAddressAllowsProxyFakeIP(t *testing.T) {
	if err := guardDialAddress("198.18.0.211:443"); err != nil {
		t.Fatalf("fake-ip should be dialable: %v", err)
	}
	if err := guardDialAddress("8.8.8.8:443"); err != nil {
		t.Fatalf("public IP should be dialable: %v", err)
	}
	if err := guardDialAddress("127.0.0.1:443"); err == nil {
		t.Fatal("loopback should stay blocked")
	}
	if err := guardDialAddress("10.0.0.1:443"); err == nil {
		t.Fatal("private IP should stay blocked")
	}
	if err := guardDialAddress("169.254.169.254:80"); err == nil {
		t.Fatal("link-local metadata should stay blocked")
	}
}

func TestAssertRoutableBaseURLRejectsLiteralFakeIP(t *testing.T) {
	if err := assertRoutableBaseURL("https://api.deepseek.com"); err != nil {
		t.Fatalf("hostname should pass: %v", err)
	}
	if err := assertRoutableBaseURL("https://198.18.0.211"); err == nil {
		t.Fatal("literal fake-ip in baseUrl should be rejected")
	}
	if !isPublicIP(net.ParseIP("1.1.1.1")) {
		t.Fatal("expected 1.1.1.1 public")
	}
	if isPublicIP(net.ParseIP("198.18.0.211")) {
		t.Fatal("literal fake-ip must not count as a public stored endpoint")
	}
}
