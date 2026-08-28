import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getAgent, type AgentDefinition } from '@/api/agents';
import { getEnvironment } from '@/api/environments';
import { createManagedSession } from '@/api/managedSessions';
import { ensureDefaultEnvironment } from '@/api/environments';
import { ChatViewport } from '@/components/chat/ChatViewport';
import { useSessions } from '@/hooks/useSessions';

export function ChatPage() {
  const { agentId, sessionId } = useParams<{ agentId?: string; sessionId?: string }>();
  const navigate = useNavigate();
  const { sessions, loading, error, refetch, remove } = useSessions(agentId ?? null);
  const [agent, setAgent] = useState<AgentDefinition | null>(null);
  const [envLabel, setEnvLabel] = useState<string | undefined>();
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!agentId) return;
    void getAgent(agentId)
      .then(setAgent)
      .catch(() => setAgent(null));
  }, [agentId]);

  useEffect(() => {
    if (!sessionId) {
      setEnvLabel(undefined);
      return;
    }
    const item = sessions.find((s) => s.session.id === sessionId);
    const environmentId = item?.session.environmentId;
    if (!environmentId) return;
    void getEnvironment(environmentId)
      .then((env) => setEnvLabel(`${env.name} (${env.type})`))
      .catch(() => setEnvLabel(environmentId));
  }, [sessionId, sessions]);

  async function createSession() {
    if (!agentId) return;
    setCreating(true);
    try {
      let environmentId = agent?.defaultEnvironmentId || undefined;
      if (!environmentId) {
        environmentId = (await ensureDefaultEnvironment()).id;
      }
      const session = await createManagedSession({ agent: agentId, environmentId });
      await refetch();
      navigate(`/chat/${encodeURIComponent(agentId)}/${encodeURIComponent(session.id)}`);
    } finally {
      setCreating(false);
    }
  }

  if (!agentId) {
    return (
      <div className="p-6 text-sm text-[var(--muted)]">
        请先从 <Link to="/agents">Agents</Link> 选择一个 Agent。
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-64 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--card)]">
        <div className="border-b border-[var(--border)] px-3 py-3">
          <div className="text-sm font-semibold">{agent?.name || agentId}</div>
          <button
            type="button"
            disabled={creating}
            onClick={() => void createSession()}
            className="mt-2 w-full rounded-lg bg-[var(--accent)] px-2 py-1.5 text-xs font-medium text-[var(--accent-fg)] disabled:opacity-50"
          >
            {creating ? '创建中…' : '新建会话'}
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {loading && <div className="px-2 text-xs text-[var(--muted)]">加载会话…</div>}
          {error && <div className="px-2 text-xs text-[var(--danger)]">{error.message}</div>}
          {sessions.map((item) => (
            <div
              key={item.session.id}
              className={`mb-1 rounded-lg px-2 py-2 text-sm ${
                item.session.id === sessionId ? 'bg-[var(--bg)]' : 'hover:bg-[var(--bg)]'
              }`}
            >
              <Link
                to={`/chat/${encodeURIComponent(agentId)}/${encodeURIComponent(item.session.id)}`}
                className="block"
              >
                <div className="truncate font-medium">{item.title}</div>
                <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                  {item.session.status} · {new Date(item.session.updatedAt).toLocaleString()}
                </div>
              </Link>
              <button
                type="button"
                className="mt-1 text-[11px] text-[var(--danger)]"
                onClick={() => void remove(item.session.id)}
              >
                删除
              </button>
            </div>
          ))}
          {!loading && sessions.length === 0 && (
            <div className="px-2 py-6 text-xs text-[var(--muted)]">暂无会话</div>
          )}
        </div>
      </aside>

      <section className="min-w-0 flex-1">
        {sessionId ? (
          <ChatViewport
            sessionId={sessionId}
            agentName={agent?.name}
            environmentLabel={envLabel}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-[var(--muted)]">
            <p>选择左侧会话，或新建一个会话开始聊天。</p>
            <button
              type="button"
              disabled={creating}
              onClick={() => void createSession()}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-[var(--accent-fg)]"
            >
              新建会话
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
