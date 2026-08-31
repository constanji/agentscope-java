export {
	ApiError,
	TIMEOUT_STATUS,
	createPrefixedStorage,
	getBaseUrl,
	setServerUrl,
	clearConnection,
} from './client';
export type { RequestOptions, StorageAdapter } from './client';

/** Java Service adapters — Bearer JWT, official DTO paths. Sole public API. */
export * from './java';
