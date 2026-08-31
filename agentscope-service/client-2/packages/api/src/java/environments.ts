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
}

/** List/get only — Phase A must not auto-create a default environment. */
export const javaEnvironmentApi = {
	list: () => javaRequest<JavaEnvironment[]>('/api/environments'),
	get: (id: string) =>
		javaRequest<JavaEnvironment>(`/api/environments/${encodeURIComponent(id)}`),
};
