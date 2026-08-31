import { ChevronDown, ChevronRight, Radio, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import {
	javaChannelApi,
	type ChannelDetail,
	type ChannelInfo,
	type ChannelTypeSpec,
} from '@web/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatApiErrorForAlert } from '@/lib/api-error';

/** Java `/api/channels` list + detail (not Python channel API). */
export function ChannelPage() {
	const [items, setItems] = useState<ChannelInfo[]>([]);
	const [types, setTypes] = useState<ChannelTypeSpec[]>([]);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState('');
	const [detailId, setDetailId] = useState<string | null>(null);
	const [detail, setDetail] = useState<ChannelDetail | null>(null);
	const [detailLoading, setDetailLoading] = useState(false);

	const load = useCallback(async () => {
		setLoading(true);
		setError('');
		try {
			const [list, typeList] = await Promise.all([
				javaChannelApi.list(),
				javaChannelApi.listTypes().catch(() => [] as ChannelTypeSpec[]),
			]);
			setItems(list);
			setTypes(typeList);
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

	const openDetail = async (channelId: string) => {
		if (detailId === channelId) {
			setDetailId(null);
			setDetail(null);
			return;
		}
		setDetailId(channelId);
		setDetailLoading(true);
		try {
			setDetail(await javaChannelApi.get(channelId));
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
			setDetail(null);
		} finally {
			setDetailLoading(false);
		}
	};

	const toggle = async (ch: ChannelInfo) => {
		try {
			if (ch.disabled) await javaChannelApi.enable(ch.channelId);
			else await javaChannelApi.disable(ch.channelId);
			await load();
			if (detailId === ch.channelId) {
				setDetail(await javaChannelApi.get(ch.channelId).catch(() => null));
			}
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		}
	};

	return (
		<main className="flex h-full flex-col gap-4 overflow-auto p-6">
			<div className="flex items-center justify-between gap-3">
				<div>
					<h1 className="text-xl font-semibold">频道</h1>
					<p className="mt-1 text-sm text-muted-foreground">
						半成品：列表与启停。创建 / 编辑 / 绑定请用官方 Console。企业微信 /
						钉钉 / 飞书接入一期不做。
					</p>
				</div>
				<Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
					<RefreshCw className={loading ? 'animate-spin' : undefined} />
					刷新
				</Button>
			</div>
			{loading ? <p className="text-sm text-muted-foreground">加载中…</p> : null}
			{error ? <p className="text-sm text-destructive">{error}</p> : null}
			{types.length > 0 ? (
				<p className="text-xs text-muted-foreground">
					支持类型：{types.map((t) => t.label || t.type).join('、')}
				</p>
			) : null}
			<div className="grid gap-3">
				{items.map((ch) => {
					const open = detailId === ch.channelId;
					return (
						<div key={ch.channelId} className="rounded-xl border bg-card">
							<div className="flex flex-wrap items-center justify-between gap-3 p-4">
								<button
									type="button"
									className="flex min-w-0 flex-1 items-start gap-3 text-left"
									onClick={() => void openDetail(ch.channelId)}
								>
									<span className="mt-1 text-muted-foreground">
										{open ? (
											<ChevronDown className="size-4" />
										) : (
											<ChevronRight className="size-4" />
										)}
									</span>
									<span className="flex size-10 items-center justify-center rounded-lg bg-muted">
										<Radio className="size-5" />
									</span>
									<div>
										<div className="flex flex-wrap items-center gap-2">
											<h2 className="font-medium">{ch.channelId}</h2>
											<Badge variant="outline">{ch.type || 'unknown'}</Badge>
											{ch.started ? (
												<Badge>运行中</Badge>
											) : (
												<Badge variant="secondary">已停止</Badge>
											)}
											{ch.disabled ? (
												<Badge variant="destructive">已禁用</Badge>
											) : null}
										</div>
										<p className="mt-1 text-sm text-muted-foreground">
											默认 Agent：{ch.defaultAgentId || '—'} · dmScope：
											{ch.dmScope || '—'}
										</p>
										{ch.lastError ? (
											<p className="mt-1 text-xs text-destructive">{ch.lastError}</p>
										) : null}
									</div>
								</button>
								<Button size="sm" variant="outline" onClick={() => void toggle(ch)}>
									{ch.disabled ? '启用' : '禁用'}
								</Button>
							</div>
							{open ? (
								<div className="border-t px-4 py-3 text-sm text-muted-foreground">
									{detailLoading ? (
										<p>加载详情…</p>
									) : detail ? (
										<div className="space-y-2">
											{detail.lastError ? (
												<p className="text-destructive">错误：{detail.lastError}</p>
											) : null}
											<p>
												绑定：
												{detail.bindings?.length
													? detail.bindings
															.map(
																(b) =>
																	`${b.agentId}${b.peer ? ` @ ${b.peer}` : ''}`,
															)
															.join('；')
													: '无'}
											</p>
											{detail.properties &&
											Object.keys(detail.properties).length > 0 ? (
												<pre className="overflow-auto rounded-lg bg-muted p-2 text-xs">
													{JSON.stringify(detail.properties, null, 2)}
												</pre>
											) : null}
										</div>
									) : (
										<p>无法加载详情</p>
									)}
								</div>
							) : null}
						</div>
					);
				})}
				{!loading && !error && items.length === 0 ? (
					<div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
						暂无频道。请在官方 Console 创建后刷新。
					</div>
				) : null}
			</div>
		</main>
	);
}
