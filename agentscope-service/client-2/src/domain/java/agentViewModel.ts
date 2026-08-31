import type { JavaAgent } from '@web/api';

/**
 * UI view model derived only from Java Agent DTO.
 * Must not invent Python-only agent fields.
 */
export type JavaAgentItem = {
	agent: JavaAgent;
	displayName: string;
	description: string;
	/** Whether the current user can start tasks with this agent. */
	editable: boolean;
};

export function toJavaAgentItem(agent: JavaAgent): JavaAgentItem {
	return {
		agent,
		displayName: agent.name,
		description: agent.description?.trim() || agent.system?.trim() || '',
		editable: true,
	};
}
