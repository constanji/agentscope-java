import { javaRequest } from './auth';

export interface JavaEnvironment {
	id: string;
	name: string;
	type: string;
	config?: Record<string, unknown>;
	ownerId?: string;
	archivedAt?: number | null;
	createdAt: number;
	updatedAt: number;
	/** Plaintext API key — only present on create / rotate-key responses. */
	apiKey?: string;
}

export interface CreateEnvironmentRequest {
	name: string;
	type: string;
	config?: Record<string, unknown>;
}

export interface UpdateEnvironmentRequest {
	name?: string;
	config?: Record<string, unknown>;
}

export const javaEnvironmentApi = {
	list: () => javaRequest<JavaEnvironment[]>('/api/environments'),
	get: (id: string) =>
		javaRequest<JavaEnvironment>(`/api/environments/${encodeURIComponent(id)}`),
	create: (body: CreateEnvironmentRequest) =>
		javaRequest<JavaEnvironment>('/api/environments', {
			method: 'POST',
			body,
		}),
	update: (id: string, body: UpdateEnvironmentRequest) =>
		javaRequest<JavaEnvironment>(
			`/api/environments/${encodeURIComponent(id)}`,
			{ method: 'PATCH', body },
		),
	archive: (id: string) =>
		javaRequest<JavaEnvironment>(
			`/api/environments/${encodeURIComponent(id)}/archive`,
			{ method: 'POST' },
		),
	delete: (id: string) =>
		javaRequest<void>(`/api/environments/${encodeURIComponent(id)}`, {
			method: 'DELETE',
		}),
	rotateKey: (id: string) =>
		javaRequest<JavaEnvironment>(
			`/api/environments/${encodeURIComponent(id)}/rotate-key`,
			{ method: 'POST' },
		),
	/** First active env for the current user, creating a local one if needed. */
	getOrCreateDefault: () => javaRequest<JavaEnvironment>('/api/environments/default'),
};
