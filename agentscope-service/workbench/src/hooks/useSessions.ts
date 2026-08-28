import { useCallback, useEffect, useState } from 'react';
import {
  createManagedSession,
  deleteManagedSession,
  listEvents,
  listManagedSessions,
  type CreateManagedSessionRequest,
  type ManagedSession,
} from '@/api/managedSessions';
import { titleFromEvents } from '@/chat/sessionEvents';

export type SessionListItem = {
  session: ManagedSession;
  title: string;
};

export function useSessions(agentId: string | null) {
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const refetch = useCallback(async () => {
    if (!agentId) {
      setSessions([]);
      return [];
    }
    setLoading(true);
    setError(null);
    try {
      const list = await listManagedSessions(agentId, 'active');
      const sorted = [...list].sort((a, b) => b.updatedAt - a.updatedAt);
      const withTitles = await Promise.all(
        sorted.map(async (session) => {
          try {
            const events = await listEvents(session.id);
            return { session, title: titleFromEvents(events) };
          } catch {
            return { session, title: '会话' };
          }
        }),
      );
      setSessions(withTitles);
      return withTitles;
    } catch (e) {
      setError(e instanceof Error ? e : new Error(String(e)));
      setSessions([]);
      return [];
    } finally {
      setLoading(false);
    }
  }, [agentId]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  const create = useCallback(
    async (req: CreateManagedSessionRequest) => {
      // Request must use `agent`, never `agentId`.
      const session = await createManagedSession(req);
      await refetch();
      return session;
    },
    [refetch],
  );

  const remove = useCallback(
    async (sessionId: string) => {
      await deleteManagedSession(sessionId);
      await refetch();
    },
    [refetch],
  );

  return { sessions, loading, error, refetch, create, remove };
}
