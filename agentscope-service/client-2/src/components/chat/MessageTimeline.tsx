import { ReplyFinishedReason } from '@agentscope-ai/agentscope/event';
import {
	type ContentBlock,
	type Msg,
	type TextBlock,
	type ToolCallBlock,
} from '@agentscope-ai/agentscope/message';
import { BarChart3, BookOpenCheck, Code2, FileSearch, GitBranch, Network, Search, TriangleAlert, Workflow } from 'lucide-react';
import React, { useMemo, useState, type ReactNode } from 'react';

import { ASMessageBubble } from './ASMessageBubble';
import { ConnectionActivity, MessageActivity } from './MessageActivity';
import { Button } from '@/components/ui/button';
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert.tsx';
import { MessageScrollerItem } from '@/components/ui/message-scroller.tsx';
import type { ReplyPhase, StreamConnectionState } from '@/chat/replyVisualState';
import { groupChatTurns, selectedReplyId } from '@/chat/chatTurns';
import { useTranslation } from '@/i18n/useI18n';
import { cn } from '@/lib/utils';

type TimelineProps = {
	msgs: Msg[];
	agentName?: string | null;
	phase: ReplyPhase;
	connectionState: StreamConnectionState;
	reconnectCount: number;
	lastEventType?: string | null;
	modelName?: string | null;
	onUserConfirm: (
		toolCall: ToolCallBlock,
		confirm: boolean,
		replyId: string,
		rules?: ToolCallBlock['suggested_rules'],
	) => Promise<void>;
	onInterrupt?: () => void;
	onRetry?: (message?: Msg) => void;
	onSend: (content: ContentBlock[]) => void | Promise<void>;
};

export function MessageTimeline({
	msgs,
	agentName,
	phase,
	connectionState,
	reconnectCount,
	lastEventType,
	modelName,
	onUserConfirm,
	onInterrupt,
	onRetry,
	onSend,
}: TimelineProps) {
	const { t } = useTranslation();
	const turns = useMemo(() => groupChatTurns(msgs), [msgs]);
	const [viewedReplyId, setViewedReplyId] = useState<Record<string, string>>({});
	const hasRunningAssistant = msgs.some(
		(message) => message.role === 'assistant' && !message.finished_at,
	);
	const lastTurnId = turns.at(-1)?.turnId;
	const last = msgs[msgs.length - 1];

	return (
		<>
			<ConnectionActivity
				reconnecting={connectionState === 'reconnecting'}
				error={connectionState === 'error'}
				count={reconnectCount}
			/>
			{turns.map((turn) => {
				const selectedId = selectedReplyId(turn, viewedReplyId);
				const selected = turn.replies.find((item) => item.id === selectedId) ?? null;
				const selectedIndex = selected
					? turn.replies.findIndex((item) => item.id === selected.id)
					: -1;
				const canRegenerate =
					!!onRetry &&
					phase === 'idle' &&
					turn.turnId === lastTurnId &&
					!!selected?.finished_reason;
				const switchRevision = (delta: number) => {
					if (selectedIndex < 0) return;
					const next = turn.replies[selectedIndex + delta];
					if (next) {
						setViewedReplyId((prev) => ({ ...prev, [turn.turnId]: next.id }));
					}
				};
				return (
					<React.Fragment key={turn.turnId}>
						<MessageScrollerItem messageId={turn.user.id} className="scroll-mt-3">
							<ASMessageBubble
								message={turn.user}
								agentName={agentName}
								phase={phase}
								connectionState={connectionState}
								reconnectCount={reconnectCount}
								lastEventType={lastEventType}
								modelName={modelName}
								onUserConfirm={onUserConfirm}
								onInterrupt={onInterrupt}
							/>
						</MessageScrollerItem>
						{selected ? (
							<MessageScrollerItem messageId={selected.id}>
								<ASMessageBubble
									message={selected}
									agentName={agentName}
									phase={phase}
									connectionState={connectionState}
									reconnectCount={reconnectCount}
									lastEventType={lastEventType}
									modelName={modelName}
									onUserConfirm={onUserConfirm}
									onInterrupt={onInterrupt}
									onRetry={canRegenerate ? onRetry : undefined}
									revision={
										turn.replies.length > 1 && selectedIndex >= 0
											? {
													index: selectedIndex + 1,
													total: turn.replies.length,
													onPrev: () => switchRevision(-1),
													onNext: () => switchRevision(1),
												}
											: undefined
									}
								/>
							</MessageScrollerItem>
						) : null}
					</React.Fragment>
				);
			})}
			{phase !== 'idle' && !hasRunningAssistant && (
				<MessageActivity
					phase={phase}
					connectionState={connectionState}
					reconnectCount={reconnectCount}
					lastEventType={lastEventType}
					modelName={modelName}
				/>
			)}
			{msgs.length > 0 &&
				last?.finished_reason === ReplyFinishedReason.EXCEED_MAX_ITERS &&
				phase === 'idle' && (
					<Alert
						variant={'default'}
						className="border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-50"
					>
						<TriangleAlert />
						<AlertTitle>{t('chat.maxItersExceeded.title')}</AlertTitle>
						<AlertDescription>{t('chat.maxItersExceeded.description')}</AlertDescription>
						<AlertAction>
							<Button
								size={'xs'}
								onClick={() => {
									onSend([
										{
											id: crypto.randomUUID(),
											type: 'text',
											text: t('chat.maxItersExceeded.continue'),
											created_at: new Date().toISOString(),
											finished_at: new Date().toISOString(),
										} as TextBlock,
									]);
								}}
							>
								{t('chat.maxItersExceeded.continue')}
							</Button>
						</AlertAction>
					</Alert>
				)}
		</>
	);
}

