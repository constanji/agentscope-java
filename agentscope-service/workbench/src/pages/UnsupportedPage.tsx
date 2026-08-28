export function UnsupportedPage({
  title,
  detail,
}: {
  title: string;
  detail?: string;
}) {
  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="max-w-md rounded-2xl border border-dashed border-[var(--border)] bg-[var(--card)] p-8 text-center">
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="mt-2 text-sm text-[var(--muted)]">
          {detail ||
            'Java Service 阶段 A 暂未支持此能力。不会发送 Python 专用请求，也不会伪造成功状态。'}
        </p>
      </div>
    </div>
  );
}
