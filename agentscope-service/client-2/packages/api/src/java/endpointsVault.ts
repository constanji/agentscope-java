import type {
	CredentialCreateRequest,
	CredentialSummary,
} from './credentials';
import { javaVaultApi, type Vault, type VaultCredential } from './vaults';

/**
 * Phase A fallback for the 端点 page: `/api/credentials` does not exist yet, so
 * endpoints are stored as credentials inside a single conventional vault and
 * projected onto the {@link CredentialSummary} shape the page already renders.
 *
 * Vault credentials never expose the secret, so `hasSecret` is always true and
 * `maskedSecret` always null; `baseUrl` is recovered from `target` when it
 * holds a URL.
 */
export const DEFAULT_ENDPOINT_VAULT_NAME = 'workbench-endpoints';

function toBaseUrl(target: string | undefined): string | null {
	return target && /^https?:\/\//i.test(target) ? target : null;
}

function toSummary(credential: VaultCredential): CredentialSummary {
	return {
		id: credential.id,
		type: credential.type,
		label: credential.label,
		baseUrl: toBaseUrl(credential.target),
		hasSecret: true,
		maskedSecret: null,
		createdAt: credential.createdAt,
	};
}

export const endpointsVaultApi = {
	/** Returns the conventional endpoints vault, creating it on first use. */
	ensureDefaultVault: async (): Promise<Vault> => {
		const vaults = await javaVaultApi.list();
		const existing = vaults.find(
			(v) => v.displayName === DEFAULT_ENDPOINT_VAULT_NAME,
		);
		if (existing) return existing;
		return javaVaultApi.create({ displayName: DEFAULT_ENDPOINT_VAULT_NAME });
	},

	list: async (): Promise<CredentialSummary[]> => {
		const vault = await endpointsVaultApi.ensureDefaultVault();
		const credentials = await javaVaultApi.listCredentials(vault.id);
		return credentials.map(toSummary);
	},

	add: async (body: CredentialCreateRequest): Promise<CredentialSummary> => {
		const vault = await endpointsVaultApi.ensureDefaultVault();
		const created = await javaVaultApi.addCredential(vault.id, {
			type: body.type,
			label: body.label,
			target: body.baseUrl?.trim() || body.type,
			secret: body.secret,
		});
		return toSummary(created);
	},

	remove: async (credentialId: string): Promise<void> => {
		const vault = await endpointsVaultApi.ensureDefaultVault();
		await javaVaultApi.deleteCredential(vault.id, credentialId);
	},
};
