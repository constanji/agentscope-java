import { javaRequest } from './auth';

export interface Vault {
	id: string;
	ownerId?: string;
	displayName: string;
	metadata?: Record<string, unknown>;
	createdAt: number;
	updatedAt: number;
}

export interface VaultCredential {
	id: string;
	type: string;
	label: string;
	target: string;
	createdAt: number;
}

export const javaVaultApi = {
	list: () => javaRequest<Vault[]>('/api/vaults'),
	get: (id: string) =>
		javaRequest<Vault>(`/api/vaults/${encodeURIComponent(id)}`),
	create: (body: { displayName: string; metadata?: Record<string, unknown> }) =>
		javaRequest<Vault>('/api/vaults', { method: 'POST', body }),
	delete: (id: string) =>
		javaRequest<void>(`/api/vaults/${encodeURIComponent(id)}`, {
			method: 'DELETE',
		}),
	listCredentials: (vaultId: string) =>
		javaRequest<VaultCredential[]>(
			`/api/vaults/${encodeURIComponent(vaultId)}/credentials`,
		),
	addCredential: (
		vaultId: string,
		body: { type: string; label: string; target: string; secret: string },
	) =>
		javaRequest<VaultCredential>(
			`/api/vaults/${encodeURIComponent(vaultId)}/credentials`,
			{ method: 'POST', body },
		),
	deleteCredential: (vaultId: string, credentialId: string) =>
		javaRequest<void>(
			`/api/vaults/${encodeURIComponent(vaultId)}/credentials/${encodeURIComponent(credentialId)}`,
			{ method: 'DELETE' },
		),
};
