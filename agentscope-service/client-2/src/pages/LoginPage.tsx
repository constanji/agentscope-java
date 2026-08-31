import { ChevronDown, Loader2 } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
	configureJavaAuth,
	getToken,
	login,
	me,
	saveToken,
} from '@web/api';
import {
	configureClientApi,
	isMockMode,
	loadSettings,
	resolveApiFetchBase,
	saveSettings,
} from '@/config/client';
import { LoginAuthLayout } from '@/pages/login/LoginAuthLayout';
import { LoginErrorMessage } from '@/pages/login/LoginErrorMessage';
import { LoginFloatField } from '@/pages/login/LoginFloatField';
import { LoginFooter } from '@/pages/login/LoginFooter';
import { cn } from '@/lib/utils';

export function LoginPage() {
	const navigate = useNavigate();
	const settings = loadSettings();
	const [serverUrl, setServerUrlInput] = useState(
		settings.serverUrl || 'http://127.0.0.1:8080',
	);
	const [username, setUsername] = useState('admin');
	const [password, setPassword] = useState('admin');
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [showAdvanced, setShowAdvanced] = useState(false);

	if (isMockMode() || getToken()) {
		return <Navigate to="/agents" replace />;
	}

	async function onSubmit(e: FormEvent) {
		e.preventDefault();
		setBusy(true);
		setError(null);
		try {
			const base = serverUrl.trim().replace(/\/+$/, '');
			const fetchBase = resolveApiFetchBase(base);
			saveSettings({
				...loadSettings(),
				dataMode: 'api',
				serverUrl: base,
			});
			configureClientApi();
			configureJavaAuth({ clientName: 'client-2' });
			const res = await login(username.trim(), password, { baseUrl: fetchBase });
			saveToken(res.token);
			await me({ baseUrl: fetchBase });
			navigate('/agents', { replace: true });
		} catch (err) {
			setError(err instanceof Error ? err.message : '登录失败');
		} finally {
			setBusy(false);
		}
	}

	function enterMock() {
		saveSettings({ ...loadSettings(), dataMode: 'mock' });
		configureClientApi();
		saveToken('mock-token');
		navigate('/agents', { replace: true });
	}

	return (
		<LoginAuthLayout header="欢迎" footer={<LoginFooter />}>
			{error ? <LoginErrorMessage>{error}</LoginErrorMessage> : null}

			<form className="space-y-4" method="POST" onSubmit={onSubmit} aria-label="登录表单">
				<LoginFloatField
					id="username"
					label="用户名"
					value={username}
					onChange={setUsername}
					autoComplete="username"
					required
				/>
				<LoginFloatField
					id="password"
					label="密码"
					type="password"
					value={password}
					onChange={setPassword}
					autoComplete="current-password"
					required
				/>

				<div>
					<button
						type="button"
						className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300"
						onClick={() => setShowAdvanced((v) => !v)}
						aria-expanded={showAdvanced}
					>
						高级 / 服务地址
						<ChevronDown
							className={cn(
								'size-3.5 transition-transform',
								showAdvanced && 'rotate-180',
							)}
						/>
					</button>
					{showAdvanced ? (
						<div className="mt-2">
							<LoginFloatField
								id="server-url"
								label="Service 地址"
								type="url"
								value={serverUrl}
								onChange={setServerUrlInput}
								autoComplete="url"
								required
							/>
						</div>
					) : null}
				</div>

				<button
					type="submit"
					disabled={busy}
					data-testid="login-button"
					className={cn(
						'mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-2xl',
						'bg-emerald-600 text-base font-semibold text-white',
						'transition-colors hover:bg-emerald-500',
						'disabled:pointer-events-none disabled:opacity-60',
					)}
				>
					{busy ? (
						<>
							<Loader2 className="size-4 animate-spin" />
							登录中…
						</>
					) : (
						'继续'
					)}
				</button>
			</form>

			<p className="mt-6 text-center text-sm font-light text-zinc-400">
				本地开发无需后端？{' '}
				<button
					type="button"
					onClick={enterMock}
					className="inline-flex p-1 font-medium text-emerald-400 transition-colors hover:text-emerald-300"
				>
					使用 Mock 演示
				</button>
			</p>
		</LoginAuthLayout>
	);
}
