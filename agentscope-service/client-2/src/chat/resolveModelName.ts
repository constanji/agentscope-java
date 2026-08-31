import type { AgentModelBinding, SessionAgentOverrides } from '@web/api';

/**
 * Prefer session overrides, then agent modelBinding / model field.
 */
export function resolveModelName(input: {
	agentOverridesJson?: string | null;
	agentOverrides?: SessionAgentOverrides | null;
	agentModelBinding?: AgentModelBinding | null;
	agentModel?: string | null;
}): string | null {
	let overrides = input.agentOverrides ?? null;
	if (!overrides && input.agentOverridesJson) {
		try {
			overrides = JSON.parse(input.agentOverridesJson) as SessionAgentOverrides;
		} catch {
			overrides = null;
		}
	}
	const fromSession =
		overrides?.modelBinding?.model?.trim() ||
		overrides?.model?.trim() ||
		'';
	if (fromSession) return fromSession;

	const fromAgent =
		input.agentModelBinding?.model?.trim() || input.agentModel?.trim() || '';
	return fromAgent || null;
}
