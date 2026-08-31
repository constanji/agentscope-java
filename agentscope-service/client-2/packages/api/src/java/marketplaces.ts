import { javaRequest } from './auth';

/** Forward-compatible SkillHub marketplace ownership / visibility. */
export type MarketplaceOwnerType = 'user' | 'organization' | 'system';
export type MarketplaceVisibility = 'private' | 'organization' | 'public';
export type MarketplaceScope = 'public' | 'organization' | 'mine';
export type SkillPublishStatus =
	| 'draft'
	| 'pending_review'
	| 'published'
	| 'rejected'
	| 'archived';

export interface Marketplace {
	id: string;
	name: string;
	type: 'git' | 'nacos' | 'clawhub' | string;
	config?: Record<string, unknown> | null;
	enabled: boolean;
	ownerId?: string;
	/** Frozen SkillHub fields — optional until CP populates them. */
	ownerType?: MarketplaceOwnerType;
	organizationId?: string;
	visibility?: MarketplaceVisibility;
	scope?: MarketplaceScope;
	createdAt?: number;
	updatedAt?: number;
}

export interface MarketplaceSkill {
	name: string;
	dirName?: string;
	description?: string | null;
	/** Repo kind the skill came from (`git` / `nacos`). */
	type?: string;
	version?: string;
	tags?: string[];
	author?: string;
	/** Preferred publisher display name when distinct from author. */
	publisher?: string;
	visibility?: MarketplaceVisibility;
	publishStatus?: SkillPublishStatus;
	installs?: number | null;
	downloads?: number | null;
	updatedAt?: number | null;
}

export interface MarketplaceSkillPage {
	items: MarketplaceSkill[];
	nextCursor?: string | null;
}

export function parseMarketplaceSkillPage(data: unknown): MarketplaceSkillPage {
	if (Array.isArray(data)) {
		return { items: data as MarketplaceSkill[], nextCursor: null };
	}
	if (data && typeof data === 'object' && Array.isArray((data as { items?: unknown }).items)) {
		const page = data as { items: MarketplaceSkill[]; nextCursor?: string | null };
		return {
			items: page.items,
			nextCursor: page.nextCursor ?? null,
		};
	}
	return { items: [], nextCursor: null };
}

export interface MarketplaceCreateRequest {
	name: string;
	type: 'git' | 'nacos' | string;
	config?: Record<string, unknown>;
	visibility?: MarketplaceVisibility;
	scope?: MarketplaceScope;
	organizationId?: string;
}

export interface MarketplaceInstallRequest {
	marketplaceId: string;
	skillName: string;
	version?: string;
	targetName?: string;
	overwrite?: boolean;
	/** Install destination scope; defaults to user personal library. */
	targetScope?: 'user' | 'organization';
}

/**
 * Install response is shaped differently per scope: the agent endpoint returns
 * the installed `WorkspaceSkillInfo`, the workspace endpoint an ack envelope.
 */
export interface MarketplaceInstallResult {
	installed?: unknown;
	origin?: string;
	status?: string;
	installedFrom?: {
		marketplaceId?: string;
		skillName?: string;
		version?: string;
	};
}

export const javaMarketplaceApi = {
	list: (query?: { scope?: MarketplaceScope | 'all' }) => {
		const params = new URLSearchParams();
		if (query?.scope && query.scope !== 'all') params.set('scope', query.scope);
		const qs = params.toString();
		return javaRequest<Marketplace[]>(`/api/marketplaces${qs ? `?${qs}` : ''}`);
	},

	get: (id: string) =>
		javaRequest<Marketplace>(`/api/marketplaces/${encodeURIComponent(id)}`),

	create: (body: MarketplaceCreateRequest) =>
		javaRequest<Marketplace>('/api/marketplaces', { method: 'POST', body }),

	delete: (id: string) =>
		javaRequest<void>(`/api/marketplaces/${encodeURIComponent(id)}`, {
			method: 'DELETE',
		}),

	browseSkills: async (
		id: string,
		opts?: { q?: string; cursor?: string; limit?: number },
	) => {
		const data = await javaRequest<unknown>(
			`/api/marketplaces/${encodeURIComponent(id)}/skills`,
			{
				params: {
					q: opts?.q,
					cursor: opts?.cursor,
					limit: opts?.limit != null ? String(opts.limit) : undefined,
				},
			},
		);
		return parseMarketplaceSkillPage(data);
	},

	/** Install into the agent's own workspace (`workspace/skills/`). */
	marketplaceInstallOnAgent: (agentId: string, body: MarketplaceInstallRequest) =>
		javaRequest<MarketplaceInstallResult>(
			`/api/agents/${encodeURIComponent(agentId)}/skills/workspace/marketplace-install`,
			{ method: 'POST', body },
		),

	/** Install into a shared workspace; linked agents are rematerialized server-side. */
	marketplaceInstallOnWorkspace: (
		workspaceId: string,
		body: MarketplaceInstallRequest,
	) =>
		javaRequest<MarketplaceInstallResult>(
			`/api/workspaces/${encodeURIComponent(workspaceId)}/skills/marketplace-install`,
			{ method: 'POST', body },
		),
};
