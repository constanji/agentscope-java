import { javaRequest } from './auth';
import type { AgentModelBinding } from './modelBinding';

export type ShareTier = 'CLONE' | 'RUN' | 'EDIT' | 'OWNER';
export type GranteeType = 'USER' | 'WORKSPACE';

export interface AgentShareGrant {
	granteeType: GranteeType;
	granteeId: string;
	tier: ShareTier;
	createdAt: number;
	createdBy?: string;
}

export interface AgentVersionEntry {
	version: number;
	snapshot?: Record<string, unknown>;
	createdAt: number;
}

export interface CloneAgentRequest {
	newAgentId?: string;
	name?: string;
}

export interface AddShareRequest {
	granteeType: GranteeType;
	granteeId: string | null;
	tier: ShareTier;
}

export type AgentListVisibility = 'owned' | 'shared' | 'all';

export interface PermissionPolicy {
	type: 'always_allow' | 'always_ask' | 'deny' | string;
}

export interface ToolDefaultConfig {
	enabled?: boolean;
	permissionPolicy?: PermissionPolicy;
}

export interface ToolConfigEntry {
	name: string;
	enabled?: boolean;
	permissionPolicy?: PermissionPolicy;
}

export interface AgentToolset {
	type: 'agent_toolset' | 'mcp_toolset' | string;
	defaultConfig?: ToolDefaultConfig;
	configs?: ToolConfigEntry[];
	mcpServerName?: string;
}

export interface McpServerSpec {
	name: string;
	type?: string;
	url?: string;
	transport?: string;
	command?: string;
	args?: string[];
	env?: Record<string, string>;
	headers?: Record<string, string>;
	queryParams?: Record<string, string>;
	enableTools?: string[];
	timeout?: string;
}

export interface SkillRef {
	type?: string;
	name?: string;
	id?: string;
	version?: string;
	/**
	 * Source workspace for `type: "workspace"` skills.
	 * Personal library binds must set this so runtime/UI can resolve the origin.
	 */
	workspaceId?: string;
}

/** Official Agent DTO — use `id` / `system` / `tools[]` / epoch ms. */
export interface JavaAgent {
	id: string;
	name: string;
	description?: string;
	/** Marketplace category label (e.g. 通用 / 合同审核). */
	category?: string;
	system?: string;
	model?: string;
	maxIters?: number;
	tools?: AgentToolset[];
	mcpServers?: McpServerSpec[];
	skills?: SkillRef[];
	modelBinding?: AgentModelBinding;
	scope?: 'global' | 'user';
	ownerId?: string;
	createdAt?: number;
	updatedAt?: number;
	defaultEnvironmentId?: string | null;
	defaultVaultIds?: string[];
	defaultMemoryStoreIds?: string[];
	tierForCurrentUser?: ShareTier;
	version?: number;
	archivedAt?: number | null;
}

/**
 * Partial update body for `PUT /api/agents/{id}`. `version` is the optimistic
 * lock and must match the agent's current version, so callers should re-read
 * the agent immediately before writing.
 */
export interface AgentUpdateRequest {
	version: number;
	name?: string;
	description?: string;
	category?: string;
	system?: string;
	model?: string;
	maxIters?: number;
	tools?: AgentToolset[];
	mcpServers?: McpServerSpec[];
	skills?: SkillRef[];
	modelBinding?: AgentModelBinding | null;
	defaultEnvironmentId?: string | null;
	defaultVaultIds?: string[];
	defaultMemoryStoreIds?: string[];
}

/** Create body for `POST /api/agents`. Only `name` is required. */
export interface AgentCreateRequest {
	name: string;
	description?: string;
	category?: string;
	system?: string;
	model?: string;
	modelBinding?: AgentModelBinding | null;
	maxIters?: number;
	tools?: AgentToolset[];
	skills?: SkillRef[];
	mcpServers?: McpServerSpec[];
	defaultEnvironmentId?: string | null;
	defaultVaultIds?: string[];
}

export const javaAgentApi = {
	list: (visibility: AgentListVisibility = 'owned') =>
		javaRequest<JavaAgent[]>('/api/agents', {
			params: visibility === 'owned' ? {} : { visibility },
		}),
	get: (id: string) =>
		javaRequest<JavaAgent>(`/api/agents/${encodeURIComponent(id)}`),
	create: (body: AgentCreateRequest) =>
		javaRequest<JavaAgent>('/api/agents', { method: 'POST', body }),
	update: (id: string, body: AgentUpdateRequest) =>
		javaRequest<JavaAgent>(`/api/agents/${encodeURIComponent(id)}`, {
			method: 'PUT',
			body,
		}),
	/** Soft delete — sets `archivedAt` and hides the agent from the list. */
	archive: (id: string) =>
		javaRequest<JavaAgent>(`/api/agents/${encodeURIComponent(id)}/archive`, {
			method: 'POST',
		}),
	delete: (id: string) =>
		javaRequest<void>(`/api/agents/${encodeURIComponent(id)}`, {
			method: 'DELETE',
		}),
	clone: (id: string, body: CloneAgentRequest = {}) =>
		javaRequest<JavaAgent>(`/api/agents/${encodeURIComponent(id)}/clone`, {
			method: 'POST',
			body,
		}),
	listVersions: (id: string) =>
		javaRequest<AgentVersionEntry[]>(
			`/api/agents/${encodeURIComponent(id)}/versions`,
		),
	getVersion: (id: string, version: number) =>
		javaRequest<AgentVersionEntry>(
			`/api/agents/${encodeURIComponent(id)}/versions/${version}`,
		),
	listShares: (id: string) =>
		javaRequest<AgentShareGrant[]>(
			`/api/agents/${encodeURIComponent(id)}/shares`,
		),
	addShare: (id: string, body: AddShareRequest) =>
		javaRequest<AgentShareGrant[]>(
			`/api/agents/${encodeURIComponent(id)}/shares`,
			{ method: 'POST', body },
		),
	revokeShare: (id: string, granteeType: GranteeType, granteeId: string) =>
		javaRequest<void>(
			`/api/agents/${encodeURIComponent(id)}/shares/${encodeURIComponent(
				granteeType,
			)}/${encodeURIComponent(granteeId)}`,
			{ method: 'DELETE' },
		),
};
