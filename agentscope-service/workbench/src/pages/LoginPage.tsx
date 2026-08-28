import { FormEvent, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { getToken, login, saveToken } from '@/api/auth';
import { isMockMode, saveDataMode } from '@/lib/settings';

export function LoginPage() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('admin');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (isMockMode() || getToken()) {
    return <Navigate to="/agents" replace />;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      saveDataMode('api');
      const res = await login(username.trim(), password);
      saveToken(res.token);
      navigate('/agents', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-gradient-to-br from-slate-50 to-indigo-50 p-6 dark:from-slate-950 dark:to-indigo-950">
      <form
        onSubmit={onSubmit}
        className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--card)] p-8 shadow-xl"
      >
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-xl bg-[var(--accent)] text-lg text-[var(--accent-fg)]">
            A
          </div>
          <h1 className="text-xl font-bold">登录 AgentScope Service</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            使用 JWT（同域 /api）。默认种子账号 admin / admin。
          </p>
        </div>
        <label className="mb-1 block text-xs font-medium text-[var(--muted)]">用户名</label>
        <input
          className="mb-4 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
        />
        <label className="mb-1 block text-xs font-medium text-[var(--muted)]">密码</label>
        <input
          type="password"
          className="mb-4 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
        />
        {error && <div className="mb-3 text-sm text-[var(--danger)]">{error}</div>}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg bg-[var(--accent)] py-2.5 text-sm font-semibold text-[var(--accent-fg)] disabled:opacity-50"
        >
          {busy ? '登录中…' : '登录'}
        </button>
        <button
          type="button"
          className="mt-3 w-full rounded-lg border border-[var(--border)] py-2 text-sm text-[var(--muted)]"
          onClick={() => {
            saveDataMode('mock');
            saveToken('mock-token');
            navigate('/agents', { replace: true });
          }}
        >
          使用 Mock 演示（无需后端）
        </button>
      </form>
    </div>
  );
}
