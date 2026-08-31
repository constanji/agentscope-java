import { KeyRound, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import {
	ApiError,
	CREDENTIAL_TYPES,
	endpointsVaultApi,
	javaCredentialApi,
	javaModelApi,
	type CredentialSummary,
	type CredentialType,
	type ModelCatalogResponse,
} from '@web/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select';
import { formatApiErrorForAlert } from '@/lib/api-error';

/** Statuses that mean "endpoint API not deployed yet" rather than a real failure. */
const MISSING_API_STATUSES = [404, 405, 501];

function isMissingApi(err: unknown): boolean {
	return err instanceof ApiError && MISSING_API_STATUSES.includes(err.status);
}

const TYPE_LABELS: Record<CredentialType, string> = {
	dashscope: '百炼 DashScope',
	openai_compatible: 'OpenAI 兼容',
};

function typeLabel(type: string): string {
	return TYPE_LABELS[type as CredentialType] ?? type;
}

type Backend = 'credentials' | 'vault';

export function CredentialPage() {
	const [backend, setBackend] = useState<Backend>('credentials');
	const [items, setItems] = useState<CredentialSummary[]>([]);
	const [selectedId, setSelectedId] = useState('');
	const [loading, setLoading] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState('');

	const [models, setModels] = useState<ModelCatalogResponse | null>(null);
	const [modelsLoading, setModelsLoading] = useState(false);

	const [form, setForm] = useState<{
		type: CredentialType;
		label: string;
		secret: string;
		baseUrl: string;
	}>({ type: 'dashscope', label: '', secret: '', baseUrl: '' });

	const load = useCallback(async () => {
		setLoading(true);
		setError('');
		try {
			let list: CredentialSummary[];
			try {
				list = await javaCredentialApi.list();
				setBackend('credentials');
			} catch (e) {
				if (!isMissingApi(e)) throw e;
				list = await endpointsVaultApi.list();
				setBackend('vault');
			}
			setItems(list);
			setSelectedId((cur) =>
				cur && list.some((c) => c.id === cur) ? cur : (list[0]?.id ?? ''),
			);
		} catch (e) {
			setError(formatApiErrorForAlert(e));
			setItems([]);
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void load();
	}, [load]);

	useEffect(() => {
		setModels(null);
	}, [selectedId]);

	const create = async () => {
		if (!form.label.trim() || !form.secret.trim()) {
			toast.error('请填写名称与密钥');
			return;
		}
		if (form.type === 'openai_compatible' && !form.baseUrl.trim()) {
			toast.error('OpenAI 兼容端点需要 Base URL');
			return;
		}
		setSaving(true);
		try {
			const body = {
				type: form.type,
				label: form.label.trim(),
				secret: form.secret,
				baseUrl: form.baseUrl.trim() || undefined,
			};
			const created =
				backend === 'credentials'
					? await javaCredentialApi.create(body)
					: await endpointsVaultApi.add(body);
			setForm({ type: form.type, label: '', secret: '', baseUrl: '' });
			toast.success('端点已创建');
			await load();
			setSelectedId(created.id);
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setSaving(false);
		}
	};

	const remove = async (id: string) => {
		try {
			if (backend === 'credentials') await javaCredentialApi.delete(id);
			else await endpointsVaultApi.remove(id);
			toast.success('端点已删除');
			await load();
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		}
	};

	const validate = async (id: string) => {
		try {
			const result = await javaCredentialApi.validate(id);
			if (result.ok) toast.success(result.message || '端点可用');
			else toast.error(result.message || '端点不可用');
		} catch (e) {
			toast.error(
				isMissingApi(e) ? '当前服务未提供端点校验 API' : formatApiErrorForAlert(e),
			);
		}
	};

	const loadModels = async () => {
		if (!selectedId) return;
		setModelsLoading(true);
		try {
			setModels(await javaModelApi.list(selectedId));
		} catch (e) {
			setModels(null);
			toast.error(
				isMissingApi(e) ? '当前服务未提供模型目录 API' : formatApiErrorForAlert(e),
			);
		} finally {
			setModelsLoading(false);
		}
	};

	return (
		<main className="flex h-full flex-col gap-4 overflow-auto p-6">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 className="text-xl font-semibold">端点</h1>
					<p className="mt-1 text-sm text-muted-foreground">
						配置模型服务端点与密钥，供 Agent 通过 credentialId 引用。
						{backend === 'vault' ? '（当前服务尚无端点 API，暂存于 Vault）' : ''}
					</p>
				</div>
				<Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
					<RefreshCw className={loading ? 'animate-spin' : undefined} />
					刷新
				</Button>
			</div>

			{error ? <p className="text-sm text-destructive">{error}</p> : null}

			<section className="grid gap-2 rounded-xl border bg-card p-4 sm:grid-cols-2">
				<Select
					value={form.type}
					onValueChange={(type) =>
						setForm((f) => ({ ...f, type: type as CredentialType }))
					}
				>
					<SelectTrigger>
						<SelectValue placeholder="端点类型" />
					</SelectTrigger>
					<SelectContent>
						{CREDENTIAL_TYPES.map((type) => (
							<SelectItem key={type} value={type}>
								{TYPE_LABELS[type]}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				<Input
					placeholder="名称，如 生产 DashScope"
					value={form.label}
					onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
				/>
				<Input
					type="password"
					placeholder="API Key"
					value={form.secret}
					onChange={(e) => setForm((f) => ({ ...f, secret: e.target.value }))}
				/>
				{form.type === 'openai_compatible' ? (
					<Input
						placeholder="Base URL，如 https://api.example.com/v1"
						value={form.baseUrl}
						onChange={(e) => setForm((f) => ({ ...f, baseUrl: e.target.value }))}
					/>
				) : (
					<div className="flex items-center text-xs text-muted-foreground">
						DashScope 使用平台默认地址，无需填写 Base URL。
					</div>
				)}
				<Button
					className="sm:col-span-2"
					size="sm"
					disabled={saving}
					onClick={() => void create()}
				>
					<Plus />
					添加端点
				</Button>
			</section>

			<section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
				{items.map((c) => (
					<div
						key={c.id}
						role="button"
						tabIndex={0}
						onClick={() => setSelectedId(c.id)}
						onKeyDown={(event) => {
							if (event.key === 'Enter' || event.key === ' ') setSelectedId(c.id);
						}}
						className={`rounded-xl border bg-card p-4 text-left transition-colors ${
							selectedId === c.id ? 'border-primary bg-accent' : 'hover:bg-muted/50'
						}`}
					>
						<div className="flex items-start gap-3">
							<span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted">
								<KeyRound className="size-5" />
							</span>
							<div className="min-w-0 flex-1">
								<div className="flex flex-wrap items-center gap-2">
									<h2 className="truncate font-medium">{c.label}</h2>
									<Badge variant="outline">{typeLabel(c.type)}</Badge>
									{c.hasSecret ? <Badge variant="secondary">已配置密钥</Badge> : null}
								</div>
								<p className="mt-1 truncate text-xs text-muted-foreground">
									{c.baseUrl || c.maskedSecret || c.id}
								</p>
							</div>
						</div>
						<div className="mt-3 flex justify-end gap-1">
							{backend === 'credentials' ? (
								<Button
									size="icon-sm"
									variant="ghost"
									aria-label="校验端点"
									onClick={(event) => {
										event.stopPropagation();
										void validate(c.id);
									}}
								>
									<ShieldCheck />
								</Button>
							) : null}
							<Button
								size="icon-sm"
								variant="ghost"
								aria-label="删除端点"
								onClick={(event) => {
									event.stopPropagation();
									void remove(c.id);
								}}
							>
								<Trash2 />
							</Button>
						</div>
					</div>
				))}
				{!loading && !error && items.length === 0 ? (
					<div className="col-span-full rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
						暂无端点，请在上方添加。
					</div>
				) : null}
			</section>

			<section className="space-y-3 rounded-xl border bg-card p-4">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<h2 className="text-sm font-medium">模型目录</h2>
					<Button
						size="sm"
						variant="outline"
						disabled={!selectedId || modelsLoading}
						onClick={() => void loadModels()}
					>
						<RefreshCw className={modelsLoading ? 'animate-spin' : undefined} />
						加载模型
					</Button>
				</div>
				{!selectedId ? (
					<p className="text-sm text-muted-foreground">选择端点后将加载模型目录</p>
				) : !models ? (
					<p className="text-sm text-muted-foreground">
						已选择端点，点击「加载模型」拉取该端点可用的模型。
					</p>
				) : (
					<div className="space-y-2">
						<div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
							<Badge variant="outline">{models.provider}</Badge>
							<span>来源：{models.source}</span>
							{models.warning ? (
								<span className="text-destructive">{models.warning}</span>
							) : null}
						</div>
						<div className="flex flex-wrap gap-2">
							{models.models.map((m) => (
								<Badge key={m.id} variant="secondary">
									{m.name || m.id}
								</Badge>
							))}
							{models.models.length === 0 ? (
								<p className="text-sm text-muted-foreground">该端点未返回模型。</p>
							) : null}
						</div>
					</div>
				)}
			</section>
		</main>
	);
}
