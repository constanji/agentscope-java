import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ContentBlock, Msg, ToolCallBlock } from '@agentscope-ai/agentscope/message';
import { getTextContent } from '@agentscope-ai/agentscope/message';
import {
	listEvents,
	postInterrupt,
	postToolConfirmation,
	postUserMessage,
	streamEvents,
	type EventStreamHandle,
	type SessionEvent,
} from '@web/api';
import {
	mergeSessionEventsBySeq,
	projectRuntimeEvents,
	projectToClientMsgs,
	type ReplyPhase,
	type StreamConnectionState,
} from '@/chat/javaSessionEvents';
import { notifySessionsTouched } from '@/lib/sessionsSync';

export type { ReplyPhase, StreamConnectionState } from '@/chat/javaSessionEvents';
export { PENDING_REPLY_ID } from '@/chat/replyVisualState';

const EVENT_DELTAS = ['agent.message', 'agent.thinking', 'agent.tool_use'];

function payloadText(payload?: Record<string, unknown>): string {
	if (!payload) return '';
	const text = payload.text ?? payload.message ?? payload.content;
	return text != null ? String(text) : '';
}

/**
 * Java Service message hook — history replay + fetch SSE + /events writes.
 */
export function useMessages(agentId: string | null, sessionId: string | null) {
	const [events, setEvents] = useState<SessionEvent[]>([]);
	const [loadedKey, setLoadedKey] = useState<string | null>(null);
	const [error, setError] = useState<Error | null>(null);
	const [connectionState, setConnectionState] =
		useState<StreamConnectionState>('connecting');
	const [reconnectCount, setReconnectCount] = useState(0);
	const [phaseOverride, setPhaseOverride] = useState<ReplyPhase | null>(null);
	const [agentName] = useState('assistant');

	const eventsRef = useRef<SessionEvent[]>([]);
	const lastSeqRef = useRef(0);
	const seenIdsRef = useRef(new Set<string>());

	const applyEvents = useCallback((next: SessionEvent[]) => {
		const merged = mergeSessionEventsBySeq(next);
		eventsRef.current = merged;
		setEvents(merged);
		lastSeqRef.current = merged.reduce((max, e) => Math.max(max, e.seq), 0);
		seenIdsRef.current = new Set(
			merged
				.filter((e) => e.type !== 'event_start' && e.type !== 'event_delta')
				.map((e) => `${e.seq}:${e.id}`),
		);
	}, []);

	const ingest = useCallback(
		(incoming: SessionEvent | SessionEvent[]) => {
			const list = Array.isArray(incoming) ? incoming : [incoming];
			let next = [...eventsRef.current];
			for (const event of list) {
				if (event.type === 'user.message' && !event.id.startsWith('local-')) {
					const text = payloadText(event.payload).trim();
					next = next.filter(
						(e) =>
							!(
								e.id.startsWith('local-user-') &&
								e.type === 'user.message' &&
								payloadText(e.payload).trim() === text
							),
					);
				}
				if (event.type === 'event_start' || event.type === 'event_delta') {
					next.push(event);
					continue;
				}
				const key = `${event.seq}:${event.id}`;
				if (seenIdsRef.current.has(key)) continue;
				seenIdsRef.current.add(key);
				next.push(event);
				if (event.seq > lastSeqRef.current) lastSeqRef.current = event.seq;
			}
			applyEvents(next);
		},
		[applyEvents],
	);

	useEffect(() => {
		if (!agentId || !sessionId) {
			applyEvents([]);
			setLoadedKey(null);
			setConnectionState('connected');
			setPhaseOverride(null);
			return;
		}

		let cancelled = false;
		let stream: EventStreamHandle | null = null;
		setError(null);
		setConnectionState('connecting');
		setReconnectCount(0);
		setPhaseOverride(null);
		applyEvents([]);

		void (async () => {
			try {
				const history = await listEvents(sessionId);
				if (cancelled) return;
				applyEvents(history);
				setLoadedKey(`${agentId}:${sessionId}`);
				setConnectionState('connected');
			} catch (e) {
				if (cancelled) return;
				setError(e instanceof Error ? e : new Error(String(e)));
				setLoadedKey(`${agentId}:${sessionId}`);
				setConnectionState('error');
				return;
			}

			if (cancelled) return;
			stream = streamEvents(
				sessionId,
				(event) => {
					if (cancelled) return;
					setConnectionState('connected');
					ingest(event);
					if (
						event.type === 'session.status_idle' ||
						event.type === 'session.interrupted'
					) {
						setPhaseOverride(null);
					}
					if (event.type === 'user.message') {
						notifySessionsTouched(sessionId);
					}
				},
				(err) => {
					if (cancelled) return;
					setError(err);
					setReconnectCount((n) => n + 1);
					setConnectionState('reconnecting');
				},
				{
					eventDeltas: EVENT_DELTAS,
					getAfter: () =>
						lastSeqRef.current > 0 ? lastSeqRef.current : undefined,
				},
			);
			if (cancelled) {
				stream.close();
				stream = null;
			}
		})();

		return () => {
			cancelled = true;
			stream?.close();
			stream = null;
		};
	}, [agentId, sessionId, applyEvents, ingest]);

	const projected = useMemo(() => projectRuntimeEvents(events), [events]);
	const msgs: Msg[] = useMemo(
		() => projectToClientMsgs(projected.messages, agentName),
		[projected.messages, agentName],
	);
	const phase: ReplyPhase = phaseOverride ?? projected.phase;

	const send = useCallback(
		async (content: ContentBlock[]) => {
			if (!sessionId) return;
			const text = (
				getTextContent({
					id: 'tmp',
					name: 'user',
					role: 'user',
					content,
					metadata: {},
					created_at: new Date().toISOString(),
				}) ?? ''
			).trim();
			if (!text) return;
			setPhaseOverride('streaming');
			setError(null);
			const optimistic: SessionEvent = {
				id: `local-user-${Date.now()}`,
				sessionId,
				seq: Math.max(lastSeqRef.current, 0) + 1,
				type: 'user.message',
				payload: { text },
				createdAt: Date.now(),
			};
			ingest(optimistic);
			notifySessionsTouched(sessionId);
			try {
				await postUserMessage(sessionId, text);
			} catch (e) {
				setError(e instanceof Error ? e : new Error(String(e)));
				setPhaseOverride(null);
				throw e;
			}
		},
		[sessionId, ingest],
	);

	const onUserConfirm = useCallback(
		async (
			_toolCall: ToolCallBlock,
			confirm: boolean,
			_replyId: string,
			_rules?: ToolCallBlock['suggested_rules'],
		) => {
			if (!sessionId || !projected.pendingConfirmation) return;
			const { toolUseId } = projected.pendingConfirmation;
			setError(null);
			try {
				await postToolConfirmation(
					sessionId,
					toolUseId,
					confirm,
					confirm ? undefined : '用户拒绝执行该操作',
				);
			} catch (e) {
				setError(e instanceof Error ? e : new Error(String(e)));
				throw e;
			}
		},
		[sessionId, projected.pendingConfirmation],
	);

	const interrupt = useCallback(async () => {
		if (!sessionId) return;
		setPhaseOverride('interrupting');
		setError(null);
		try {
			await postInterrupt(sessionId);
		} catch (e) {
			setError(e instanceof Error ? e : new Error(String(e)));
			setPhaseOverride(null);
			throw e;
		}
	}, [sessionId]);

	const loading =
		agentId !== null && sessionId !== null && loadedKey !== `${agentId}:${sessionId}`;

	return {
		msgs,
		loading,
		phase,
		connectionState,
		reconnectCount,
		lastEventType: projected.lastEventType,
		modelName: null as string | null,
		error,
		send,
		onUserConfirm,
		abort: () => {
			void interrupt();
		},
		interrupt,
	};
}
