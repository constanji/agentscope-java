import { javaRequest } from './auth';

/** Endpoint kinds the workbench can configure. Anything else is Console-only. */
export type CredentialType = 'dashscope' | 'openai_compatible';

export const CREDENTIAL_TYPES: CredentialType[] = [
	'dashscope',
	'openai_compatible',
];

export interface CredentialSchemaField {
	name: string;
	label?: string;
	required?: boolean;
	secret?: boolean;
	placeholder?: string;
}

export interface CredentialSchema {
	type: CredentialType | string;
	label: string;
	description?: string;
	/** Whether `baseUrl` is meaningful for this type. */
	requiresBaseUrl?: boolean;
	fields?: CredentialSchemaField[];
}

/** Never carries the secret — only whether one is stored and a masked hint. */
export interface CredentialSummary {
	id: string;
	type: CredentialType | string;
	label: string;
	baseUrl?: string | null;
	hasSecret: boolean;
	maskedSecret?: string | null;
	/** Manually saved model ids; not fetched until the user asks. */
	models?: string[];
	createdAt?: number;
	updatedAt?: number;
}

export interface CredentialCreateRequest {
	type: CredentialType | string;
	label: string;
	secret: string;
	baseUrl?: string;
}

export interface CredentialPatchRequest {
	label?: string;
	/** Omit to keep the stored secret unchanged. */
	secret?: string;
	baseUrl?: string | null;
	/** Replace the saved model-id list. Omit to leave it unchanged. */
	models?: string[];
}

export interface CredentialValidateResult {
	ok: boolean;
	message?: string;
	latencyMs?: number;
	checks?: Record<string, unknown>;
	checkedAt?: number;
}

export const javaCredentialApi = {
	listSchemas: () => javaRequest<CredentialSchema[]>('/api/credential-schemas'),

	list: () => javaRequest<CredentialSummary[]>('/api/credentials'),

	create: (body: CredentialCreateRequest) =>
		javaRequest<CredentialSummary>('/api/credentials', {
			method: 'POST',
			body,
		}),

	patch: (id: string, body: CredentialPatchRequest) =>
		javaRequest<CredentialSummary>(
			`/api/credentials/${encodeURIComponent(id)}`,
			{ method: 'PATCH', body },
		),

	delete: (id: string) =>
		javaRequest<void>(`/api/credentials/${encodeURIComponent(id)}`, {
			method: 'DELETE',
		}),

	validate: (id: string) =>
		javaRequest<CredentialValidateResult>(
			`/api/credentials/${encodeURIComponent(id)}/validate`,
			{ method: 'POST' },
		),
};
