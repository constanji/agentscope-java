import { NavLink, Outlet } from 'react-router-dom';
import { clearToken, getUsername } from '@/api/auth';
import { isMockMode } from '@/lib/settings';
import { cn } from '@/lib/cn';

const nav = [
  { to: '/agents', label: 'Agents' },
  { to: '/skill', label: 'Skill' },
  { to: '/mcp', label: 'MCP' },
  { to: '/knowledge', label: '知识库' },
  { to: '/credential', label: '凭证' },
  { to: '/channel', label: '渠道' },
  { to: '/schedule', label: '计划' },
  { to: '/settings', label: '设置' },
];

export function AppLayout() {
  const mock = isMockMode();
  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-56 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--card)]">
        <div className="border-b border-[var(--border)] px-4 py-4">
          <div className="text-sm font-bold">AgentScope Workbench</div>
          <div className="mt-1 flex items-center gap-2 text-xs text-[var(--muted)]">
            <span className={cn('size-2 rounded-full', mock ? 'bg-amber-500' : 'bg-emerald-500')} />
            {mock ? 'Mock' : 'API'} · {getUsername() || '未登录'}
          </div>
        </div>
        <nav className="flex flex-1 flex-col gap-0.5 p-2">
          {nav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  'rounded-lg px-3 py-2 text-sm',
                  isActive ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'hover:bg-[var(--bg)]',
                )
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <button
          type="button"
          className="m-2 rounded-lg border border-[var(--border)] px-3 py-2 text-left text-xs text-[var(--muted)] hover:bg-[var(--bg)]"
          onClick={() => {
            clearToken();
            window.location.assign('/login');
          }}
        >
          退出登录
        </button>
      </aside>
      <main className="min-w-0 flex-1">
        <Outlet />
      </main>
    </div>
  );
}
