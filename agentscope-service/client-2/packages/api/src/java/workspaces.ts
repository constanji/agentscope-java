import { javaRequest } from './auth';
import type { AgentToolset, McpServerSpec, SkillRef } from './agents';
import type { MarketplaceInstallRequest } from './marketplaces';

export interface WorkspaceSkillInfo {
	dirName: string;
	name: string;
	description?: string | null;
	sizeBytes: number;
	resourceCount: number;
	hasReferences: boolean;
	hasScripts: boolean;
	origin: 'custom' | 'marketplace';
	/** Frozen SkillHub fields — optional until CP populates them. */
	version?: string;
	publisher?: string;
	visibility?: 'private' | 'organization' | 'public';
	libraryScope?: 'user' | 'organization';
	marketplaceId?: string;
	installedFrom?: {
		marketplaceId?: string;
		marketplaceName?: string;
		skillName?: string;
		version?: string;
		publisher?: string;
		visibility?: 'private' | 'organization' | 'public';
		installedAt?: string;
		installedBy?: string;
	};
	marketplace?: {
		repoType: string;
		repoLocation: string;
		originalName: string;
		installedAt: string;
		version?: string;
		marketplaceId?: string;
	};
}

export interface WorkspaceSkillDetail {
	name: string;
	description?: string | null;
	markdown: string;
	resources: Record<string, string>;
}

export interface WorkspaceSummary {
	id: string;
	name: string;
	description?: string;
	tools?: AgentToolset[];
	mcpServers?: McpServerSpec[];
	skills?: SkillRef[];
	version: number;
	ownerId?: string;
	createdAt: number;
	updatedAt: number;
	agentsMdExists?: boolean;
	skillCount?: number;
	subagentCount?: number;
}

export const javaWorkspaceApi = {
	list: () => javaRequest<WorkspaceSummary[]>('/api/workspaces'),
	get: (id: string) =>
		javaRequest<WorkspaceSummary>(`/api/workspaces/${encodeURIComponent(id)}`),
	create: (body: { name: string; description?: string }) =>
		javaRequest<WorkspaceSummary>('/api/workspaces', { method: 'POST', body }),
	delete: (id: string) =>
		javaRequest<void>(`/api/workspaces/${encodeURIComponent(id)}`, {
			method: 'DELETE',
		}),
	listSkills: (id: string) =>
		javaRequest<WorkspaceSkillInfo[]>(
			`/api/workspaces/${encodeURIComponent(id)}/skills`,
		),
	getSkill: (id: string, name: string) =>
		javaRequest<WorkspaceSkillDetail>(
			`/api/workspaces/${encodeURIComponent(id)}/skills/${encodeURIComponent(name)}`,
		),
	/** Creates or overwrites a custom skill in the workspace library. */
	putSkill: (
		id: string,
		name: string,
		body: { markdown: string; resources?: Record<string, string> },
	) =>
		javaRequest<WorkspaceSkillInfo>(
			`/api/workspaces/${encodeURIComponent(id)}/skills/${encodeURIComponent(name)}`,
			{ method: 'PUT', body },
		),
	deleteSkill: (id: string, name: string) =>
		javaRequest<void>(
			`/api/workspaces/${encodeURIComponent(id)}/skills/${encodeURIComponent(name)}`,
			{ method: 'DELETE' },
		),
	marketplaceInstall: (id: string, body: MarketplaceInstallRequest) =>
		javaRequest<{ installed?: unknown; origin?: string; status?: string }>(
			`/api/workspaces/${encodeURIComponent(id)}/skills/marketplace-install`,
			{ method: 'POST', body },
		),

	/** Replace workspace `mcpServers` (used for the personal MCP library). */
	updateMcpServers: (id: string, mcpServers: McpServerSpec[]) =>
		javaRequest<WorkspaceSummary>(`/api/workspaces/${encodeURIComponent(id)}`, {
			method: 'PATCH',
			body: { mcpServers },
		}),
};
