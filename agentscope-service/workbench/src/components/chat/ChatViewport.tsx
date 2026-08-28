import { useState } from 'react';
import { ConfirmCard } from '@/components/chat/ConfirmCard';
import { ChatComposer } from '@/components/chat/ChatComposer';
import { MessageTimeline } from '@/components/chat/MessageTimeline';
import { useWorkbenchMessages } from '@/hooks/useWorkbenchMessages';
import { cn } from '@/lib/cn';

export function ChatViewport({
  sessionId,
  agentName,
  environmentLabel,
}: {
  sessionId: string;
  agentName?: string;
  environmentLabel?: string;
}) {
  const {
    messages,
    pendingConfirmation,
    phase,
    loading,
    error,
    connectionState,
    reconnectCount,
    lastEventType,
    send,
    confirm,
    abort,
  } = useWorkbenchMessages(sessionId);
  const [hitlBusy, setHitlBusy] = useState(false);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--card)] px-4 py-2 text-xs text-[var(--muted)]">
        <span className="rounded bg-[var(--bg)] px-2 py-1 font-mono">{sessionId}</span>
        {agentName && <span>Agent · {agentName}</span>}
        {environmentLabel && <span>Env · {environmentLabel}</span>}
        <span className="ml-auto">
          {connectionState}
          {reconnectCount > 0 ? ` · 重连 ${reconnectCount}` : ''}
          {lastEventType ? ` · ${lastEventType}` : ''}
        </span>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6">
        <MessageTimeline messages={messages} loading={loading} />
      </div>

      {error && (
        <div className={cn('border-t border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700')}>
          {error.message}
        </div>
      )}

      {pendingConfirmation && (
        <div className="border-t border-[var(--border)] px-4 py-3">
          <ConfirmCard
            pending={pendingConfirmation}
            busy={hitlBusy}
            onAllow={() => {
              setHitlBusy(true);
              void confirm(true).finally(() => setHitlBusy(false));
            }}
            onDeny={() => {
              setHitlBusy(true);
              void confirm(false, '用户拒绝执行该操作').finally(() => setHitlBusy(false));
            }}
          />
        </div>
      )}

      <ChatComposer
        phase={phase}
        connectionState={connectionState}
        disabled={Boolean(pendingConfirmation)}
        onSend={send}
        onStop={abort}
      />
    </div>
  );
}
