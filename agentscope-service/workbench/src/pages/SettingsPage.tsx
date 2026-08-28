import { useState } from 'react';
import { loadDataMode, saveDataMode, type DataMode } from '@/lib/settings';
import { clearToken, saveToken } from '@/api/auth';

export function SettingsPage() {
  const [mode, setMode] = useState<DataMode>(loadDataMode());

  function apply(next: DataMode) {
    setMode(next);
    saveDataMode(next);
    if (next === 'mock') {
      saveToken('mock-token');
    } else {
      clearToken();
      window.location.assign('/login');
      return;
    }
    window.location.reload();
  }

  return (
    <div className="mx-auto max-w-xl p-6">
      <h1 className="text-xl font-bold">设置</h1>
      <p className="mt-1 text-sm text-[var(--muted)]">
        API 模式走同域 Gateway `/api` + JWT；不再使用 X-User-ID。
      </p>
      <div className="mt-6 space-y-3">
        {(
          [
            {
              value: 'mock' as const,
              title: 'Mock 演示',
              detail: 'MSW 拦截官方 Java DTO，无需启动后端。',
            },
            {
              value: 'api' as const,
              title: 'Java Service API',
              detail: 'Vite 将 /api 代理到 localhost:8080，需登录 JWT。',
            },
          ] as const
        ).map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => apply(item.value)}
            className={`w-full rounded-xl border p-4 text-left ${
              mode === item.value
                ? 'border-[var(--accent)] bg-[var(--accent)]/5'
                : 'border-[var(--border)] bg-[var(--card)]'
            }`}
          >
            <div className="font-semibold">{item.title}</div>
            <div className="mt-1 text-xs text-[var(--muted)]">{item.detail}</div>
          </button>
        ))}
      </div>
    </div>
  );
}
