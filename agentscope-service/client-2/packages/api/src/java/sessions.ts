import { javaRequest } from './auth';
import type { AgentModelBinding } from './modelBinding';

export interface ManagedSession {
	id: string;
	ownerId?: string;
	agentId: string;
	agentOwnerId?: string;
	agentVersion?: number | null;
	agentRefType?: string;
	agentOverridesJson?: string | null;
	/** Scrubbed model id resolved server-side for chat chrome (safe for RUN). */
	effectiveModel?: string | null;
	environmentId: string;
	memoryStoreIds?: string[];
	vaultIds?: string[];
	status: string;
	stopReason?: Record<string, unknown> | null;
	createdAt: number;
	updatedAt: number;
	archivedAt?: number | null;
	externalKey?: string | null;
}

/**
 * Create body uses `agent` (string id or pin object), NOT `agentId`.
 * Response DTO exposes `agentId` as a read-only field.
 */
export interface CreateManagedSessionRequest {
	agent: string | { type?: string; id: string; version?: number };
	/** Optional: control plane provisions a per-user local Environment when omitted. */
	environmentId?: string;
	memoryStoreIds?: string[];
	vaultIds?: string[];
}

export type ManagedSessionListStatus = 'active' | 'archived' | 'all';

/** Per-session overrides layered on top of the pinned agent definition. */
export interface SessionAgentOverrides {
	system?: string;
	model?: string;
	maxIters?: number;
	modelBinding?: AgentModelBinding | null;
}

export interface PatchManagedSessionRequest {
	/** Null clears the overrides and falls back to the agent definition. */
	agentOverrides?: SessionAgentOverrides | null;
	memoryStoreIds?: string[];
	vaultIds?: string[];
}

export const javaSessionApi = {
	create: (body: CreateManagedSessionRequest) =>
		javaRequest<ManagedSession>('/api/sessions', {
			method: 'POST',
			body,
		}),

	list: (agentId?: string, status: ManagedSessionListStatus = 'active') =>
		javaRequest<ManagedSession[]>('/api/sessions', {
			params: {
				...(agentId ? { agentId } : {}),
				status,
			},
		}),

	get: (id: string) =>
		javaRequest<ManagedSession>(`/api/sessions/${encodeURIComponent(id)}`),

	patch: (id: string, body: PatchManagedSessionRequest) =>
		javaRequest<ManagedSession>(`/api/sessions/${encodeURIComponent(id)}`, {
			method: 'PATCH',
			body,
		}),

	archive: (id: string) =>
		javaRequest<ManagedSession>(
			`/api/sessions/${encodeURIComponent(id)}/archive`,
			{ method: 'POST' },
		),

	restore: (id: string) =>
		javaRequest<ManagedSession>(
			`/api/sessions/${encodeURIComponent(id)}/restore`,
			{ method: 'POST' },
		),

	delete: (id: string) =>
		javaRequest<void>(`/api/sessions/${encodeURIComponent(id)}`, {
			method: 'DELETE',
		}),
};
