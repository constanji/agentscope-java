import { Archive, CalendarClock, Play, Plus, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import {
	javaAgentApi,
	javaDeploymentApi,
	javaEnvironmentApi,
	type Deployment,
	type JavaAgent,
	type TriggerType,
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

/** Java `/api/deployments` — create / run / pause / archive. */
export function SchedulePage() {
	const [items, setItems] = useState<Deployment[]>([]);
	const [agents, setAgents] = useState<JavaAgent[]>([]);
	const [envIds, setEnvIds] = useState<string[]>([]);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState('');
	const [showCreate, setShowCreate] = useState(false);
	const [form, setForm] = useState<{
		name: string;
		agentId: string;
		environmentId: string;
		triggerType: TriggerType;
		cronExpression: string;
	}>({
		name: '',
		agentId: '',
		environmentId: '',
		triggerType: 'manual',
		cronExpression: '0 9 * * *',
	});

	const load = useCallback(async () => {
		setLoading(true);
		setError('');
		try {
			const [list, agentList, envs] = await Promise.all([
				javaDeploymentApi.list(),
				javaAgentApi.list().catch(() => [] as JavaAgent[]),
				javaEnvironmentApi.list().catch(() => []),
			]);
			setItems(list.filter((d) => !d.archivedAt));
			setAgents(agentList);
			setEnvIds(envs.map((e) => e.id));
			setForm((f) => ({
				...f,
				agentId: f.agentId || agentList[0]?.id || '',
				environmentId: f.environmentId || envs[0]?.id || '',
			}));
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

	const run = async (id: string) => {
		try {
			await javaDeploymentApi.run(id);
			toast.success('已触发运行');
			await load();
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		}
	};

	const togglePause = async (d: Deployment) => {
		try {
			if (d.enabled) await javaDeploymentApi.pause(d.id);
			else await javaDeploymentApi.unpause(d.id);
			await load();
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		}
	};

	const archive = async (id: string) => {
		try {
			await javaDeploymentApi.archive(id);
			toast.success('已归档');
			await load();
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		}
	};

	const create = async () => {
		if (!form.name.trim() || !form.agentId) {
			toast.error('请填写名称并选择 Agent');
			return;
		}
		try {
			await javaDeploymentApi.create({
				name: form.name.trim(),
				agentId: form.agentId,
				environmentId: form.environmentId || undefined,
				triggerType: form.triggerType,
				cronExpression:
					form.triggerType === 'cron' ? form.cronExpression.trim() : undefined,
			});
			setShowCreate(false);
			setForm((f) => ({ ...f, name: '' }));
			toast.success('Deployment 已创建');
			await load();
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		}
	};

	return (
		<main className="flex h-full flex-col gap-4 overflow-auto p-6">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 className="text-xl font-semibold">定时计划</h1>
					<p className="mt-1 text-sm text-muted-foreground">
						对接 Java `/api/deployments`（cron / webhook / manual），非 Python
						`/api/schedules`。
					</p>
				</div>
				<div className="flex gap-2">
					<Button
						variant="outline"
						size="sm"
						onClick={() => setShowCreate((v) => !v)}
					>
						<Plus />
						创建
					</Button>
					<Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
						<RefreshCw className={loading ? 'animate-spin' : undefined} />
						刷新
					</Button>
				</div>
			</div>
			{loading ? <p className="text-sm text-muted-foreground">加载中…</p> : null}
			{error ? <p className="text-sm text-destructive">{error}</p> : null}

			{showCreate ? (
				<div className="grid gap-2 rounded-xl border bg-card p-4 sm:grid-cols-2">
					<Input
						placeholder="名称"
						value={form.name}
						onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
					/>
					<Select
						value={form.agentId}
						onValueChange={(agentId) => setForm((f) => ({ ...f, agentId }))}
					>
						<SelectTrigger>
							<SelectValue placeholder="Agent" />
						</SelectTrigger>
						<SelectContent>
							{agents.map((a) => (
								<SelectItem key={a.id} value={a.id}>
									{a.name}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					<Select
						value={form.environmentId}
						onValueChange={(environmentId) =>
							setForm((f) => ({ ...f, environmentId }))
						}
					>
						<SelectTrigger>
							<SelectValue placeholder="Environment" />
						</SelectTrigger>
						<SelectContent>
							{envIds.map((id) => (
								<SelectItem key={id} value={id}>
									{id}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					<Select
						value={form.triggerType}
						onValueChange={(triggerType) =>
							setForm((f) => ({
								...f,
								triggerType: triggerType as TriggerType,
							}))
						}
					>
						<SelectTrigger>
							<SelectValue placeholder="触发类型" />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="manual">manual</SelectItem>
							<SelectItem value="cron">cron</SelectItem>
							<SelectItem value="webhook">webhook</SelectItem>
						</SelectContent>
					</Select>
					{form.triggerType === 'cron' ? (
						<Input
							className="sm:col-span-2"
							placeholder="cron 表达式"
							value={form.cronExpression}
							onChange={(e) =>
								setForm((f) => ({ ...f, cronExpression: e.target.value }))
							}
						/>
					) : null}
					<Button className="sm:col-span-2" size="sm" onClick={() => void create()}>
						提交创建
					</Button>
				</div>
			) : null}

			<div className="grid gap-3">
				{items.map((d) => (
					<div
						key={d.id}
						className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4"
					>
						<div className="flex min-w-0 items-start gap-3">
							<span className="flex size-10 items-center justify-center rounded-lg bg-muted">
								<CalendarClock className="size-5" />
							</span>
							<div>
								<div className="flex flex-wrap items-center gap-2">
									<h2 className="font-medium">{d.name}</h2>
									<Badge variant="outline">{d.triggerType}</Badge>
									{d.enabled ? (
										<Badge>启用</Badge>
									) : (
										<Badge variant="secondary">暂停</Badge>
									)}
									{d.lastStatus ? (
										<Badge variant="outline">{d.lastStatus}</Badge>
									) : null}
								</div>
								<p className="mt-1 text-sm text-muted-foreground">
									Agent：{d.agentId} · Env：{d.environmentId}
									{d.cronExpression ? ` · ${d.cronExpression}` : ''}
								</p>
								{d.lastRunAt ? (
									<p className="mt-1 text-xs text-muted-foreground">
										上次运行：{new Date(d.lastRunAt).toLocaleString()}
									</p>
								) : null}
							</div>
						</div>
						<div className="flex flex-wrap gap-2">
							<Button size="sm" variant="outline" onClick={() => void togglePause(d)}>
								{d.enabled ? '暂停' : '恢复'}
							</Button>
							<Button size="sm" onClick={() => void run(d.id)}>
								<Play />
								运行
							</Button>
							<Button
								size="sm"
								variant="ghost"
								onClick={() => void archive(d.id)}
							>
								<Archive />
								归档
							</Button>
						</div>
					</div>
				))}
				{!loading && !error && items.length === 0 ? (
					<div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
						暂无 Deployment。可点击「创建」，或在官方 Console 配置后刷新。
					</div>
				) : null}
			</div>
		</main>
	);
}
