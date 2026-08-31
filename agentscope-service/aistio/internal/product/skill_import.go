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
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"path"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

const maxSkillImportBytes = 50 * 1024 * 1024

var skillDirNameRe = regexp.MustCompile(`^[a-z0-9][a-z0-9-]*$`)

type importedSkill struct {
	Name     string
	Markdown string
	Files    map[string][]byte
}

func skillNameFromMarkdown(markdown, fallback string) (string, error) {
	name, _ := parseSkillFrontmatter(markdown)
	name = strings.TrimSpace(name)
	if name == "" {
		name = strings.TrimSpace(fallback)
	}
	if !skillDirNameRe.MatchString(name) {
		return "", fmt.Errorf("Skill name must contain lowercase letters, digits and hyphens")
	}
	return name, nil
}

func fallbackStem(filename string) string {
	base := path.Base(strings.ReplaceAll(filename, "\\", "/"))
	ext := path.Ext(base)
	stem := strings.ToLower(strings.TrimSuffix(base, ext))
	if stem == "" {
		return "skill"
	}
	return stem
}

func fileContentString(b []byte) string {
	if utf8.Valid(b) {
		return string(b)
	}
	return strings.ToValidUTF8(string(b), "\uFFFD")
}

func skipArchivePath(norm string) bool {
	for _, part := range strings.Split(norm, "/") {
		if part == "__MACOSX" || strings.HasPrefix(part, "._") {
			return true
		}
	}
	return false
}

func readMultipartLimited(fh *multipart.FileHeader) ([]byte, error) {
	if fh.Size > maxSkillImportBytes {
		return nil, fmt.Errorf("Skill package exceeds 50MB")
	}
	f, err := fh.Open()
	if err != nil {
		return nil, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxSkillImportBytes+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > maxSkillImportBytes {
		return nil, fmt.Errorf("Skill package exceeds 50MB")
	}
	return data, nil
}

func normaliseSkillArchive(data []byte, filename string) (*importedSkill, error) {
	if int64(len(data)) > maxSkillImportBytes {
		return nil, fmt.Errorf("Skill package exceeds 50MB")
	}
	ext := strings.ToLower(path.Ext(filename))
	if ext == ".md" {
		md := string(data)
		name, err := skillNameFromMarkdown(md, fallbackStem(filename))
		if err != nil {
			return nil, err
		}
		return &importedSkill{
			Name:     name,
			Markdown: md,
			Files:    map[string][]byte{"SKILL.md": data},
		}, nil
	}
	if ext != ".zip" && ext != ".skill" {
		return nil, fmt.Errorf("Only .md, .zip and .skill files are supported")
	}
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, fmt.Errorf("Invalid skill archive")
	}
	contents := map[string][]byte{}
	var total int64
	for _, f := range zr.File {
		if strings.HasSuffix(f.Name, "/") {
			continue
		}
		norm := strings.ReplaceAll(f.Name, "\\", "/")
		if skipArchivePath(norm) {
			continue
		}
		parts := strings.Split(norm, "/")
		if strings.HasPrefix(norm, "/") {
			return nil, fmt.Errorf("Invalid path in skill archive")
		}
		for _, p := range parts {
			if p == "" || p == "." || p == ".." {
				return nil, fmt.Errorf("Invalid path in skill archive")
			}
		}
		rc, err := f.Open()
		if err != nil {
			return nil, fmt.Errorf("Invalid skill archive")
		}
		b, err := io.ReadAll(io.LimitReader(rc, maxSkillImportBytes+1))
		_ = rc.Close()
		if err != nil {
			return nil, fmt.Errorf("Invalid skill archive")
		}
		total += int64(len(b))
		if total > maxSkillImportBytes {
			return nil, fmt.Errorf("Skill package exceeds 50MB")
		}
		contents[norm] = b
	}
	var skillPaths []string
	for p := range contents {
		if strings.HasSuffix(strings.ToUpper(p), "SKILL.MD") && len(strings.Split(p, "/")) <= 2 {
			skillPaths = append(skillPaths, p)
		}
	}
	if len(skillPaths) != 1 {
		return nil, fmt.Errorf("Archive must contain exactly one root or one-level SKILL.md")
	}
	skillPath := skillPaths[0]
	prefix := ""
	if strings.Contains(skillPath, "/") && len(skillPath) >= len("SKILL.md") {
		prefix = skillPath[:len(skillPath)-len("SKILL.md")]
	}
	files := map[string][]byte{}
	for p, b := range contents {
		rel := p
		if prefix != "" && strings.HasPrefix(p, prefix) {
			rel = p[len(prefix):]
		}
		if rel == "SKILL.md" {
			continue
		}
		files[rel] = b
	}
	mdBytes := contents[skillPath]
	files["SKILL.md"] = mdBytes
	md := string(mdBytes)
	name, err := skillNameFromMarkdown(md, fallbackStem(filename))
	if err != nil {
		return nil, err
	}
	return &importedSkill{Name: name, Markdown: md, Files: files}, nil
}

