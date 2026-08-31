import { describe, expect, it } from 'vitest';

import { buildSkillImportFormData } from '@web/api';

describe('skill import form', () => {
	it('sends a single package as `file`', () => {
		const file = new File(['# skill'], 'SKILL.md', { type: 'text/markdown' });
		const form = buildSkillImportFormData([file]);
		expect(form.get('file')).toBeInstanceOf(File);
		expect(form.getAll('files')).toHaveLength(0);
	});

	it('sends a folder as `files` plus manifest paths', () => {
		const skill = new File(['---\nname: demo\n---\n'], 'SKILL.md');
		Object.defineProperty(skill, 'webkitRelativePath', { value: 'demo/SKILL.md' });
		const guide = new File(['# g'], 'guide.md');
		Object.defineProperty(guide, 'webkitRelativePath', { value: 'demo/references/guide.md' });
		const form = buildSkillImportFormData([skill, guide]);
		expect(form.get('file')).toBeNull();
		expect(form.getAll('files')).toHaveLength(2);
		const manifest = JSON.parse(String(form.get('manifest'))) as {
			entries: Array<{ path: string }>;
		};
		expect(manifest.entries.map((e) => e.path)).toEqual([
			'demo/SKILL.md',
			'demo/references/guide.md',
		]);
	});
});
