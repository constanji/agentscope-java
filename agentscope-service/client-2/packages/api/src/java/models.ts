import { javaRequest } from './auth';

export interface ModelCatalogEntry {
	id: string;
	name?: string;
	description?: string;
	contextWindow?: number;
	tags?: string[];
}

export interface ModelCatalogResponse {
	provider: string;
	credentialId: string;
	/** `upstream` when listed live from the endpoint, `static` when built-in. */
	source: 'upstream' | 'static' | 'remote' | string;
	models: ModelCatalogEntry[];
	/** Set when the remote listing failed and a static fallback was returned. */
	warning?: string | null;
}

export const javaModelApi = {
	list: (credentialId: string) =>
		javaRequest<ModelCatalogResponse>('/api/models', {
			params: { credentialId },
		}),
};
