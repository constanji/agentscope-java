import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ContentBlock, Msg, ToolCallBlock } from '@agentscope-ai/agentscope/message';
import { AssistantMsg, getTextContent } from '@agentscope-ai/agentscope/message';
import {
	javaAgentApi,
	javaSessionApi,
	listEvents,
	postInterrupt,
	postRegenerate,
	postToolConfirmation,
	postUserMessage,
	streamEvents,
	type EventStreamHandle,
	type SessionEvent,
	ApiError,
} from '@web/api';
import { groupChatTurns, nextRevisionIndex, turnIdOf } from '@/chat/chatTurns';
import {
	mergeSessionEventsBySeq,
	projectRuntimeEvents,
	projectToClientMsgs,
	type ReplyPhase,
	type StreamConnectionState,
} from '@/chat/javaSessionEvents';
import { PENDING_REPLY_ID } from '@/chat/replyVisualState';
import { resolveModelName } from '@/chat/resolveModelName';
import i18n from '@/i18n';
import {
	notifySessionsTouched,
	subscribeSessionsTouched,
} from '@/lib/sessionsSync';
import { toast } from 'sonner';

export type { ReplyPhase, StreamConnectionState } from '@/chat/javaSessionEvents';
export { PENDING_REPLY_ID } from '@/chat/replyVisualState';

