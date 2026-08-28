import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { clearToken, getToken, me } from '@/api/auth';
import { isMockMode } from '@/lib/settings';

export function PrivateRoute({ children }: { children: React.ReactElement }) {
  const token = getToken();
  const mock = isMockMode();
  const [status, setStatus] = useState<'checking' | 'ok' | 'invalid'>(
    mock || token ? (mock ? 'ok' : 'checking') : 'invalid',
  );

  useEffect(() => {
    if (mock) {
      setStatus('ok');
      return;
    }
    if (!token) {
      setStatus('invalid');
      return;
    }
    let cancelled = false;
    me().then(
      () => {
        if (!cancelled) setStatus('ok');
      },
      () => {
        if (cancelled) return;
        clearToken();
        setStatus('invalid');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [token, mock]);

  if (status === 'invalid') return <Navigate to="/login" replace />;
  if (status === 'checking') {
    return (
      <div className="flex h-full items-center justify-center text-sm text-[var(--muted)]">
        验证登录…
      </div>
    );
  }
  return children;
}
