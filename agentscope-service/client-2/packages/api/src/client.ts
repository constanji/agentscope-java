import type { StorageAdapter } from './storage';
import { createPrefixedStorage, defaultStorage } from './storage';

export type { StorageAdapter } from './storage';
export { createPrefixedStorage } from './storage';

let storage: StorageAdapter = defaultStorage;

/**
 * Configure where server_url is read from.
 * Call once at app boot, e.g. `configureApi({ clientName: 'client-2' })`.
 */
export function configureApi(options: {
	clientName?: string;
	storage?: StorageAdapter;
}): void {
	if (options.storage) {
		storage = options.storage;
		return;
	}
	if (options.clientName) {
		storage = createPrefixedStorage(options.clientName);
	}
}

export const getBaseUrl = () => storage.getItem('server_url') ?? '';

export function setServerUrl(url: string): void {
	storage.setItem('server_url', url);
}

export function clearConnection(): void {
	storage.removeItem('server_url');
	storage.removeItem('username');
}

/**
 * Structured error thrown for non-2xx HTTP responses.
 * UI layers decide how to surface it (toast, inline alert, etc.).
 */
export class ApiError extends Error {
	readonly status: number;
	readonly detail: string;

	constructor(status: number, detail: string) {
		super(detail);
		this.name = 'ApiError';
		this.status = status;
		this.detail = detail;
	}
}

export interface RequestOptions {
	method?: string;
	body?: unknown;
	params?: Record<string, string>;
	/** When true, the caller handles the error UI itself. Kept for API parity. */
	silent?: boolean;
	signal?: AbortSignal;
	/** Overrides the stored server URL (setup probe before persist). */
	baseUrl?: string;
	/** Gives up after this many ms and reports {@link TIMEOUT_STATUS}. */
	timeoutMs?: number;
}

/** Reported when `timeoutMs` elapses. */
export const TIMEOUT_STATUS = 408;
