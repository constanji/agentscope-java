import { describe, expect, it } from 'vitest';

import { resolveModelName } from './resolveModelName';

describe('resolveModelName', () => {
	it('prefers session override binding over agent', () => {
		expect(
			resolveModelName({
				agentOverrides: {
					modelBinding: { model: 'session-model' },
				},
				agentModelBinding: { model: 'agent-model' },
				agentModel: 'legacy',
			}),
		).toBe('session-model');
	});

	it('falls back to agent modelBinding then model', () => {
		expect(
			resolveModelName({
				agentOverridesJson: null,
				agentModelBinding: { model: 'qwen-max' },
				agentModel: 'legacy',
			}),
		).toBe('qwen-max');
		expect(
			resolveModelName({
				agentModelBinding: null,
				agentModel: 'legacy-model',
			}),
		).toBe('legacy-model');
	});

	it('parses agentOverridesJson', () => {
		expect(
			resolveModelName({
				agentOverridesJson: JSON.stringify({
					modelBinding: { model: 'from-json' },
				}),
				agentModel: 'agent',
			}),
		).toBe('from-json');
	});

	it('returns null when nothing is set', () => {
		expect(resolveModelName({})).toBeNull();
	});
});
