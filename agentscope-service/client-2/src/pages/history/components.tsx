import { Alert, Badge, Card, Space, Tag, Typography } from 'antd';
import { Blocks } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';

import type { ReplyPhase, StreamConnectionState } from '@/chat/replyVisualState';
import { MessageTimeline } from '@/components/chat/MessageTimeline';
import {
	MessageScroller,
	MessageScrollerContent,
	MessageScrollerProvider,
	MessageScrollerViewport,
} from '@/components/ui/message-scroller';
import { isMockMode } from '@/config/client';
import { cn } from '@/lib/utils';
import { uiStatePreviewSeeds } from '@/mocks/historyTasks';
import type { MockHistoryTask, MockTaskStatus } from '@/mocks/historyTasks';

const statusLabels: Record<MockTaskStatus, string> = {
	completed: '已完成',
	thinking: '思考中',
	generating: '生成中',
	'tool-running': '工具执行中',
	'awaiting-confirm': '等待权限',
	'awaiting-external': '等待外部执行',
	interrupted: '已中断',
	error: '执行失败',
	disconnected: '连接中断',
	timeout: '已超时',
	'empty-reply': '空正文等待',
	'multi-tool': '多工具并发',
	revision: '多版本回复',
};

const statusColors: Record<MockTaskStatus, string> = {
	completed: 'success',
	thinking: 'processing',
	generating: 'processing',
	'tool-running': 'processing',
	'awaiting-confirm': 'warning',
	'awaiting-external': 'warning',
	interrupted: 'default',
	error: 'error',
	disconnected: 'warning',
	timeout: 'error',
	'empty-reply': 'processing',
	'multi-tool': 'purple',
	revision: 'blue',
};

function previewRuntime(status: MockTaskStatus): {
	phase: ReplyPhase;
	connectionState: StreamConnectionState;
	reconnectCount: number;
} {
	if (status === 'disconnected') {
		return { phase: 'streaming', connectionState: 'reconnecting', reconnectCount: 2 };
	}
	if (
		status === 'thinking' ||
		status === 'generating' ||
		status === 'tool-running' ||
		status === 'empty-reply' ||
		status === 'awaiting-confirm' ||
		status === 'awaiting-external'
	) {
		return { phase: 'streaming', connectionState: 'connected', reconnectCount: 0 };
	}
	return { phase: 'idle', connectionState: 'connected', reconnectCount: 0 };
}

function SeedList({
	tasks,
	selectedId,
	onSelect,
}: {
	tasks: MockHistoryTask[];
	selectedId: string;
	onSelect: (id: string) => void;
}) {
	return (
		<div className="flex max-h-[min(70vh,720px)] flex-col gap-1 overflow-y-auto pr-1">
			{tasks.map((task) => {
				const active = task.id === selectedId;
				return (
					<button
						key={task.id}
						type="button"
						onClick={() => onSelect(task.id)}
						className={cn(
							'w-full rounded-lg border px-3 py-2.5 text-left transition-colors',
							active
								? 'border-primary bg-primary/5'
								: 'border-transparent bg-muted/40 hover:border-border hover:bg-muted/70',
						)}
					>
						<div className="flex items-start justify-between gap-2">
							<span className="min-w-0 truncate text-sm font-medium">{task.title}</span>
							<Badge status={statusColors[task.status] as never} />
						</div>
						<div className="mt-1 flex flex-wrap gap-1">
							<Tag className="m-0 text-[11px]">{statusLabels[task.status]}</Tag>
							<Tag className="m-0 text-[11px]">{task.category}</Tag>
						</div>
						<p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{task.description}</p>
					</button>
				);
			})}
		</div>
	);
}

export function HistoryComponentsPage() {
	const seeds = uiStatePreviewSeeds;
	const [selectedId, setSelectedId] = useState(
		() => seeds.find((item) => item.id === 'ui-confirm')?.id ?? seeds[0]?.id ?? '',
	);
	const task = useMemo(
		() => seeds.find((item) => item.id === selectedId) ?? seeds[0],
		[seeds, selectedId],
	);

	if (!isMockMode()) {
		return <Navigate to="/agents" replace />;
	}

	if (!task) return null;

	const runtime = previewRuntime(task.status);

	return (
		<main className="flex size-full min-w-0 flex-col overflow-hidden">
			<header className="border-b px-6 py-5">
				<div className="mx-auto max-w-6xl">
					<div className="flex items-center gap-2">
						<Blocks className="size-5 text-primary" />
						<Typography.Title level={3} className="!mb-0">
							对话前端组件展示
						</Typography.Title>
						<Tag color="gold">Mock</Tag>
					</div>
					<Typography.Text type="secondary">
						页内切换界面状态样本：权限卡、外部等待、中断、断线、空正文、思考/流式、工具运行与失败、多版本回复。不是业务示例。
					</Typography.Text>
				</div>
			</header>

			<section className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 gap-4 overflow-hidden p-6 lg:grid-cols-[280px_minmax(0,1fr)]">
				<Card
					size="small"
					title={`样本种子（${seeds.length}）`}
					className="min-h-0 overflow-hidden"
					styles={{ body: { padding: 8 } }}
				>
					<SeedList tasks={seeds} selectedId={task.id} onSelect={setSelectedId} />
				</Card>

				<div className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto">
					<Alert
						type="info"
						showIcon
						message="组件检查模式"
						description="只读 UI 状态样本，不会发请求。切换左侧种子查看权限卡、断线、空正文、多版本回复等，无需在侧栏建任务。"
					/>
					<Card size="small">
						<Space wrap size={[8, 8]}>
							<span className="text-sm font-medium">{task.title}</span>
							<Badge
								status={statusColors[task.status] as never}
								text={statusLabels[task.status]}
							/>
							<Tag>{task.category}</Tag>
							{task.capabilities.map((cap) => (
								<Tag key={cap}>{cap}</Tag>
							))}
						</Space>
						<p className="mt-2 text-sm text-muted-foreground">{task.description}</p>
					</Card>
					<Card title="完整消息时间线" size="small" className="min-h-0">
						<div className="max-h-[min(65vh,620px)] overflow-y-auto">
							<MessageScrollerProvider>
								<MessageScroller className="h-auto min-h-0">
									<MessageScrollerViewport className="h-auto overflow-visible">
										<MessageScrollerContent className="min-h-0 justify-start py-1">
											<MessageTimeline
												msgs={task.messages}
												agentName={task.agentId}
												phase={runtime.phase}
												connectionState={runtime.connectionState}
												reconnectCount={runtime.reconnectCount}
												lastEventType={null}
												modelName="qwen3.7-max"
												onUserConfirm={async () => {}}
												onSend={() => {}}
											/>
										</MessageScrollerContent>
									</MessageScrollerViewport>
								</MessageScroller>
							</MessageScrollerProvider>
						</div>
					</Card>
				</div>
			</section>
		</main>
	);
}
