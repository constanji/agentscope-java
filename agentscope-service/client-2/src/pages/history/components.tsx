import { Alert, Card, Divider, Segmented, Space, Tag, Typography } from 'antd';
import { Blocks } from 'lucide-react';
import { MessageTimeline } from '@/components/chat/MessageTimeline';
import { MessageScroller, MessageScrollerContent, MessageScrollerProvider, MessageScrollerViewport } from '@/components/ui/message-scroller';
import { getHistoryTask } from '@/mocks/historyStore';

export function HistoryComponentsPage() {
 const task = getHistoryTask('history-mixed') ?? getHistoryTask('history-completed');
 if (!task) return null;
 return <main className="flex size-full min-w-0 flex-col overflow-hidden"><header className="border-b px-6 py-5"><div className="mx-auto max-w-6xl"><div className="flex items-center gap-2"><Blocks className="size-5 text-primary"/><Typography.Title level={3} className="!mb-0">对话前端组件展示</Typography.Title><Tag color="gold">Mock</Tag></div><Typography.Text type="secondary">集中检查聊天消息、思考链、工具调用、权限卡和状态反馈的视觉表现。</Typography.Text></div></header><section className="mx-auto w-full max-w-6xl flex-1 overflow-y-auto p-6"><Space direction="vertical" size={16} className="w-full"><Alert type="info" showIcon message="组件检查模式" description="这里的消息是只读样本，不会发送请求或改变历史任务。"/><Card title="显示模式" size="small"><Segmented options={['消息时间线','活动状态','工具详情']} value="消息时间线" /></Card><Card title="完整消息时间线" size="small"><div className="h-[620px]"><MessageScrollerProvider><MessageScroller><MessageScrollerViewport><MessageScrollerContent><MessageTimeline msgs={task.messages} agentName="交付工程师" phase="idle" connectionState="connected" reconnectCount={0} lastEventType={null} modelName="qwen3.7-max" onUserConfirm={async () => {}} onSend={() => {}} /></MessageScrollerContent></MessageScrollerViewport></MessageScroller></MessageScrollerProvider></div></Card><Divider plain>可切换左侧历史任务查看其他状态样本</Divider></Space></section></main>;
}
