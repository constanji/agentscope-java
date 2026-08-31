import { javaRequest } from './auth';
import type { MarketplaceInstallRequest } from './marketplaces';
import type { WorkspaceSkillDetail, WorkspaceSkillInfo } from './workspaces';

export const javaAgentSkillApi = {
	list: (agentId: string) =>
		javaRequest<WorkspaceSkillInfo[]>(
			`/api/agents/${encodeURIComponent(agentId)}/skills/workspace`,
		),
	get: (agentId: string, name: string) =>
		javaRequest<WorkspaceSkillDetail>(
			`/api/agents/${encodeURIComponent(agentId)}/skills/workspace/${encodeURIComponent(name)}`,
		),
	/** Creates or overwrites a custom skill on the agent workspace disk. */
	put: (
		agentId: string,
		name: string,
		body: { markdown: string; resources?: Record<string, string> },
	) =>
		javaRequest<WorkspaceSkillInfo>(
			`/api/agents/${encodeURIComponent(agentId)}/skills/workspace/${encodeURIComponent(name)}`,
			{ method: 'PUT', body },
		),
	delete: (agentId: string, name: string) =>
		javaRequest<void>(
			`/api/agents/${encodeURIComponent(agentId)}/skills/workspace/${encodeURIComponent(name)}`,
			{ method: 'DELETE' },
		),
	/** Copies a marketplace skill onto the agent workspace disk. */
	installFromMarketplace: (agentId: string, body: MarketplaceInstallRequest) =>
		javaRequest<WorkspaceSkillInfo>(
			`/api/agents/${encodeURIComponent(agentId)}/skills/workspace/marketplace-install`,
			{ method: 'POST', body },
		),
};
