export interface StorageAdapter {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
}

const memory = new Map<string, string>();

/** In-memory fallback when `localStorage` is unavailable (SSR / tests). */
const memoryStorage: StorageAdapter = {
	getItem: (key) => memory.get(key) ?? null,
	setItem: (key, value) => {
		memory.set(key, value);
	},
	removeItem: (key) => {
		memory.delete(key);
	},
};

function browserStorage(): StorageAdapter {
	try {
		if (typeof localStorage === 'undefined') return memoryStorage;
		return {
			getItem: (key) => localStorage.getItem(key),
			setItem: (key, value) => localStorage.setItem(key, value),
			removeItem: (key) => localStorage.removeItem(key),
		};
	} catch {
		return memoryStorage;
	}
}

/**
 * Prefix every key with `web.<clientName>.` so multiple clients in the
 * same origin do not overwrite each other's connection settings.
 */
export function createPrefixedStorage(clientName: string): StorageAdapter {
	const prefix = `web.${clientName}.`;
	const base = browserStorage();
	return {
		getItem: (key) => base.getItem(prefix + key),
		setItem: (key, value) => base.setItem(prefix + key, value),
		removeItem: (key) => base.removeItem(prefix + key),
	};
}

export const defaultStorage = createPrefixedStorage('default');
