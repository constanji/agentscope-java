import type { JavaAgent, ShareTier } from '@web/api';

/**
 * UI view model derived only from Java Agent DTO.
 * Must not invent Python-only agent fields.
 */
export type JavaAgentItem = {
	agent: JavaAgent;
	displayName: string;
	description: string;
	/** Whether the current user can edit this agent (owner or EDIT share). */
	editable: boolean;
	/** Share tier for the current user. */
	tier: ShareTier | null;
};

export function resolveAgentTier(agent: JavaAgent): ShareTier {
	if (agent.tierForCurrentUser) return agent.tierForCurrentUser;
	return 'OWNER';
}

export function toJavaAgentItem(agent: JavaAgent): JavaAgentItem {
	const tier = resolveAgentTier(agent);
	return {
		agent,
		displayName: agent.name,
		description: agent.description?.trim() || agent.system?.trim() || '',
		editable: tier === 'OWNER' || tier === 'EDIT',
		tier,
	};
}
