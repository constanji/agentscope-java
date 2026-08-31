import { describe, expect, it } from 'vitest';

import { parseMarketplaceSkillPage } from '@web/api';
import { markdownBody, parseSkillFrontmatter } from './skillMarkdown';

const sample = `---
name: contract-review
description: Review contracts
version: 1.4.0
always-apply: true
allowed-tools: [Read, Grep]
---

# Contract review

Body text.
`;

describe('skillMarkdown', () => {
	it('strips YAML frontmatter from the preview body', () => {
		expect(markdownBody(sample).trim()).toBe('# Contract review\n\nBody text.');
	});

	it('parses LibreChat-style flags', () => {
		const parsed = parseSkillFrontmatter(sample);
		expect(parsed.name).toBe('contract-review');
		expect(parsed.alwaysApply).toBe(true);
		expect(parsed.allowedTools).toEqual(['Read', 'Grep']);
	});
});

describe('parseMarketplaceSkillPage', () => {
	it('accepts a paginated envelope', () => {
		expect(
			parseMarketplaceSkillPage({ items: [{ name: 'a' }], nextCursor: 'n1' }),
		).toEqual({ items: [{ name: 'a' }], nextCursor: 'n1' });
	});

	it('accepts a legacy array payload', () => {
		expect(parseMarketplaceSkillPage([{ name: 'a' }])).toEqual({
			items: [{ name: 'a' }],
			nextCursor: null,
		});
	});
});
