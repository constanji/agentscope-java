import {
	configureJavaAuth,
	createPrefixedStorage,
	getToken,
	setServerUrl,
} from '@web/api';
import { resetHistoryTasks } from '@/mocks/historyStore';
import { resetJavaMockData } from '@/mocks/javaHandlers';

export type DataMode = 'api' | 'mock';
export type ThemeMode = 'light' | 'dark' | 'system';

export interface ClientSettings {
	dataMode: DataMode;
	serverUrl: string;
	theme: ThemeMode;
	autoScrollOnSend: boolean;
}

export const CLIENT_NAME = 'client-2';
const storage = createPrefixedStorage(CLIENT_NAME);

export function loadSettings(): ClientSettings {
	return {
		dataMode: storage.getItem('data_mode') === 'api' ? 'api' : 'mock',
		serverUrl: storage.getItem('api_server_url') ?? 'http://127.0.0.1:8080',
		theme: (storage.getItem('theme') as ThemeMode | null) ?? 'light',
		autoScrollOnSend: storage.getItem('auto_scroll_on_send') !== 'false',
	};
}

export function saveSettings(settings: ClientSettings): void {
	storage.setItem('data_mode', settings.dataMode);
	storage.setItem('api_server_url', settings.serverUrl.replace(/\/+$/, ''));
	storage.setItem('theme', settings.theme);
	storage.setItem('auto_scroll_on_send', settings.autoScrollOnSend ? 'true' : 'false');
	window.dispatchEvent(new Event('client-settings-change'));
}

export function resetMockData(): void {
	localStorage.removeItem('web.client-2.mock_state');
	resetHistoryTasks();
	resetJavaMockData();
}

export function isMockMode(): boolean {
	return loadSettings().dataMode === 'mock';
}

export function applyTheme(theme = loadSettings().theme): void {
	const dark =
		theme === 'dark' ||
		(theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
	document.documentElement.classList.toggle('dark', dark);
	document.documentElement.dataset.theme = dark ? 'dark' : 'light';
	document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
	window.dispatchEvent(new Event('client-theme-change'));
}

let systemThemeBound = false;

export function bindSystemTheme(): void {
	if (systemThemeBound) return;
	systemThemeBound = true;
	window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
		if (loadSettings().theme === 'system') applyTheme('system');
	});
}

/**
 * Browser fetch base for API mode.
 * Vite DEV + local Gateway → empty (same-origin `/api` proxy). Direct
 * `http://127.0.0.1:8080` fails in the browser because Gateway has no CORS.
 */
export function resolveApiFetchBase(serverUrl: string): string {
	const trimmed = serverUrl.trim().replace(/\/+$/, '');
	if (!import.meta.env.DEV || !trimmed) return trimmed;
	try {
		const host = new URL(trimmed).hostname;
		if (host === '127.0.0.1' || host === 'localhost') return '';
	} catch {
		/* keep absolute */
	}
	return trimmed;
}

export function configureClientApi(): ClientSettings {
	configureJavaAuth({ clientName: CLIENT_NAME });
	const settings = loadSettings();
	if (settings.dataMode === 'mock') {
		setServerUrl('');
	} else {
		setServerUrl(resolveApiFetchBase(settings.serverUrl));
	}
	applyTheme(settings.theme);
	bindSystemTheme();
	return settings;
}

export function hasApiConnection(): boolean {
	return isMockMode() || Boolean(getToken());
}