const EVENT_DELTAS = ['agent.message', 'agent.thinking', 'agent.tool_use'];
const TURN_DONE_EVENTS = new Set([
	'session.status_idle',
	'session.interrupted',
	'session.error',
	'session.status_terminated',
]);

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
	const [modelName, setModelName] = useState<string | null>(null);

	const eventsRef = useRef<SessionEvent[]>([]);
	const lastSeqRef = useRef(0);
	const seenIdsRef = useRef(new Set<string>());
	const modelFetchGenRef = useRef(0);
	/** Wall-clock when the current send started, so the pending bubble can tick. */
	const pendingStartedAtRef = useRef<number | null>(null);

	const refreshModelName = useCallback(async (aid: string, sid: string) => {
		const gen = ++modelFetchGenRef.current;
		try {
			const session = await javaSessionApi.get(sid);
			if (gen !== modelFetchGenRef.current) return;

			const fromOverrides = resolveModelName({
				agentOverridesJson: session.agentOverridesJson,
			});
			if (fromOverrides) {
				setModelName(fromOverrides);
				return;
			}
			const effective = session.effectiveModel?.trim();
			if (effective) {
				setModelName(effective);
				return;
			}

			if (session.agentVersion != null) {
				try {
					const pinned = await javaAgentApi.getVersion(aid, session.agentVersion);
					if (gen !== modelFetchGenRef.current) return;
					const snap = (pinned.snapshot ?? {}) as {
						model?: string;
						modelBinding?: { model?: string | null } | null;
					};
					const fromVersion = resolveModelName({
						agentModelBinding: snap.modelBinding,
						agentModel: snap.model,
					});
					if (fromVersion) {
						setModelName(fromVersion);
						return;
					}
				} catch {
					// Fall back to agent head when version snapshot is unavailable (e.g. RUN).
				}
			}

			const agent = await javaAgentApi.get(aid);
			if (gen !== modelFetchGenRef.current) return;
			setModelName(
				resolveModelName({
					agentModelBinding: agent.modelBinding,
					agentModel: agent.model,
				}),
			);
		} catch {
			if (gen === modelFetchGenRef.current) setModelName(null);
		}
	}, []);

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
			setModelName(null);
			pendingStartedAtRef.current = null;
			return;
		}

		let cancelled = false;
		let stream: EventStreamHandle | null = null;
		setError(null);
		setConnectionState('connecting');
		setReconnectCount(0);
		setPhaseOverride(null);
		setModelName(null);
		pendingStartedAtRef.current = null;
		applyEvents([]);
		void refreshModelName(agentId, sessionId);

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
					if (TURN_DONE_EVENTS.has(event.type)) {
						pendingStartedAtRef.current = null;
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
	}, [agentId, sessionId, applyEvents, ingest, refreshModelName]);

	useEffect(() => {
		if (!agentId || !sessionId) return;
		return subscribeSessionsTouched((touchedId) => {
			if (touchedId && touchedId !== sessionId) return;
			void refreshModelName(agentId, sessionId);
		});
	}, [agentId, sessionId, refreshModelName]);

	const projected = useMemo(() => projectRuntimeEvents(events), [events]);
	const phase: ReplyPhase = phaseOverride ?? projected.phase;
	const msgs: Msg[] = useMemo(() => {
		const base = projectToClientMsgs(projected.messages, agentName);
		const streaming = phase === 'streaming' || phase === 'interrupting';
		const hasLiveAssistant = base.some(
			(message) =>
				message.role === 'assistant' && !message.finished_at && !message.finished_reason,
		);
		if (!streaming || hasLiveAssistant) {
			return base.filter((message) => message.id !== PENDING_REPLY_ID);
		}
		const started = pendingStartedAtRef.current ?? Date.now();
		const lastUser = [...base].reverse().find((message) => message.role === 'user');
		const turns = groupChatTurns(base);
		const lastTurn = turns.at(-1);
		const pending = AssistantMsg({
			id: PENDING_REPLY_ID,
			name: agentName,
			content: [],
			created_at: new Date(started).toISOString(),
		});
		if (lastUser) {
			pending.metadata = {
				...(pending.metadata ?? {}),
				turn_id: lastTurn?.turnId ?? lastUser.id,
				revision_index: lastTurn ? nextRevisionIndex(lastTurn) : 1,
			};
		}
		return [...base.filter((message) => message.id !== PENDING_REPLY_ID), pending];
	}, [projected.messages, agentName, phase]);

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
			pendingStartedAtRef.current = Date.now();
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
				pendingStartedAtRef.current = null;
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

	const retry = useCallback(
		async (failed?: Msg) => {
			if (!sessionId) return;
			if (pendingStartedAtRef.current != null) return;
			const timeline = projectToClientMsgs(
				projectRuntimeEvents(eventsRef.current).messages,
				agentName,
			);
			const assistant =
				failed ??
				[...timeline]
					.reverse()
					.find((m) => m.role === 'assistant' && Boolean(m.finished_reason));
			if (!assistant || assistant.role !== 'assistant' || !assistant.finished_reason) {
				toast.error(i18n.t('messageBubble.retryUnavailable'));
				return;
			}
			const turns = groupChatTurns(timeline);
			const lastTurn = turns.at(-1);
			const turnId = turnIdOf(assistant) ?? lastTurn?.turnId;
			if (!lastTurn || !turnId || lastTurn.turnId !== turnId) {
				toast.error(i18n.t('messageBubble.regenerateUnavailable'));
				return;
			}
			pendingStartedAtRef.current = Date.now();
			setPhaseOverride('streaming');
			setError(null);
			try {
				await postRegenerate(sessionId, assistant.id);
			} catch (e) {
				pendingStartedAtRef.current = null;
				setPhaseOverride(null);
				if (e instanceof ApiError && e.status === 409) {
					toast.error(i18n.t('messageBubble.regenerateUnavailable'));
					return;
				}
				setError(e instanceof Error ? e : new Error(String(e)));
				throw e;
			}
		},
		[agentName, sessionId],
	);

	const loading =
		agentId !== null && sessionId !== null && loadedKey !== `${agentId}:${sessionId}`;

	return {
		msgs,
		loading,
		phase,
		connectionState,
		reconnectCount,
		lastEventType: projected.lastEventType,
		modelName,
		error,
		send,
		onUserConfirm,
		retry,
		abort: () => {
			void interrupt();
		},
		interrupt,
	};
}
