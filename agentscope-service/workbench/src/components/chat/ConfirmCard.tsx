import type { PendingConfirmation } from '@/chat/sessionEvents';

export function ConfirmCard({
  pending,
  busy,
  onAllow,
  onDeny,
}: {
  pending: PendingConfirmation;
  busy?: boolean;
  onAllow: () => void;
  onDeny: () => void;
}) {
  return (
    <div
      className="mx-auto w-full max-w-xl rounded-xl border px-5 py-4 shadow-sm"
      style={{ background: 'var(--warn-bg)', borderColor: 'var(--warn-border)' }}
    >
      <div className="text-sm font-semibold">需要确认工具执行</div>
      <div className="mt-1 text-sm text-[var(--muted)]">
        工具 <code className="rounded bg-black/5 px-1">{pending.toolName}</code>
        <span className="mx-1">·</span>
        <code className="rounded bg-black/5 px-1 text-xs">{pending.toolUseId}</code>
      </div>
      {pending.input && (
        <pre className="mt-3 max-h-40 overflow-auto rounded-lg bg-black/5 p-3 text-xs">
          {JSON.stringify(pending.input, null, 2)}
        </pre>
      )}
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onAllow}
          className="rounded-lg bg-[var(--success)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          允许
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onDeny}
          className="rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-[var(--danger)] disabled:opacity-50"
        >
          拒绝
        </button>
      </div>
    </div>
  );
}