func normaliseSkillFolder(raw map[string][]byte) (*importedSkill, error) {
	firstParts := map[string]struct{}{}
	for p := range raw {
		norm := strings.ReplaceAll(p, "\\", "/")
		if strings.Contains(norm, "/") {
			firstParts[strings.SplitN(norm, "/", 2)[0]] = struct{}{}
		}
	}
	commonRoot := ""
	if len(firstParts) == 1 {
		for k := range firstParts {
			commonRoot = k
		}
	}
	entries := map[string][]byte{}
	var total int64
	for rawPath, content := range raw {
		total += int64(len(content))
		if total > maxSkillImportBytes {
			return nil, fmt.Errorf("Skill package exceeds 50MB")
		}
		p := strings.ReplaceAll(rawPath, "\\", "/")
		if skipArchivePath(p) {
			continue
		}
		if commonRoot != "" && strings.HasPrefix(p, commonRoot+"/") {
			p = p[len(commonRoot)+1:]
		}
		if strings.HasSuffix(strings.ToUpper(p), "SKILL.MD") {
			entries["SKILL.md"] = content
		} else if p != "" {
			entries[p] = content
		}
	}
	md, ok := entries["SKILL.md"]
	if !ok {
		return nil, fmt.Errorf("Folder must contain SKILL.md")
	}
	fallback := "skill"
	if commonRoot != "" {
		fallback = strings.ToLower(commonRoot)
	}
	name, err := skillNameFromMarkdown(string(md), fallback)
	if err != nil {
		return nil, err
	}
	return &importedSkill{Name: name, Markdown: string(md), Files: entries}, nil
}

func (s *Server) wsImportSkill(c *gin.Context) {
	owner := currentUserID(c)
	id := c.Param("id")
	if _, err := s.loadWorkspace(c.Request.Context(), owner, id); err != nil {
		writeErr(c, http.StatusNotFound, "workspace not found")
		return
	}
	if err := c.Request.ParseMultipartForm(maxSkillImportBytes); err != nil {
		writeErr(c, http.StatusUnprocessableEntity, "No skill file selected")
		return
	}
	form := c.Request.MultipartForm
	if form == nil {
		writeErr(c, http.StatusUnprocessableEntity, "No skill file selected")
		return
	}

	var imported *importedSkill
	var err error
	if files := form.File["files"]; len(files) > 0 {
		entries := map[string][]byte{}
		for _, fh := range files {
			b, rerr := readMultipartLimited(fh)
			if rerr != nil {
				writeErr(c, http.StatusUnprocessableEntity, rerr.Error())
				return
			}
			key := strings.ReplaceAll(fh.Filename, "\\", "/")
			if key == "" {
				key = fh.Filename
			}
			entries[key] = b
		}
		imported, err = normaliseSkillFolder(entries)
	} else {
		fhs := form.File["file"]
		if len(fhs) == 0 {
			writeErr(c, http.StatusUnprocessableEntity, "No skill file selected")
			return
		}
		b, rerr := readMultipartLimited(fhs[0])
		if rerr != nil {
			writeErr(c, http.StatusUnprocessableEntity, rerr.Error())
			return
		}
		imported, err = normaliseSkillArchive(b, fhs[0].Filename)
	}
	if err != nil {
		writeErr(c, http.StatusUnprocessableEntity, err.Error())
		return
	}

	ctx := c.Request.Context()
	disk := s.workspaceDiskRoot(owner, id)
	_ = s.deleteWorkspaceFilePrefix(ctx, owner, scopeTypeWorkspace, id, "skills/"+imported.Name, disk)
	for rel, content := range imported.Files {
		relClean, cerr := cleanRelPath(rel)
		if cerr != nil || relClean == "" {
			continue
		}
		if err := s.putWorkspaceFile(ctx, owner, scopeTypeWorkspace, id,
			"skills/"+imported.Name+"/"+relClean, fileContentString(content), disk); err != nil {
			writeErr(c, http.StatusInternalServerError, err.Error())
			return
		}
	}
	s.ensureWorkspaceSkillRef(ctx, owner, id, imported.Name)
	s.rematerializeLinkedAgents(ctx, owner, id)

	display, desc := parseSkillFrontmatter(imported.Markdown)
	if display == "" {
		display = imported.Name
	}
	c.JSON(http.StatusCreated, gin.H{
		"dirName":     imported.Name,
		"name":        display,
		"description": nullStr(desc),
		"origin":      "custom",
	})
}
