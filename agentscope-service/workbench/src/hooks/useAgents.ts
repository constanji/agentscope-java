import { useCallback, useEffect, useState } from 'react';
import { listAgents, type AgentDefinition } from '@/api/agents';

export function useAgents() {
  const [agents, setAgents] = useState<AgentDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listAgents();
      setAgents(list.filter((a) => !a.archivedAt));
    } catch (e) {
      setAgents([]);
      setError(e instanceof Error ? e : new Error(String(e)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { agents, loading, error, refetch };
}
