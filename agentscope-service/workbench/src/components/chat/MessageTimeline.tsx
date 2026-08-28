import { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import type { ContentBlock, TimelineMessage } from '@/chat/sessionEvents';
import { cn } from '@/lib/cn';

function ThinkingBlock({ text }: { text: string }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/60">
      <button
        type="button"
        className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-[var(--muted)]"
        onClick={() => setOpen((v) => !v)}
      >
        <span>思考</span>
        <span>{open ? '收起' : '展开'}</span>
      </button>
      {open && (
        <pre className="max-h-48 overflow-auto whitespace-pre-wrap border-t border-[var(--border)] px-3 py-2 text-xs text-[var(--muted)]">
          {text || '…'}
        </pre>
      )}
    </div>
  );
}

function ToolBlock({ block }: { block: Extract<ContentBlock, { kind: 'tool' }> }) {
  const [open, setOpen] = useState(block.state !== 'finished');
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--card)]">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="font-medium">
          工具 · {block.toolName}
          <span className="ml-2 text-xs font-normal text-[var(--muted)]">{block.state}</span>
        </span>
        <span className="text-xs text-[var(--muted)]">{open ? '收起' : '详情'}</span>
      </button>
      {open && (
        <div className="space-y-2 border-t border-[var(--border)] px-3 py-2 text-xs">
          {block.input && (
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap text-[var(--muted)]">{block.input}</pre>
          )}
          {block.result != null && (
            <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded bg-[var(--bg)] p-2">
              {block.result}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

function Blocks({ blocks }: { blocks: ContentBlock[] }) {
  return (
    <div className="flex flex-col gap-2">
      {blocks.map((block) => {
        if (block.kind === 'thinking') return <ThinkingBlock key={block.id} text={block.text} />;
        if (block.kind === 'tool') return <ToolBlock key={block.id} block={block} />;
        return (
          <div key={block.id} className="prose prose-sm max-w-none dark:prose-invert">
            <ReactMarkdown>{block.text || (blocks.length === 1 ? '…' : '')}</ReactMarkdown>
          </div>
        );
      })}
    </div>
  );
}

export function MessageBubble({ message }: { message: TimelineMessage }) {
  const align = message.role === 'user' ? 'items-end' : 'items-start';
  const bubble =
    message.role === 'user'
      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
      : message.role === 'error'
        ? 'border border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200'
        : 'border border-[var(--border)] bg-[var(--card)]';

  const emptyAssistant = useMemo(
    () => message.role === 'assistant' && message.pending && message.blocks.length === 0,
    [message],
  );

  return (
    <div className={cn('flex w-full flex-col gap-1', align)}>
      <div className="text-[11px] uppercase tracking-wide text-[var(--muted)]">
        {message.role}
        {message.pending ? ' · 运行中' : ''}
      </div>
      <div className={cn('max-w-[min(720px,92%)] rounded-xl px-4 py-3 text-sm shadow-sm', bubble)}>
        {emptyAssistant ? (
          <div className="text-[var(--muted)]">正在生成…</div>
        ) : (
          <Blocks blocks={message.blocks} />
        )}
      </div>
    </div>
  );
}

export function MessageTimeline({
  messages,
  loading,
}: {
  messages: TimelineMessage[];
  loading?: boolean;
}) {
  if (loading) {
    return <div className="py-16 text-center text-sm text-[var(--muted)]">加载会话…</div>;
  }
  if (messages.length === 0) {
    return (
      <div className="py-16 text-center text-sm text-[var(--muted)]">
        发送第一条消息，开始与 Agent 对话
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {messages.map((m) => (
        <MessageBubble key={m.id} message={m} />
      ))}
    </div>
  );
}
