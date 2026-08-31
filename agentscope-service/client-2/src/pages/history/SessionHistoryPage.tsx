import { Archive, History, RefreshCw, RotateCcw, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { javaSessionApi, type ManagedSession } from '@web/api';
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
import { useAgents } from '@/hooks/useAgents';
import { formatApiErrorForAlert } from '@/lib/api-error';
import { notifySessionsTouched } from '@/lib/sessionsSync';

type StatusFilter = 'active' | 'archived' | 'all';

/**
 * Real Session history list (metadata cards).
 * Archived sessions open in chat as read-only replay.
 * Mock lifecycle samples stay on `/history/components`.
 */
export function SessionHistoryPage() {
	const navigate = useNavigate();
	const { agents } = useAgents('all');
	const [items, setItems] = useState<ManagedSession[]>([]);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState('');
	const [query, setQuery] = useState('');
	const [status, setStatus] = useState<StatusFilter>('active');
	const [busyId, setBusyId] = useState('');

	const agentNameById = useMemo(() => {
		const map = new Map<string, string>();
		for (const item of agents) {
			map.set(item.agent.id, item.displayName);
		}
		return map;
	}, [agents]);

	const load = useCallback(async () => {
		setLoading(true);
		setError('');
		try {
			const list = await javaSessionApi.list(undefined, status);
			setItems(list);
		} catch (e) {
			setError(formatApiErrorForAlert(e));
			setItems([]);
		} finally {
			setLoading(false);
		}
	}, [status]);

	useEffect(() => {
		void load();
	}, [load]);

	const shown = useMemo(() => {
		const needle = query.trim().toLowerCase();
		if (!needle) return items;
		return items.filter((s) => {
			const agentName = agentNameById.get(s.agentId) ?? '';
			return [s.id, s.agentId, agentName, s.status, s.environmentId].some((f) =>
				f?.toLowerCase().includes(needle),
			);
		});
	}, [items, query, agentNameById]);

	const openSession = (s: ManagedSession) => {
		navigate(`/chat/${s.agentId}/${s.id}`);
	};

	const archive = async (s: ManagedSession) => {
		setBusyId(s.id);
		try {
			await javaSessionApi.archive(s.id);
			toast.success('已归档');
			notifySessionsTouched();
			await load();
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setBusyId('');
		}
	};

	const restore = async (s: ManagedSession) => {
		setBusyId(s.id);
		try {
			await javaSessionApi.restore(s.id);
			toast.success('已恢复');
			notifySessionsTouched();
			await load();
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setBusyId('');
		}
	};

	return (
		<main className="flex size-full min-w-0 flex-col overflow-hidden">
			<header className="border-b px-6 py-5">
				<div className="mx-auto flex max-w-6xl flex-wrap items-start justify-between gap-4">
					<div>
						<div className="flex items-center gap-2">
							<History className="size-5 text-primary" />
							<h1 className="text-xl font-semibold">历史会话</h1>
						</div>
						<p className="mt-1 text-sm text-muted-foreground">
							Session 元数据列表。归档会话可只读回放；完整摘要/分页仍为半成品。
						</p>
					</div>
					<Button
						variant="outline"
						size="sm"
						onClick={() => void load()}
						disabled={loading}
					>
						<RefreshCw className={loading ? 'animate-spin' : undefined} />
						刷新
					</Button>
				</div>
			</header>
			<section className="mx-auto w-full max-w-6xl flex-1 overflow-y-auto p-6">
				<div className="mb-5 flex flex-wrap items-center gap-3">
					<Select
						value={status}
						onValueChange={(v) => setStatus(v as StatusFilter)}
					>
						<SelectTrigger className="w-36">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="active">进行中</SelectItem>
							<SelectItem value="archived">已归档</SelectItem>
							<SelectItem value="all">全部</SelectItem>
						</SelectContent>
					</Select>
					<div className="relative min-w-[12rem] flex-1">
						<Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
						<Input
							className="pl-9"
							placeholder="搜索 session / agent / env"
							value={query}
							onChange={(e) => setQuery(e.target.value)}
						/>
					</div>
				</div>
				{loading ? (
					<p className="text-sm text-muted-foreground">加载中…</p>
				) : null}
				{error ? <p className="text-sm text-destructive">{error}</p> : null}
				{!loading && !error && shown.length === 0 ? (
					<div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
						暂无会话。在专家页开始任务后会出现在这里。
					</div>
				) : (
					<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
						{shown.map((s) => {
							const archived = Boolean(s.archivedAt) || s.status === 'archived';
							const agentLabel = agentNameById.get(s.agentId) ?? s.agentId;
							return (
								<div
									key={s.id}
									className="flex flex-col rounded-xl border bg-card p-4"
								>
									<button
										type="button"
										className="min-w-0 flex-1 text-left"
										onClick={() => openSession(s)}
									>
										<div className="flex flex-wrap items-center gap-2">
											<span className="truncate font-medium">{agentLabel}</span>
											<Badge variant={archived ? 'secondary' : 'outline'}>
												{archived ? '已归档·只读' : s.status}
											</Badge>
										</div>
										<p className="mt-2 truncate text-sm text-muted-foreground">
											{s.id}
										</p>
										<p className="mt-1 text-xs text-muted-foreground">
											Env：{s.environmentId} ·{' '}
											{new Date(s.updatedAt).toLocaleString()}
										</p>
									</button>
									<div className="mt-3 flex gap-2">
										{archived ? (
											<Button
												size="sm"
												variant="outline"
												disabled={busyId === s.id}
												onClick={() => void restore(s)}
											>
												<RotateCcw />
												恢复
											</Button>
										) : (
											<Button
												size="sm"
												variant="outline"
												disabled={busyId === s.id}
												onClick={() => void archive(s)}
											>
												<Archive />
												归档
											</Button>
										)}
									</div>
								</div>
							);
						})}
					</div>
				)}
			</section>
		</main>
	);
}
