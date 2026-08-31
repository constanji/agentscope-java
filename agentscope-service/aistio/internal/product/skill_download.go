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
	"archive/tar"
	"fmt"
	"net/http"
	"path"
	"sort"
	"strings"

	"github.com/gin-gonic/gin"
)

func (s *Server) wsDownloadSkill(c *gin.Context) {
	owner := currentUserID(c)
	id := c.Param("id")
	name := c.Param("name")
	if _, err := s.loadWorkspace(c.Request.Context(), owner, id); err != nil {
		writeErr(c, http.StatusNotFound, "workspace not found")
		return
	}
	if name == "" || strings.Contains(name, "..") {
		writeErr(c, http.StatusBadRequest, "invalid name")
		return
	}
	files, err := s.listWorkspaceFileContents(c.Request.Context(), owner, scopeTypeWorkspace, id, "skills/"+name)
	if err != nil {
		writeErr(c, http.StatusInternalServerError, err.Error())
		return
	}
	prefix := "skills/" + name + "/"
	var rels []string
	for p := range files {
		rel := strings.TrimPrefix(p, prefix)
		if rel == "" || rel == p {
			if p == "skills/"+name+"/SKILL.md" {
				rels = append(rels, "SKILL.md")
			}
			continue
		}
		rels = append(rels, rel)
	}
	if len(rels) == 0 {
		if _, ok := files["skills/"+name+"/SKILL.md"]; !ok {
			writeErr(c, http.StatusNotFound, "skill not found")
			return
		}
	}
	sort.Strings(rels)
	filename := path.Base(name) + ".tar"
	c.Header("Content-Type", "application/x-tar")
	c.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	tw := tar.NewWriter(c.Writer)
	defer tw.Close()
	for _, rel := range rels {
		content := files[prefix+rel]
		if rel == "SKILL.md" && content == "" {
			content = files["skills/"+name+"/SKILL.md"]
		}
		hdr := &tar.Header{
			Name: name + "/" + rel,
			Mode: 0o644,
			Size: int64(len(content)),
		}
		if strings.HasPrefix(rel, "scripts/") {
			hdr.Mode = 0o755
		}
		if err := tw.WriteHeader(hdr); err != nil {
			return
		}
		if _, err := tw.Write([]byte(content)); err != nil {
			return
		}
	}
}
