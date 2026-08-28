import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getAgent } from '@/api/agents';
import { createManagedSession } from '@/api/managedSessions';
import { ensureDefaultEnvironment, listEnvironments } from '@/api/environments';
import { useAgents } from '@/hooks/useAgents';

export function AgentsPage() {
  const { agents, loading, error, refetch } = useAgents();
  const navigate = useNavigate();
  const [creatingFor, setCreatingFor] = useState<string | null>(null);
  const [envError, setEnvError] = useState<string | null>(null);
  const [selectedEnvByAgent, setSelectedEnvByAgent] = useState<Record<string, string>>({});
  const [environments, setEnvironments] = useState<Array<{ id: string; name: string; type: string }>>(
    [],
  );

  useEffect(() => {
    void listEnvironments()
      .then((list) =>
        setEnvironments(
          list
            .filter((e) => !e.archivedAt)
            .map((e) => ({ id: e.id, name: e.name, type: e.type })),
        ),
      )
      .catch(() => setEnvironments([]));
  }, []);

  async function startChat(agentId: string) {
    setCreatingFor(agentId);
    setEnvError(null);
    try {
      const agent = await getAgent(agentId);
      let environmentId =
        selectedEnvByAgent[agentId] || agent.defaultEnvironmentId || undefined;
      if (!environmentId) {
        const env = await ensureDefaultEnvironment();
        environmentId = env.id;
      }
      // Create body: `agent` + `environmentId` (never agentId / title).
      const session = await createManagedSession({
        agent: agentId,
        environmentId,
      });
      navigate(`/chat/${encodeURIComponent(agentId)}/${encodeURIComponent(session.id)}`);
    } catch (e) {
      setEnvError(e instanceof Error ? e.message : String(e));
    } finally {
      setCreatingFor(null);
    }
  }

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mb-6 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Agents</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            阶段 A：使用官方 Console 创建的 Agent。选择 Environment 后创建 Session。
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refetch()}
          className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm"
        >
          刷新
        </button>
      </div>

      {loading && <div className="text-sm text-[var(--muted)]">加载中…</div>}
      {error && <div className="mb-3 text-sm text-[var(--danger)]">{error.message}</div>}
      {envError && <div className="mb-3 text-sm text-[var(--danger)]">{envError}</div>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {agents.map((agent) => (
          <div
            key={agent.id}
            className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-sm"
          >
            <div className="font-semibold">{agent.name}</div>
            <div className="mt-1 line-clamp-2 text-xs text-[var(--muted)]">
              {agent.description || agent.system || '无描述'}
            </div>
            <div className="mt-2 font-mono text-[11px] text-[var(--muted)]">{agent.id}</div>
            <label className="mt-3 block text-xs text-[var(--muted)]">Environment</label>
            <select
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 text-sm"
              value={
                selectedEnvByAgent[agent.id] ||
                agent.defaultEnvironmentId ||
                environments[0]?.id ||
                ''
              }
              onChange={(e) =>
                setSelectedEnvByAgent((prev) => ({ ...prev, [agent.id]: e.target.value }))
              }
            >
              {environments.length === 0 && <option value="">将自动创建 default-local</option>}
              {environments.map((env) => (
                <option key={env.id} value={env.id}>
                  {env.name} ({env.type})
                </option>
              ))}
            </select>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={creatingFor === agent.id}
                onClick={() => void startChat(agent.id)}
                className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-sm font-medium text-[var(--accent-fg)] disabled:opacity-50"
              >
                {creatingFor === agent.id ? '创建中…' : '新会话'}
              </button>
              <Link
                to={`/chat/${encodeURIComponent(agent.id)}`}
                className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm"
              >
                会话列表
              </Link>
            </div>
          </div>
        ))}
      </div>

      {!loading && agents.length === 0 && (
        <div className="rounded-xl border border-dashed border-[var(--border)] p-10 text-center text-sm text-[var(--muted)]">
          暂无 Agent。请先在官方 Console 创建，或切换到 Mock 模式。
        </div>
      )}
    </div>
  );
}
