import { describe, expect, it } from 'vitest';

import type { JavaAgent } from '@web/api';
import { resolveAgentTier, toJavaAgentItem } from '@/domain/java/agentViewModel';

function agent(partial: Partial<JavaAgent> & Pick<JavaAgent, 'id' | 'name'>): JavaAgent {
	return {
		version: 1,
		createdAt: 0,
		updatedAt: 0,
		...partial,
	};
}

describe('agentViewModel discover / share tier', () => {
	it('marks shared RUN agents as non-editable', () => {
		const item = toJavaAgentItem(
			agent({
				id: 'a1',
				name: 'Shared',
				tierForCurrentUser: 'RUN',
			}),
		);
		expect(item.editable).toBe(false);
		expect(item.tier).toBe('RUN');
	});

	it('marks EDIT share as editable', () => {
		const item = toJavaAgentItem(
			agent({
				id: 'a2',
				name: 'Editable share',
				tierForCurrentUser: 'EDIT',
			}),
		);
		expect(item.editable).toBe(true);
		expect(resolveAgentTier(item.agent)).toBe('EDIT');
	});

	it('defaults owner when tier omitted', () => {
		expect(resolveAgentTier(agent({ id: 'a3', name: 'Mine' }))).toBe('OWNER');
	});

	it('keeps OWNER when backend sends OWNER', () => {
		expect(
			resolveAgentTier(
				agent({ id: 'a4', name: 'Mine', tierForCurrentUser: 'OWNER' }),
			),
		).toBe('OWNER');
	});
});
