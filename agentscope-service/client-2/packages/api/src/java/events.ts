import {
	getToken,
	javaFetch,
	javaRequest,
	readJavaApiError,
	resolveJavaUrl,
} from './auth';

export interface SessionEvent {
	id: string;
	sessionId: string;
	seq: number;
	type: string;
	payload?: Record<string, unknown>;
	processedAt?: number | null;
	createdAt: number;
}

export interface InboundEvent {
	type: string;
	payload?: Record<string, unknown>;
}

export interface EventStreamHandle {
	close: () => void;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function postEvents(
	sessionId: string,
	events: InboundEvent[],
): Promise<SessionEvent[]> {
	return javaRequest<SessionEvent[]>(
		`/api/sessions/${encodeURIComponent(sessionId)}/events`,
		{ method: 'POST', body: { events } },
	);
}

export async function listEvents(
	sessionId: string,
	options?: { after?: number; types?: string[] },
): Promise<SessionEvent[]> {
	const params: Record<string, string | undefined> = {};
	if (options?.after != null) params.after = String(options.after);
	const repeatParams: Array<[string, string]> = [];
	for (const t of options?.types ?? []) {
		repeatParams.push(['types', t]);
	}
	return javaRequest<SessionEvent[]>(
		`/api/sessions/${encodeURIComponent(sessionId)}/events`,
		{ params, repeatParams },
	);
}

/**
 * SSE via fetch (not EventSource) so Authorization Bearer works.
 * Cold start: omit `after`. Reconnect: pass `getAfter` returning last seq.
 */
export function streamEvents(
	sessionId: string,
	onEvent: (event: SessionEvent) => void,
	onError?: (err: Error) => void,
	options?: {
		eventDeltas?: string[];
		after?: number;
		getAfter?: () => number | undefined;
		retryMs?: number;
		maxRetryMs?: number;
		baseUrl?: string;
	},
): EventStreamHandle {
	const controller = new AbortController();
	let closed = false;
	let backoffMs = Math.max(500, options?.retryMs ?? 2000);
	const maxRetryMs = options?.maxRetryMs ?? 30_000;

	async function connect(): Promise<void> {
		const after = options?.getAfter ? options.getAfter() : options?.after;
		const params: Record<string, string | undefined> = {};
		if (after != null && after > 0) {
			params.after = String(after);
		}
		const repeatParams: Array<[string, string]> = [];
		for (const t of options?.eventDeltas ?? []) {
			repeatParams.push(['event_deltas', t]);
		}

		const res = await javaFetch(
			`/api/sessions/${encodeURIComponent(sessionId)}/events/stream`,
			{
				params,
				repeatParams,
				signal: controller.signal,
				baseUrl: options?.baseUrl,
			},
		);
		if (!res.ok || !res.body) {
			if (res.status === 401) {
				throw await readJavaApiError(res, 'Event stream unauthorized');
			}
			throw new Error(`Event stream failed: ${res.status}`);
		}

		const reader = res.body.getReader();
		const dec = new TextDecoder();
		let buf = '';
		while (!closed) {
			const { value, done } = await reader.read();
			if (done) break;
			buf += dec.decode(value, { stream: true });
			let idx: number;
			while ((idx = buf.indexOf('\n\n')) >= 0) {
				const block = buf.slice(0, idx);
				buf = buf.slice(idx + 2);
				let data = '';
				for (const ln of block.split('\n')) {
					if (ln.startsWith('data:')) data += ln.slice(5).trim();
				}
				if (!data) continue;
				try {
					onEvent(JSON.parse(data) as SessionEvent);
					backoffMs = Math.max(500, options?.retryMs ?? 2000);
				} catch {
					// ignore malformed frames
				}
			}
		}
	}

	void (async () => {
		while (!closed) {
			try {
				await connect();
			} catch (e: unknown) {
				if (closed) return;
				if (e instanceof Error && e.name === 'AbortError') return;
				onError?.(e instanceof Error ? e : new Error(String(e)));
			}
			if (closed) return;
			const delayMs = backoffMs;
			backoffMs = Math.min(maxRetryMs, backoffMs * 2);
			await sleep(delayMs);
		}
	})();

	return {
		close: () => {
			closed = true;
			controller.abort();
		},
	};
}

/** HITL: payload must use `allow` (NOT `confirmed`). Only `tool_use_id`. */
export async function postToolConfirmation(
	sessionId: string,
	toolUseId: string,
	allow: boolean,
	denyMessage?: string,
): Promise<SessionEvent[]> {
	return postEvents(sessionId, [
		{
			type: 'user.tool_confirmation',
			payload: {
				tool_use_id: toolUseId,
				allow,
				...(denyMessage ? { denyMessage } : {}),
			},
		},
	]);
}

export async function postUserMessage(
	sessionId: string,
	text: string,
): Promise<SessionEvent[]> {
	return postEvents(sessionId, [{ type: 'user.message', payload: { text } }]);
}

/** Re-run the last user turn without appending another user.message. */
export async function postRegenerate(
	sessionId: string,
	sourceReplyId?: string,
): Promise<SessionEvent[]> {
	return postEvents(sessionId, [
		{
			type: 'user.regenerate',
			payload: sourceReplyId ? { source_reply_id: sourceReplyId } : {},
		},
	]);
}

export async function postInterrupt(sessionId: string): Promise<SessionEvent[]> {
	return postEvents(sessionId, [{ type: 'user.interrupt', payload: {} }]);
}

/** Exported for tests — verify cold-start omits after and Authorization is tracked. */
export function buildStreamUrlForTest(
	sessionId: string,
	opts?: { after?: number; eventDeltas?: string[] },
): { url: string; hasBearer: boolean } {
	const params: Record<string, string | undefined> = {};
	if (opts?.after != null && opts.after > 0) params.after = String(opts.after);
	let url = resolveJavaUrl(
		`/api/sessions/${encodeURIComponent(sessionId)}/events/stream`,
		params,
	);
	if (opts?.eventDeltas?.length) {
		const sep = url.includes('?') ? '&' : '?';
		url +=
			sep +
			opts.eventDeltas
				.map((t) => `event_deltas=${encodeURIComponent(t)}`)
				.join('&');
	}
	return { url, hasBearer: Boolean(getToken()) };
}
