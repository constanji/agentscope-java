import { Alert, Badge, Button, Card, Col, Drawer, Empty, Input, Row, Segmented, Space, Tag, Tooltip } from 'antd';
import { Copy, FlaskConical, History, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';

import { isMockMode } from '@/config/client';
import { getHistoryTask, getHistoryTasks, copyHistoryTask } from '@/mocks/historyStore';
import type { MockHistoryTask, MockTaskStatus } from '@/mocks/historyTasks';
import { MessageTimeline } from '@/components/chat/MessageTimeline';
import { MessageScroller, MessageScrollerContent, MessageScrollerProvider, MessageScrollerViewport } from '@/components/ui/message-scroller';

const labels: Record<MockTaskStatus, string> = { completed:'已完成', thinking:'思考中', generating:'生成中', 'tool-running':'工具执行中', 'awaiting-confirm':'等待权限', 'awaiting-external':'等待外部执行', interrupted:'已中断', error:'执行失败', disconnected:'连接中断', timeout:'已超时', 'empty-reply':'空正文等待', 'multi-tool':'多工具并发', revision:'多版本回复' };
const colors: Record<MockTaskStatus, string> = { completed:'success', thinking:'processing', generating:'processing', 'tool-running':'processing', 'awaiting-confirm':'warning', 'awaiting-external':'warning', interrupted:'default', error:'error', disconnected:'warning', timeout:'error', 'empty-reply':'processing', 'multi-tool':'purple', revision:'blue' };

function Detail({ task, onCopy, onClose }: { task: MockHistoryTask; onCopy: () => void; onClose: () => void }) {
 return <Drawer open title={task.title} width={Math.min(760, window.innerWidth - 24)} onClose={onClose} extra={<Button type="primary" icon={<Copy size={15}/>} onClick={onCopy}>复制为新任务</Button>}>
  <Space direction="vertical" size={16} className="w-full">
   <Alert type="info" showIcon message="只读演示样本" description="原始消息、权限结果和状态不会被修改。复制后可在普通 Mock 任务中继续操作。" />
   <div className="flex flex-wrap items-center gap-2"><Badge status={colors[task.status] as never} text={labels[task.status]} /><Tag>{task.category}</Tag><Tag>Agent: {task.agentId}</Tag><Tag>{task.capabilities.join(' · ')}</Tag></div>
   <p className="text-sm text-muted-foreground">{task.description}</p>
   <div className="h-[min(65vh,620px)] min-h-0"><MessageScrollerProvider><MessageScroller><MessageScrollerViewport><MessageScrollerContent><MessageTimeline msgs={task.messages} agentName={task.agentId} phase="idle" connectionState="connected" reconnectCount={task.status === 'disconnected' ? 2 : 0} lastEventType={null} modelName="qwen3.7-max" onUserConfirm={async () => {}} onSend={() => {}} /></MessageScrollerContent></MessageScrollerViewport></MessageScroller></MessageScrollerProvider></div>
  </Space>
 </Drawer>;
}

export function HistoryPage() {
 const navigate = useNavigate();
 const { taskId } = useParams<{ taskId?: string }>();
 const [query, setQuery] = useState(''); const [filter, setFilter] = useState('全部'); const [selected, setSelected] = useState<string | null>(taskId ?? null);
 const tasks = getHistoryTasks();
 const shown = useMemo(() => tasks.filter((task) => { const q = query.trim().toLowerCase(); const group = filter === '运行中' ? ['thinking','generating','tool-running','empty-reply'].includes(task.status) : filter === '等待用户' ? ['awaiting-confirm','awaiting-external'].includes(task.status) : filter === '已完成' ? task.status === 'completed' : filter === '异常' ? ['error','interrupted','disconnected','timeout'].includes(task.status) : true; return group && (!q || `${task.title} ${task.description} ${task.category} ${task.agentId}`.toLowerCase().includes(q)); }), [tasks, filter, query]);
 if (!isMockMode()) { navigate('/history', { replace: true }); return null; }
 const task = selected ? getHistoryTask(selected) : undefined;
 const copy = (item: MockHistoryTask) => { const copied = copyHistoryTask(item.id); if (copied) { toast.success('已复制为新 Mock 任务'); navigate(`/chat/${copied.agentId}/${copied.sessionId}`); } };
 return <main className="flex size-full min-w-0 flex-col overflow-hidden"><header className="border-b px-6 py-5"><div className="mx-auto flex max-w-6xl items-start justify-between gap-4"><div><div className="flex items-center gap-2"><FlaskConical className="size-5 text-primary"/><h1 className="text-xl font-semibold">历史任务演示</h1><Tag color="gold">Mock</Tag></div><p className="mt-1 text-sm text-muted-foreground">覆盖聊天生命周期的可重复状态样本，原始任务只读。</p></div><Tooltip title="固定种子，重置后恢复"><History className="mt-1 size-5 text-muted-foreground"/></Tooltip></div></header><section className="mx-auto w-full max-w-6xl flex-1 overflow-y-auto p-6"><div className="mb-5 flex flex-wrap items-center justify-between gap-3"><Segmented value={filter} onChange={(value) => setFilter(String(value))} options={['全部','运行中','等待用户','已完成','异常']} /><Input allowClear prefix={<Search size={15}/>} placeholder="搜索任务、类别或 Agent" value={query} onChange={(e) => setQuery(e.target.value)} className="w-full sm:w-72"/></div>{shown.length ? <Row gutter={[16,16]}>{shown.map((item) => <Col xs={24} sm={12} lg={8} key={item.id}><Card hoverable onClick={() => setSelected(item.id)} title={<span className="truncate">{item.title}</span>} extra={<Badge status={colors[item.status] as never}/>}><p className="mb-3 line-clamp-2 text-sm text-muted-foreground">{item.description}</p><Space wrap size={[4,4]}><Tag color={colors[item.status]}>{labels[item.status]}</Tag><Tag>{item.category}</Tag></Space><div className="mt-4 text-xs text-muted-foreground">{item.agentId} · {item.messages.filter((m) => m.role === 'user').length} 轮 · {item.messages.reduce((n,m) => n + m.content.filter((b) => b.type === 'tool_call').length, 0)} 次工具</div></Card></Col>)}</Row> : <Empty description="没有匹配的演示任务"/>}</section>{task && <Detail task={task} onClose={() => setSelected(null)} onCopy={() => copy(task)}/>}</main>;
}
