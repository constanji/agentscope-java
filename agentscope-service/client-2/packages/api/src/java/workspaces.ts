import { ApiError } from '../client';
import { getToken, javaRequest, readJavaApiError, resolveJavaUrl } from './auth';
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

export function buildSkillImportFormData(files: File[]): FormData {
	const formData = new FormData();
	if (files.length === 1) {
		formData.append('file', files[0]);
	} else {
		for (const file of files) {
			formData.append('files', file, file.webkitRelativePath || file.name);
		}
		formData.append(
			'manifest',
			JSON.stringify({
				entries: files.map((file) => ({
					path: file.webkitRelativePath || file.name,
					size: file.size,
				})),
			}),
		);
	}
	return formData;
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
	/**
	 * Import a local skill folder / `.md` / `.zip` / `.skill` into the library.
	 * Matches Python `POST /skill/import` (multipart `file` or `files`).
	 */
	importSkill: async (id: string, files: File[]): Promise<WorkspaceSkillInfo> => {
		if (!files.length) {
			throw new ApiError(422, 'No skill file selected');
		}
		const formData = buildSkillImportFormData(files);
		const headers: Record<string, string> = {};
		const token = getToken();
		if (token) headers.Authorization = `Bearer ${token}`;
		const res = await fetch(
			resolveJavaUrl(`/api/workspaces/${encodeURIComponent(id)}/skills/import`),
			{ method: 'POST', headers, body: formData },
		);
		if (!res.ok) {
			throw await readJavaApiError(res, 'Failed to import skill');
		}
		return res.json() as Promise<WorkspaceSkillInfo>;
	},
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
	downloadSkill: async (id: string, name: string) => {
		const headers: Record<string, string> = {};
		const token = getToken();
		if (token) headers.Authorization = `Bearer ${token}`;
		const res = await fetch(
			resolveJavaUrl(
				`/api/workspaces/${encodeURIComponent(id)}/skills/${encodeURIComponent(name)}/download`,
			),
			{ headers },
		);
		if (!res.ok) {
			throw await readJavaApiError(res, 'Failed to download skill');
		}
		const blob = await res.blob();
		const disposition = res.headers.get('Content-Disposition') ?? '';
		const matched = disposition.match(/filename="([^"]+)"/);
		return { blob, filename: matched?.[1] || `${name}.tar` };
	},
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
