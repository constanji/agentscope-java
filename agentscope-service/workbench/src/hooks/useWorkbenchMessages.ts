import { useCallback, useEffect, useRef, useState } from 'react';
import {
  listEvents,
  postInterrupt,
  postToolConfirmation,
  postUserMessage,
  streamEvents,
  type EventStreamHandle,
  type SessionEvent,
} from '@/api/managedSessions';
import {
  mergeSessionEventsBySeq,
  projectRuntimeEvents,
  type MessageTimelineState,
  type ReplyPhase,
  type StreamConnectionState,
} from '@/chat/sessionEvents';

const EVENT_DELTAS = ['agent.message', 'agent.thinking', 'agent.tool_use'];

function payloadText(payload?: Record<string, unknown>): string {
  if (!payload) return '';
  const text = payload.text ?? payload.message ?? payload.content;
  return text != null ? String(text) : '';
}

export function useWorkbenchMessages(sessionId: string | null) {
  const [events, setEvents] = useState<SessionEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [connectionState, setConnectionState] = useState<StreamConnectionState>('connecting');
  const [reconnectCount, setReconnectCount] = useState(0);
  const [phaseOverride, setPhaseOverride] = useState<ReplyPhase | null>(null);

  const eventsRef = useRef<SessionEvent[]>([]);
  const lastSeqRef = useRef(0);
  const seenIdsRef = useRef(new Set<string>());

  const applyEvents = useCallback((next: SessionEvent[]) => {
    const merged = mergeSessionEventsBySeq(next);
    eventsRef.current = merged;
    setEvents(merged);
    lastSeqRef.current = merged.reduce((max, e) => Math.max(max, e.seq), 0);
    seenIdsRef.current = new Set(
      merged.filter((e) => e.type !== 'event_start' && e.type !== 'event_delta').map((e) => `${e.seq}:${e.id}`),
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
    if (!sessionId) {
      applyEvents([]);
      setLoading(false);
      setConnectionState('connected');
      setPhaseOverride(null);
      return;
    }

    let cancelled = false;
    let stream: EventStreamHandle | null = null;
    setLoading(true);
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
        setLoading(false);
        setConnectionState('connected');
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e : new Error(String(e)));
        setLoading(false);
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
          if (event.type === 'session.status_idle' || event.type === 'session.interrupted') {
            setPhaseOverride(null);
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
          getAfter: () => (lastSeqRef.current > 0 ? lastSeqRef.current : undefined),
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
  }, [sessionId, applyEvents, ingest]);

  const projected: MessageTimelineState = projectRuntimeEvents(events);
  const phase: ReplyPhase = phaseOverride ?? projected.phase;

  const send = useCallback(
    async (text: string) => {
      if (!sessionId || !text.trim()) return;
      setPhaseOverride('streaming');
      setError(null);
      const optimistic: SessionEvent = {
        id: `local-user-${Date.now()}`,
        sessionId,
        seq: Math.max(lastSeqRef.current, 0) + 1,
        type: 'user.message',
        payload: { text: text.trim() },
        createdAt: Date.now(),
      };
      // Temporary until server echoes; replaced by real user.message via ingest.
      ingest(optimistic);
      try {
        await postUserMessage(sessionId, text.trim());
      } catch (e) {
        setError(e instanceof Error ? e : new Error(String(e)));
        setPhaseOverride(null);
        throw e;
      }
    },
    [sessionId, ingest],
  );

  const confirm = useCallback(
    async (allow: boolean, denyMessage?: string) => {
      if (!sessionId || !projected.pendingConfirmation) return;
      const { toolUseId } = projected.pendingConfirmation;
      setError(null);
      try {
        await postToolConfirmation(sessionId, toolUseId, allow, denyMessage);
      } catch (e) {
        setError(e instanceof Error ? e : new Error(String(e)));
        throw e;
      }
    },
    [sessionId, projected.pendingConfirmation],
  );

  const abort = useCallback(async () => {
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

  return {
    messages: projected.messages,
    pendingConfirmation: projected.pendingConfirmation,
    lastEventType: projected.lastEventType,
    lastSeq: projected.lastSeq,
    phase,
    loading,
    error,
    connectionState,
    reconnectCount,
    send,
    confirm,
    abort,
  };
}