const SCENARIO_ICONS = {
	data: BarChart3,
	knowledge: BookOpenCheck,
	contract: FileSearch,
	topology: Network,
	report: Workflow,
	inspect: Search,
} as const;

export function EmptySessionPrompts({
	onPick,
	composer,
}: {
	onPick: (prompt: string) => void;
	composer?: ReactNode;
}) {
	const { t } = useTranslation();
	const [category, setCategory] = React.useState<'office' | 'code' | 'research'>('office');

	const chips = useMemo(
		() =>
			({
				office: [
					t('chat.quickPrompts.topology'),
					t('chat.quickPrompts.inspect'),
					t('chat.quickPrompts.connectivity'),
				],
				code: [
					t('chat.quickPrompts.codeReview'),
					t('chat.quickPrompts.design'),
					t('chat.quickPrompts.fix'),
				],
				research: [
					t('chat.quickPrompts.analyze'),
					t('chat.quickPrompts.compare'),
					t('chat.quickPrompts.facts'),
				],
			})[category],
		[category, t],
	);

	const scenarios = (
		[
			['data', 'bg-violet-500/15 text-violet-400'],
			['knowledge', 'bg-sky-500/15 text-sky-400'],
			['contract', 'bg-amber-500/15 text-amber-400'],
			['topology', 'bg-emerald-500/15 text-emerald-400'],
			['report', 'bg-rose-500/15 text-rose-400'],
			['inspect', 'bg-cyan-500/15 text-cyan-400'],
		] as const
	).map(([key, tone]) => ({
		key,
		tone,
		title: t(`chat.scenarios.${key}.title`),
		description: t(`chat.scenarios.${key}.description`),
		prompt: t(`chat.scenarios.${key}.prompt`),
		icon: SCENARIO_ICONS[key],
	}));

	return (
		<div className="flex w-full flex-col items-center px-4 pb-10">
			<div className="flex w-full max-w-3xl flex-col items-center">
				<img
					src="/brand/brand-symbol.png"
					alt=""
					className="mb-5 size-[72px] object-contain dark:brightness-110"
				/>
				<h1 className="text-center text-[32px] font-semibold tracking-tight text-foreground">
					{t('chat.emptyHeadline')}
				</h1>
				<p className="mt-2 text-center text-sm text-muted-foreground">{t('chat.emptySubtitle')}</p>
				<div
					className="mt-7 flex items-center gap-1 rounded-full bg-muted p-1"
					role="tablist"
					aria-label={t('chat.quickPromptTitle')}
				>
					{(
						[
							['office', t('chat.promptTabs.office'), GitBranch],
							['code', t('chat.promptTabs.code'), Code2],
							['research', t('chat.promptTabs.research'), Search],
						] as const
					).map(([value, label, Icon]) => (
						<button
							key={value}
							type="button"
							role="tab"
							aria-selected={category === value}
							onClick={() => setCategory(value)}
							className={cn(
								'flex h-9 items-center gap-1.5 rounded-full px-4 text-sm text-muted-foreground transition-colors',
								category === value && 'bg-background font-medium text-foreground shadow-sm',
							)}
						>
							<Icon className="size-4" />
							{label}
						</button>
					))}
				</div>
				<div className="mt-4 flex max-w-full gap-2 overflow-x-auto pb-1 no-scrollbar">
					{chips.map((prompt) => (
						<button
							key={prompt}
							type="button"
							onClick={() => onPick(prompt)}
							className="shrink-0 rounded-full border border-border/80 px-3.5 py-1.5 text-sm text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground"
						>
							{prompt}
						</button>
					))}
				</div>
				{composer ? <div className="mt-6 w-full">{composer}</div> : null}
			</div>
			<section className="mt-10 w-full" aria-label={t('chat.scenariosTitle')}>
				<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{scenarios.map(({ key, title, description, prompt, icon: Icon, tone }) => (
						<button
							key={key}
							type="button"
							onClick={() => onPick(prompt)}
							className="flex items-start gap-3 rounded-2xl border border-border/60 bg-card/40 px-4 py-3.5 text-left transition-colors hover:border-border hover:bg-muted/60"
						>
							<span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${tone}`}>
								<Icon className="size-5" />
							</span>
							<span className="min-w-0">
								<span className="block text-[15px] font-medium text-foreground">{title}</span>
								<span className="mt-0.5 block text-sm leading-5 text-muted-foreground">
									{description}
								</span>
							</span>
						</button>
					))}
				</div>
			</section>
		</div>
	);
}
