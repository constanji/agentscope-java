import { CheckCircle2, Database, Loader2, Moon, RefreshCw, Server, Sun } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import {
	clearToken,
	configureJavaAuth,
	getToken,
	me,
} from '@web/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
	applyTheme,
	configureClientApi,
	isMockMode,
	loadSettings,
	resetMockData,
	resolveApiFetchBase,
	saveSettings,
	type ClientSettings,
	type DataMode,
	type ThemeMode,
} from '@/config/client';

const modeOptions: Array<{
	value: DataMode;
	title: string;
	detail: string;
	icon: typeof Server;
}> = [
	{
		value: 'mock',
		title: 'Mock 演示',
		detail: '使用 Java DTO 固定种子数据，无需启动后端。',
		icon: Database,
	},
	{
		value: 'api',
		title: '真实 API',
		detail: '连接 AgentScope Java Gateway（JWT）。',
		icon: Server,
	},
];
const themeOptions: Array<{ value: ThemeMode; title: string }> = [
	{ value: 'light', title: '浅色' },
	{ value: 'dark', title: '深色' },
	{ value: 'system', title: '跟随系统' },
];

export function SettingsPage() {
	const [settings, setSettings] = useState<ClientSettings>(loadSettings);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState('');
	const update = <K extends keyof ClientSettings>(key: K, value: ClientSettings[K]) =>
		setSettings((current) => ({ ...current, [key]: value }));

	const save = async () => {
		setError('');
		setSaving(true);
		try {
			if (settings.dataMode === 'api') {
				if (!settings.serverUrl.trim()) throw new Error('请填写 Gateway 地址。');
				if (isMockMode()) {
					const { mockWorker } = await import('@/mocks/browser');
					mockWorker.stop();
				}
				const base = settings.serverUrl.trim().replace(/\/+$/, '');
				const fetchBase = resolveApiFetchBase(base);
				// Persist API mode first so /login does not bounce back to Mock.
				saveSettings({ ...settings, serverUrl: base });
				configureClientApi();
				configureJavaAuth({ clientName: 'client-2' });
				if (!getToken()) {
					window.location.assign('/login');
					return;
				}
				await me({ baseUrl: fetchBase });
			}
			saveSettings(settings);
			configureClientApi();
			applyTheme(settings.theme);
			window.location.assign('/');
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : '连接检查失败，请确认服务地址。');
			if (isMockMode()) {
				const { mockWorker } = await import('@/mocks/browser');
				await mockWorker.start({ onUnhandledRequest: 'bypass', quiet: true });
			}
		} finally {
			setSaving(false);
		}
	};

	return (
		<main className="h-full overflow-y-auto bg-background p-4 pt-14 md:p-8">
			<div className="mx-auto max-w-3xl">
				<header className="mb-7">
					<h1 className="text-2xl font-semibold">设置</h1>
					<p className="mt-1 text-sm text-muted-foreground">
						管理本客户端的数据源、Java Gateway 连接和显示主题。
					</p>
				</header>
				<div className="space-y-8">
					<section>
						<h2 className="mb-3 text-sm font-semibold">数据源</h2>
						<div className="grid gap-3 sm:grid-cols-2">
							{modeOptions.map(({ value, title, detail, icon: Icon }) => (
								<button
									key={value}
									type="button"
									onClick={() => update('dataMode', value)}
									className={`flex items-start gap-3 rounded-md border p-4 text-left transition-colors ${
										settings.dataMode === value
											? 'border-foreground bg-muted'
											: 'bg-card hover:bg-muted/60'
									}`}
								>
									<Icon className="mt-0.5 size-4" />
									<span className="flex-1">
										<span className="block text-sm font-medium">{title}</span>
										<span className="mt-1 block text-xs text-muted-foreground">
											{detail}
										</span>
									</span>
									{settings.dataMode === value && <CheckCircle2 className="size-4" />}
								</button>
							))}
						</div>
					</section>
					{settings.dataMode === 'api' && (
						<section className="space-y-4 border-t pt-6">
							<div>
								<h2 className="text-sm font-semibold">Java Gateway</h2>
								<p className="mt-1 text-xs text-muted-foreground">
									保存前会请求 GET /api/auth/me（Bearer JWT）验证服务。认证仅使用
									JWT，不再依赖 Python 用户头。
								</p>
							</div>
							<label className="block space-y-1.5">
								<span className="text-sm">服务地址</span>
								<Input
									type="url"
									value={settings.serverUrl}
									onChange={(event) => update('serverUrl', event.target.value)}
									placeholder="http://127.0.0.1:8080"
								/>
							</label>
							<Button
								variant="outline"
								onClick={() => {
									clearToken();
									window.location.assign('/login');
								}}
							>
								重新登录
							</Button>
						</section>
					)}
					<section className="border-t pt-6">
						<h2 className="mb-3 text-sm font-semibold">主题</h2>
						<div className="inline-flex rounded-md bg-muted p-1">
							{themeOptions.map(({ value, title }) => (
								<button
									key={value}
									type="button"
									onClick={() => {
										const next = { ...settings, theme: value };
										setSettings(next);
										saveSettings(next);
										applyTheme(value);
									}}
									className={`flex h-8 items-center gap-2 rounded-sm px-3 text-sm ${
										settings.theme === value
											? 'bg-background shadow-sm'
											: 'text-muted-foreground'
									}`}
								>
									{value === 'dark' ? (
										<Moon className="size-3.5" />
									) : (
										<Sun className="size-3.5" />
									)}
									{title}
								</button>
							))}
						</div>
					</section>
					<section className="border-t pt-6">
						<h2 className="mb-3 text-sm font-semibold">聊天</h2>
						<label className="flex items-start justify-between gap-4 rounded-md border p-4">
							<span>
								<span className="block text-sm font-medium">
									发送消息自动滚动到底部
								</span>
								<span className="mt-1 block text-xs text-muted-foreground">
									关闭后浏览历史时不会被新输出拽走，底部会出现「有新输出」提示。
								</span>
							</span>
							<button
								type="button"
								role="switch"
								aria-checked={settings.autoScrollOnSend}
								onClick={() => {
									const next = {
										...settings,
										autoScrollOnSend: !settings.autoScrollOnSend,
									};
									setSettings(next);
									saveSettings(next);
								}}
								className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
									settings.autoScrollOnSend
										? 'bg-foreground'
										: 'bg-muted-foreground/30'
								}`}
							>
								<span
									className={`mt-0.5 size-4 rounded-full bg-background transition-transform ${
										settings.autoScrollOnSend
											? 'translate-x-4'
											: 'translate-x-0.5'
									}`}
								/>
							</button>
						</label>
					</section>
					{settings.dataMode === 'mock' && (
						<section className="flex flex-col gap-3 border-t pt-6 sm:flex-row sm:items-center sm:justify-between">
							<div>
								<h2 className="text-sm font-semibold">演示数据</h2>
								<p className="mt-1 text-xs text-muted-foreground">
									清理 Session、事件游标和复制数据。
								</p>
							</div>
							<Button
								variant="outline"
								onClick={() => {
									resetMockData();
									toast.success('演示数据已重置');
									window.location.reload();
								}}
							>
								<RefreshCw />
								重置演示数据
							</Button>
						</section>
					)}
					{error && (
						<p
							role="alert"
							className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
						>
							{error}
						</p>
					)}
					<div className="flex justify-end border-t pt-6">
						<Button onClick={() => void save()} disabled={saving}>
							{saving && <Loader2 className="animate-spin" />}
							{saving ? '正在验证...' : '保存并重载'}
						</Button>
					</div>
				</div>
			</div>
		</main>
	);
}
