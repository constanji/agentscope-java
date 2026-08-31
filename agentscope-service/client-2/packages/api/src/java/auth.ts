import type { StorageAdapter } from '../storage';
import { createPrefixedStorage, defaultStorage } from '../storage';
import { ApiError, TIMEOUT_STATUS, getBaseUrl } from '../client';

const TOKEN_KEY = 'java_jwt';

let storage: StorageAdapter = defaultStorage;
let onUnauthorized: (() => void) | null = null;

export interface LoginResponse {
	token: string;
	userId: string;
	username: string;
	roles: string[];
}

export interface MeResponse {
	userId: string;
	username: string;
	roles: string[];
	aiAvailable?: boolean;
	isAdmin: boolean;
}

/** Wire Java JWT storage to the same prefixed adapter as the rest of @web/api. */
export function configureJavaAuth(options?: {
	clientName?: string;
	storage?: StorageAdapter;
	onUnauthorized?: () => void;
}): void {
	if (options?.storage) {
		storage = options.storage;
	} else if (options?.clientName) {
		storage = createPrefixedStorage(options.clientName);
	}
	if (options?.onUnauthorized) {
		onUnauthorized = options.onUnauthorized;
	}
}

export function getToken(): string | null {
	return storage.getItem(TOKEN_KEY);
}

export function saveToken(token: string): void {
	storage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
	storage.removeItem(TOKEN_KEY);
}

export function decodeJwt(token: string): Record<string, unknown> {
	try {
		return JSON.parse(atob(token.split('.')[1]!)) as Record<string, unknown>;
	} catch {
		return {};
	}
}

export function getUsername(): string {
	const token = getToken();
	if (!token) return '';
	const p = decodeJwt(token);
	return (p.username as string) || (p.sub as string) || '';
}

export function getJwtUserId(): string {
	const token = getToken();
	if (!token) return '';
	const p = decodeJwt(token);
	return (p.sub as string) || (p.userId as string) || '';
}

export function getRoles(): string[] {
	const token = getToken();
	if (!token) return [];
	const p = decodeJwt(token);
	return Array.isArray(p.roles) ? (p.roles as string[]) : [];
}

export function isAdmin(): boolean {
	return getRoles().some((r) => r.toLowerCase() === 'admin');
}

/**
 * Build a fetch URL. Empty / mock base → relative `/api/...` (Vite proxy).
 * Absolute base → `{base}/api/...`.
 */
export function resolveJavaUrl(
	path: string,
	params?: Record<string, string | undefined>,
	baseUrl?: string,
): string {
	const base = (baseUrl ?? getBaseUrl()).replace(/\/+$/, '');
	const pathOnly = path.startsWith('/') ? path : `/${path}`;
	const qs = new URLSearchParams();
	if (params) {
		for (const [k, v] of Object.entries(params)) {
			if (v != null && v !== '') qs.append(k, v);
		}
	}
	const query = qs.toString();
	const suffix = query ? `${pathOnly}?${query}` : pathOnly;
	if (!base || base === 'http://agentscope.mock') {
		return suffix;
	}
	return `${base}${suffix}`;
}

export function javaAuthHeaders(hasBody = false): Record<string, string> {
	const token = getToken();
	const headers: Record<string, string> = {};
	if (hasBody) headers['Content-Type'] = 'application/json';
	if (token) headers.Authorization = `Bearer ${token}`;
	return headers;
}

export async function readJavaApiError(res: Response, fallback: string): Promise<ApiError> {
	if (res.status === 401) {
		clearToken();
		onUnauthorized?.();
		if (
			typeof window !== 'undefined' &&
			!window.location.pathname.startsWith('/login')
		) {
			window.location.assign('/login');
		}
	}
	const text = await res.text().catch(() => '');
	if (text) {
		try {
			const body = JSON.parse(text) as {
				error?: unknown;
				message?: unknown;
				detail?: unknown;
			};
			if (typeof body.error === 'string' && body.error) {
				return new ApiError(res.status, body.error);
			}
			if (body.error && typeof body.error === 'object') {
				const nested = body.error as { message?: unknown; code?: unknown };
				if (typeof nested.message === 'string' && nested.message) {
					const code = typeof nested.code === 'string' ? `[${nested.code}] ` : '';
					return new ApiError(res.status, `${code}${nested.message}`);
				}
			}
			if (typeof body.message === 'string' && body.message) {
				return new ApiError(res.status, body.message);
			}
			if (typeof body.detail === 'string' && body.detail) {
				return new ApiError(res.status, body.detail);
			}
		} catch {
			if (text.length < 400) return new ApiError(res.status, text);
		}
	}
	return new ApiError(res.status, `${fallback} (${res.status})`);
}

export interface JavaRequestOptions {
	method?: string;
	body?: unknown;
	params?: Record<string, string | undefined>;
	/** Repeated query keys (e.g. event_deltas). */
	repeatParams?: Array<[string, string]>;
	signal?: AbortSignal;
	baseUrl?: string;
	timeoutMs?: number;
	silent?: boolean;
}

export async function javaFetch(
	path: string,
	options: JavaRequestOptions = {},
): Promise<Response> {
	const { method = 'GET', body, params, repeatParams, signal, baseUrl, timeoutMs } = options;

	let fetchUrl = resolveJavaUrl(path, params, baseUrl);
	if (repeatParams?.length) {
		const sep = fetchUrl.includes('?') ? '&' : '?';
		const extra = repeatParams
			.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
			.join('&');
		fetchUrl = `${fetchUrl}${sep}${extra}`;
	}

	const deadline = timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined;
	const combined =
		deadline && signal ? AbortSignal.any([signal, deadline]) : (deadline ?? signal);

	try {
		return await fetch(fetchUrl, {
			method,
			headers: javaAuthHeaders(body !== undefined),
			body: body !== undefined ? JSON.stringify(body) : undefined,
			signal: combined,
		});
	} catch (e) {
		if (e instanceof DOMException && e.name === 'AbortError') throw e;
		const timedOut = e instanceof DOMException && e.name === 'TimeoutError';
		throw timedOut
			? new ApiError(TIMEOUT_STATUS, 'The server took too long to respond.')
			: new ApiError(
					0,
					'Cannot reach the server. Check the server address and your network.',
				);
	}
}

export async function javaRequest<T>(
	path: string,
	options: JavaRequestOptions = {},
): Promise<T> {
	const res = await javaFetch(path, options);
	if (!res.ok) {
		throw await readJavaApiError(res, `Request failed: ${path}`);
	}
	if (res.status === 204) return undefined as T;
	return res.json() as Promise<T>;
}

export async function login(
	username: string,
	password: string,
	options?: { baseUrl?: string; timeoutMs?: number },
): Promise<LoginResponse> {
	const res = await javaFetch('/api/auth/login', {
		method: 'POST',
		body: { username, password },
		baseUrl: options?.baseUrl,
		timeoutMs: options?.timeoutMs ?? 15_000,
	});
	if (!res.ok) {
		throw await readJavaApiError(res, 'Invalid credentials');
	}
	return res.json() as Promise<LoginResponse>;
}

export async function me(options?: {
	baseUrl?: string;
	timeoutMs?: number;
}): Promise<MeResponse> {
	return javaRequest<MeResponse>('/api/auth/me', {
		baseUrl: options?.baseUrl,
		timeoutMs: options?.timeoutMs ?? 10_000,
	});
}
