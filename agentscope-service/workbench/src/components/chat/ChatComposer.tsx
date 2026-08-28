import { useEffect, useRef, useState } from 'react';
import type { ReplyPhase, StreamConnectionState } from '@/chat/sessionEvents';
import { cn } from '@/lib/cn';

export function ChatComposer({
  phase,
  connectionState,
  disabled,
  onSend,
  onStop,
}: {
  phase: ReplyPhase;
  connectionState: StreamConnectionState;
  disabled?: boolean;
  onSend: (text: string) => Promise<void> | void;
  onStop: () => Promise<void> | void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  const streaming = phase === 'streaming' || phase === 'interrupting';
  const canSend = !disabled && !busy && !streaming && text.trim().length > 0;

  async function submit() {
    if (!canSend) return;
    const value = text.trim();
    setBusy(true);
    try {
      await onSend(value);
      setText('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="border-t border-[var(--border)] bg-[var(--card)] px-4 py-3">
      {(connectionState === 'reconnecting' || connectionState === 'error') && (
        <div className="mb-2 text-xs text-amber-700 dark:text-amber-300">
          {connectionState === 'error' ? '事件流连接失败，正在重试…' : '事件流重连中，已显示内容不会清空'}
        </div>
      )}
      <div className="flex gap-2">
        <textarea
          ref={ref}
          rows={2}
          value={text}
          disabled={disabled || busy || streaming}
          placeholder={streaming ? 'Agent 运行中…' : '输入消息，Enter 发送，Shift+Enter 换行'}
          className="min-h-[48px] flex-1 resize-none rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
        />
        {streaming ? (
          <button
            type="button"
            disabled={phase === 'interrupting' || busy}
            onClick={() => void onStop()}
            className={cn(
              'rounded-xl px-4 text-sm font-semibold text-white',
              phase === 'interrupting' ? 'bg-slate-400' : 'bg-[var(--danger)]',
            )}
          >
            {phase === 'interrupting' ? '停止中…' : '停止'}
          </button>
        ) : (
          <button
            type="button"
            disabled={!canSend}
            onClick={() => void submit()}
            className="rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-fg)] disabled:opacity-40"
          >
            发送
          </button>
        )}
      </div>
    </div>
  );
}
