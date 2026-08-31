import { ReplyFinishedReason } from '@agentscope-ai/agentscope/event';
import type {
	ContentBlock,
	DataBlock,
	Msg,
	TextBlock,
	ThinkingBlock,
	ToolCallBlock,
	ToolResultBlock,
} from '@agentscope-ai/agentscope/message';
import {
	ArrowDown,
	ArrowUp,
	Bot,
	CheckCircle,
	ChevronLeft,
	ChevronRight,
	CirclePlay,
	Copy,
	FileText,
	FileVideo2,
	TriangleAlert,
} from 'lucide-react';
import { Actions, Bubble as XBubble, Think, ThoughtChain } from '@ant-design/x';
import { RedoOutlined } from '@ant-design/icons';
import { Button, Skeleton, Space } from 'antd';
import mime from 'mime';
import { useEffect, useRef, useState } from 'react';

import { ConfirmCard } from './ConfirmCard';
import { ExternalExecutionCard } from './ExternalExecutionCard';
import { MessageActivity } from './MessageActivity';
import { renderToolCall } from './tool-renderers';
import { countDiffStats, DiffStats, getResultDiff } from './tool-renderers/_shared';
import type { TFunction, ToolCallWithResult } from './tool-renderers/types';
import type { ReplyPhase, StreamConnectionState } from '@/chat/replyVisualState';
import { Markdown } from '@/components/markdown';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
	Attachment,
	AttachmentContent,
	AttachmentDescription,
	AttachmentGroup,
	AttachmentMedia,
	AttachmentTitle,
} from '@/components/ui/attachment.tsx';
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from '@/components/ui/collapsible.tsx';
import { useAudioBlock, useReplayController } from '@/context/AudioContext';
import { useTranslation } from '@/i18n/useI18n';
import { cn } from '@/lib/utils';
import { avatarTint, copyToClipboard, formatNumber, formatTime } from '@/utils/common';
import 'streamdown/styles.css';

/**
 * A run of *consecutive* tool calls (of any name) collapsed into a single
 * container, each call paired to its result. The one aggregated summary/fold
 * renders here; every call inside is dispatched to its dedicated per-tool
 * renderer via `renderToolCall`.
 */
interface ToolCallGroupBlock {
	type: 'tool_call_group';
	calls: ToolCallWithResult[];
	created_at?: string;
	finished_at?: string;
}

type ExtendedContentBlock = ContentBlock | ToolCallGroupBlock;

/**
 * Pair every tool_call with its tool_result (by id) and collect *consecutive*
 * tool calls into a single `tool_call_group`, regardless of tool name — so a
 * run like `[Read, Read, Edit, some_mcp_tool]` becomes one collapsible
 * container. Non-tool blocks (text, thinking, data, ...) break the run and
 * pass through unchanged at their original position.
 *
 * Results may arrive after their calls — concurrent tool use lays content out
 * as `[call_A, call_B, result_A, result_B]` — so calls are paired by id in a
 * first pass before the run is assembled.
 */
function groupToolCalls(content: ContentBlock[]): ExtendedContentBlock[] {
	// Pass 1: pair calls ↔ results by id; remember non-tool blocks in order.
	const callMap = new Map<string, ToolCallWithResult>();
	const orphanResults: ToolResultBlock[] = [];
	const ordering: Array<{ type: 'tool'; id: string } | { type: 'other'; block: ContentBlock }> =
		[];

	for (const block of content) {
		if (block.type === 'tool_call') {
			callMap.set(block.id, { call: block });
			ordering.push({ type: 'tool', id: block.id });
		} else if (block.type === 'tool_result') {
			const matching = callMap.get(block.id);
			if (matching) matching.result = block;
			else orphanResults.push(block);
		} else {
			ordering.push({ type: 'other', block });
		}
	}

	// Pass 2: walk the ordering, accumulating consecutive calls into one group.
	const result: ExtendedContentBlock[] = [];
	let current: ToolCallWithResult[] = [];
	const flush = () => {
		if (current.length === 0) return;
		result.push({ type: 'tool_call_group', calls: current });
		current = [];
	};

	for (const item of ordering) {
		if (item.type === 'other') {
			flush();
			result.push(item.block);
		} else {
			const entry = callMap.get(item.id);
			if (entry) current.push(entry);
		}
	}
	flush();

	// Orphan results (no matching call) — surface each as its own group.
	for (const block of orphanResults) {
		result.push({
			type: 'tool_call_group',
			calls: [
				{
					call: {
						type: 'tool_call',
						id: block.id,
						name: block.name,
						input: '',
						state: 'finished' as const,
						created_at: block.created_at,
						finished_at: block.finished_at,
					},
					result: block,
				},
			],
		});
	}

	return result;
}

const AUDIO_WAVE_LINES: Array<{ x: number; y1: number; y2: number }> = [
	{ x: 2, y1: 10, y2: 13 },
	{ x: 6, y1: 6, y2: 17 },
	{ x: 10, y1: 3, y2: 21 },
	{ x: 14, y1: 8, y2: 15 },
	{ x: 18, y1: 5, y2: 18 },
	{ x: 22, y1: 10, y2: 13 },
];

function AudioWave({ isPlaying = true, className }: { isPlaying?: boolean; className?: string }) {
	return (
		<>
			{isPlaying && (
				<style>{`
					@keyframes audioWave {
						0%, 100% { transform: scaleY(1); }
						50%      { transform: scaleY(0.3); }
					}
				`}</style>
			)}
			<svg
				xmlns="http://www.w3.org/2000/svg"
				width="24"
				height="24"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				strokeWidth={2}
				strokeLinecap="round"
				strokeLinejoin="round"
				className={className}
			>
				{AUDIO_WAVE_LINES.map(({ x, y1, y2 }, i) => (
					<line
						key={x}
						x1={x}
						x2={x}
						y1={y1}
						y2={y2}
						style={{
							transformOrigin: `${x}px 12px`,
							animation: isPlaying
								? `audioWave 0.8s ease-in-out ${i * 0.12}s infinite`
								: 'none',
						}}
					/>
				))}
			</svg>
		</>
	);
}

/**
 * Inline audio control rendered *inside* the time/usage Badge so the play
 * icon visually merges into the same chip rather than floating as its own
 * pill.
 */
function AudioInlineControl({ block }: { block: DataBlock }) {
	const { t } = useTranslation();
	const audioState = useAudioBlock(block.id);
	const replayController = useReplayController();
	const audioRef = useRef<HTMLAudioElement | null>(null);
	const [isPlaying, setIsPlaying] = useState(false);

	const isStreaming = audioState?.status === 'streaming';

	// Don't build the giant base64 data URL while bytes are still streaming —
	// it would re-allocate on every DATA_BLOCK_DELTA. Live playback during
	// that window is handled by the manager's WavStreamPlayer; we only need
	// `src` for replay after the stream ends (or for historical messages).
	let src: string | null = null;
	if (!isStreaming) {
		if (audioState?.url) {
			src = audioState.url;
		} else if (block.source.type === 'url') {
			src = block.source.url;
		} else if (block.source.type === 'base64' && block.source.data) {
			src = `data:${block.source.media_type};base64,${block.source.data}`;
		}
	}

	// Reset the hidden <audio> when the source URL changes (e.g. streaming
	// just transitioned to a Blob URL). Without an explicit load() some
	// browsers keep the previous (or empty) source bound to the element.
	useEffect(() => {
		const el = audioRef.current;
		if (!el || !src) return;
		setIsPlaying(false);
		el.load();
	}, [src]);

	// Pause when a newer reply interrupts this block's playback.
	const interruptCount = audioState?.interruptCount ?? 0;
	useEffect(() => {
		if (interruptCount === 0) return;
		const el = audioRef.current;
		if (el && !el.paused) {
			el.pause();
		}
	}, [interruptCount]);

	if (isStreaming) {
		return <AudioWave isPlaying className="ml-1" />;
	}

	if (!src) return null;

	const toggle = async () => {
		const el = audioRef.current;
		if (!el) return;
		if (el.paused) {
			replayController?.play(el);
			try {
				await el.play();
			} catch (err) {
				console.error('Audio playback failed', err);
			}
		} else {
			el.pause();
			replayController?.stop();
		}
	};

	return (
		<>
			<button
				type="button"
				onClick={toggle}
				aria-label={
					isPlaying ? t('messageBubble.pauseAudio') : t('messageBubble.playAudio')
				}
				className="ml-1 inline-flex cursor-pointer items-center transition-opacity hover:opacity-70"
			>
				{isPlaying ? (
					<AudioWave isPlaying className="size-3" />
				) : (
					<CirclePlay className="size-3" />
				)}
			</button>
			<audio
				ref={audioRef}
				src={src}
				preload="auto"
				onPlay={() => setIsPlaying(true)}
				onPause={() => setIsPlaying(false)}
				onEnded={() => setIsPlaying(false)}
			/>
		</>
	);
}

const MCP_TOOL_PREFIX = 'mcp__';

// Task-management tools are all surfaced under one "updated todos" summary.
const TODO_TOOLS = new Set(['TaskGet', 'TaskUpdate', 'TaskList', 'TaskCreate']);

/**
 * Bucket a group's calls into per-category counts and total inserted/deleted
 * lines (from Edit/Write result diffs), then build the localized collapsible
 * title. Categories are appended in a fixed order — Bash, Read, Edit/Write,
 * Search (Grep/Glob), Todo, MCP — each omitted when its count is zero. If
 * nothing matches a known category, a generic "called N tools" fallback is used.
 */
function summarizeToolGroup(calls: ToolCallWithResult[], t: TFunction) {
	let nBash = 0;
	let nRead = 0;
	let nEdit = 0;
	let nSearch = 0;
	let nTodo = 0;
	let nMCP = 0;
	let insertions = 0;
	let deletions = 0;

	for (const { call, result } of calls) {
		const name = call.name;
		if (name === 'Bash') {
			nBash += 1;
		} else if (name === 'Read') {
			nRead += 1;
		} else if (name === 'Edit' || name === 'Write') {
			nEdit += 1;
			// Sum the real +/- line changes from the backend-provided diff.
			const diff = result ? getResultDiff(result) : undefined;
			if (diff) {
				const stats = countDiffStats(diff);
				insertions += stats.insertions;
				deletions += stats.deletions;
			}
		} else if (name === 'Grep' || name === 'Glob') {
			nSearch += 1;
		} else if (TODO_TOOLS.has(name)) {
			nTodo += 1;
		} else if (name.startsWith(MCP_TOOL_PREFIX)) {
			nMCP += 1;
		}
	}

	const parts: string[] = [];
	if (nBash > 0) parts.push(t('tool.summary.bash', { count: nBash }));
	if (nRead > 0) parts.push(t('tool.summary.read', { count: nRead }));
	if (nEdit > 0) parts.push(t('tool.summary.edit', { count: nEdit }));
	if (nSearch > 0) parts.push(t('tool.summary.search', { count: nSearch }));
	if (nTodo > 0) parts.push(t('tool.summary.todo', { count: nTodo }));
	if (nMCP > 0) parts.push(t('tool.summary.mcp', { count: nMCP }));

	const joined =
		parts.length > 0
			? parts.join(t('tool.summary.separator'))
			: t('tool.summary.fallback', { count: calls.length });
	// Sentence-case only the very first letter (each i18n part is lower-cased
	// so commas don't introduce mid-sentence capitals in English; a no-op for
	// scripts without letter case such as Chinese).
	const title = joined.length > 0 ? joined[0].toUpperCase() + joined.slice(1) : joined;

	return { title, insertions, deletions };
}

function messagePlainText(message: Msg): string {
	return message.content
		.filter((block): block is TextBlock => block.type === 'text')
		.map((block) => block.text)
		.join('\n')
		.trim();
}

function formatClock(iso: string): string {
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return '';
	return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
}

type FeedbackValue = 'like' | 'dislike' | 'default';

function feedbackStorageKey(id: string) {
	return `as-msg-feedback:${id}`;
}

function loadFeedback(id: string): FeedbackValue {
	try {
		const value = localStorage.getItem(feedbackStorageKey(id));
		if (value === 'like' || value === 'dislike') return value;
	} catch {
		/* ignore quota / private mode */
	}
	return 'default';
}

function saveFeedback(id: string, value: FeedbackValue) {
	try {
		if (value === 'default') localStorage.removeItem(feedbackStorageKey(id));
		else localStorage.setItem(feedbackStorageKey(id), value);
	} catch {
		/* ignore quota / private mode */
	}
}

function MessageAvatar({
	name,
	seed,
	agent,
}: {
	name: string;
	seed: string;
	agent?: boolean;
}) {
	const initial = (name.trim()[0] ?? '?').toUpperCase();
	return (
		<Avatar className="size-8">
			<AvatarFallback
				className="text-xs font-semibold"
				style={avatarTint(seed || name)}
			>
				{agent ? <Bot className="size-4" /> : initial}
			</AvatarFallback>
		</Avatar>
	);
}

interface MessageBubbleProps {
	message: Msg;
	agentName?: string | null;
	phase?: ReplyPhase;
	connectionState?: StreamConnectionState;
	reconnectCount?: number;
	lastEventType?: string | null;
	modelName?: string | null;
	onUserConfirm: (
		toolCallBlock: ToolCallBlock,
		confirm: boolean,
		replyId: string,
		rules?: ToolCallBlock['suggested_rules'],
	) => void | Promise<void>;
	onInterrupt?: () => void;
	onRetry?: (message?: Msg) => void;
	revision?: {
		index: number;
		total: number;
		onPrev: () => void;
		onNext: () => void;
	};
}

/**
 * A message bubble component that displays a chat message.
 *
 * Running state is derived from `message.finished_at`: a missing or null
 * `finished_at` means the agent is still producing this reply. The bottom
 * status row shows a single left-aligned badge laid out as
 * `[state-icon] [duration] [↑in ↓out]`:
 *   - State icon: spinning `Loader2` while running, static `CheckCircle`
 *     once finished.
 *   - Duration is `now - created_at` while running (ticking each second),
 *     `finished_at - created_at` once complete.
 *   - Token counts only appear once `usage` is populated with non-zero
 *     values — typically after the message finishes.
 *
 * When `content` is empty and the message is still running, a loading
 * placeholder is rendered inside the same bubble so the wait is never blank.
 */
export function ASMessageBubble({
	message,
	agentName,
	phase = 'idle',
	connectionState,
	reconnectCount,
	lastEventType,
	modelName,
	onUserConfirm,
	onInterrupt,
	onRetry,
	revision,
}: MessageBubbleProps) {
	const isUser = message.role === 'user';
	const { t, i18n } = useTranslation();
	const [copied, setCopied] = useState(false);
	const [speaking, setSpeaking] = useState(false);
	const [feedback, setFeedback] = useState<FeedbackValue>(() => loadFeedback(message.id));

	const isRunning =
		phase !== 'idle' && !message.finished_at && !message.finished_reason;
	const hasUsage =
		!!message.usage &&
		((message.usage.input_tokens ?? 0) > 0 || (message.usage.output_tokens ?? 0) > 0);

	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!isRunning) return;
		const id = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(id);
	}, [isRunning]);

	useEffect(() => {
		return () => {
			window.speechSynthesis?.cancel();
		};
	}, []);

	const audioBlocks = message.content.filter(
		(b): b is DataBlock => b.type === 'data' && b.source.media_type.split('/')[0] === 'audio',
	);

	const blocks = groupToolCalls(message.content);
	const askingCalls = message.content.filter(
		(block): block is ToolCallBlock => block.type === 'tool_call' && block.state === 'asking',
	);
	const externalCalls = message.content.filter(
		(block): block is ToolCallBlock => block.type === 'tool_call' && block.state === 'submitted',
	);
	const emptyContent = message.content.length === 0;
	const showPlaceholder = !isUser && isRunning && emptyContent;
	const plainText = messagePlainText(message);
	const dataBlocks = blocks.filter((block) => block.type === 'data');
	const nonDataBlocks = blocks.filter((block) => block.type !== 'data');

	const userDisplayName = t('messageBubble.you');
	const agentDisplayName =
		agentName?.trim() ||
		(message.name && message.name !== 'assistant' ? message.name : '') ||
		t('common.agent');
	const displayName = isUser ? userDisplayName : agentDisplayName;

	const startMs = new Date(message.created_at).getTime();
	const endMs = isRunning ? now : new Date(message.finished_at!).getTime();
	const elapsedSeconds = Math.max(0, (endMs - startMs) / 1000);
	const elapsedText = formatTime(elapsedSeconds);
	const errorText =
		message.error?.message ??
		t(`messageBubble.error.${message.error?.type ?? 'unknown'}`, {
			defaultValue: t('messageBubble.error.unknown'),
		});

	const copyUserText = async () => {
		if (!plainText) return;
		const ok = await copyToClipboard(plainText);
		if (!ok) return;
		setCopied(true);
		window.setTimeout(() => setCopied(false), 1500);
	};

	const copyError = async () => {
		try {
			await navigator.clipboard.writeText(errorText);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 1500);
		} catch {
			setCopied(false);
		}
	};

	const toggleSpeak = () => {
		if (typeof window === 'undefined' || !window.speechSynthesis) return;
		if (speaking || window.speechSynthesis.speaking) {
			window.speechSynthesis.cancel();
			setSpeaking(false);
			return;
		}
		if (!plainText) return;
		const utterance = new SpeechSynthesisUtterance(plainText);
		utterance.lang = i18n.language?.startsWith('zh') ? 'zh-CN' : 'en-US';
		utterance.onend = () => setSpeaking(false);
		utterance.onerror = () => setSpeaking(false);
		setSpeaking(true);
		window.speechSynthesis.speak(utterance);
	};

	const onFeedbackChange = (value: FeedbackValue) => {
		setFeedback(value);
		saveFeedback(message.id, value);
	};

	const actionItems = [
		{
			key: 'copy',
			label: t('messageBubble.copy'),
			actionRender: <Actions.Copy text={plainText} />,
		},
		{
			key: 'feedback',
			actionRender: (
				<Actions.Feedback
					value={feedback}
					onChange={(value) => onFeedbackChange(value as FeedbackValue)}
				/>
			),
		},
		{
			key: 'speak',
			label: speaking ? t('messageBubble.stopSpeak') : t('messageBubble.speak'),
			actionRender: (
				<Actions.Audio
					status={speaking ? 'running' : 'default'}
					onClick={toggleSpeak}
					aria-label={speaking ? t('messageBubble.stopSpeak') : t('messageBubble.speak')}
				/>
			),
		},
		...(onRetry
			? [
					{
						key: 'retry',
						label: t('messageBubble.retry'),
						icon: <RedoOutlined />,
						onItemClick: () => {
							void onRetry(message);
						},
					},
				]
			: []),
	];

	const headerStatus = !isUser ? (
		<div className="flex flex-wrap items-center gap-2">
			{isRunning ? (
				<MessageActivity
					compact
					message={message}
					phase={phase}
					connectionState={connectionState}
					reconnectCount={reconnectCount}
					lastEventType={lastEventType}
					modelName={modelName}
				/>
			) : (
				<span className="flex items-center gap-1 text-xs text-muted-foreground">
					{message.finished_reason === ReplyFinishedReason.ERROR ? (
						<>
							<TriangleAlert className="size-3 text-destructive" />
							{t('reply.error')}
						</>
					) : (
						<>
							<CheckCircle className="size-3 text-green-500" />
							{t('messageBubble.completedIn', { duration: elapsedText })}
						</>
					)}
				</span>
			)}
			{revision && revision.total > 1 ? (
				<div className="flex items-center gap-0.5 text-xs text-muted-foreground">
					<button
						type="button"
						className="inline-flex size-5 items-center justify-center rounded-sm hover:bg-muted hover:text-foreground disabled:opacity-30"
						aria-label={t('messageBubble.prevRevision')}
						disabled={revision.index <= 1}
						onClick={revision.onPrev}
					>
						<ChevronLeft className="size-3.5" />
					</button>
					<span className="min-w-[2.5rem] text-center tabular-nums">
						{t('messageBubble.revisionOf', {
							current: revision.index,
							total: revision.total,
						})}
					</span>
					<button
						type="button"
						className="inline-flex size-5 items-center justify-center rounded-sm hover:bg-muted hover:text-foreground disabled:opacity-30"
						aria-label={t('messageBubble.nextRevision')}
						disabled={revision.index >= revision.total}
						onClick={revision.onNext}
					>
						<ChevronRight className="size-3.5" />
					</button>
				</div>
			) : null}
		</div>
	) : null;

	return (
		<XBubble
			className="w-full !h-fit"
			placement={isUser ? 'end' : 'start'}
			variant={isUser ? 'filled' : 'borderless'}
			shape="default"
			footerPlacement={isUser ? 'outer-end' : 'outer-start'}
			avatar={
				<MessageAvatar
					name={displayName}
					seed={isUser ? userDisplayName : agentDisplayName}
					agent={!isUser}
				/>
			}
			styles={{
				body: { minHeight: 0 },
				content: { minHeight: 0 },
				footer: { marginBlock: 0, minHeight: 0 },
			}}
			classNames={{
				root: isUser ? '!items-start' : undefined,
				avatar: 'self-start',
				header: cn('!mb-0.5', isUser && 'justify-end'),
				body: isUser ? 'items-end !w-fit max-w-[min(100%,36rem)] !min-h-0' : 'min-w-0 max-w-full',
				content: isUser
					? '!min-h-0 !h-auto !w-fit !max-w-full !py-2 !px-3 !text-base [&_.cn-markdown]:my-0 [&_p]:my-0'
					: '!min-h-0 !bg-transparent !p-0 !text-base',
				footer: cn('!mt-1 !min-h-0 !leading-none', isUser && '!h-auto'),
			}}
			header={
				<div
					className={cn(
						'flex min-w-0 flex-col gap-0.5',
						isUser ? 'items-end text-right' : 'items-start',
					)}
				>
					<span className="text-base font-semibold text-foreground">{displayName}</span>
					{headerStatus}
				</div>
			}
			content={
				showPlaceholder ? (
					<Skeleton active title={false} paragraph={{ rows: 2 }} />
				) : (
				<div
					className={cn('flex w-full flex-col', isUser ? 'gap-0' : 'gap-2')}
					data-role={message.role}
				>
					{nonDataBlocks.map((block, index) => (
						<ASBlock block={block} key={index} />
					))}
					{askingCalls.map((toolCall) => (
						<ConfirmCard
							key={toolCall.id}
							toolCall={toolCall}
							onUserConfirm={(confirm, rules) =>
								Promise.resolve(onUserConfirm(toolCall, confirm, message.id, rules))
							}
						/>
					))}
					{externalCalls.length > 0 ? (
						<ExternalExecutionCard
							toolCalls={externalCalls}
							onStop={() => onInterrupt?.()}
						/>
					) : null}
					{message.finished_reason === ReplyFinishedReason.ERROR && (
						<Alert
							variant="destructive"
							className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 gap-y-1 border-red-200 bg-red-50 text-left text-destructive dark:border-red-900 dark:bg-red-950 dark:text-red-50"
						>
							<TriangleAlert className="size-4 shrink-0" />
							<AlertTitle className="col-start-2 leading-5">
								{t('messageBubble.error.title')}
							</AlertTitle>
							<AlertDescription className="col-start-2">
								<p className="whitespace-pre-wrap break-words">{errorText}</p>
								<div className="mt-2 flex flex-wrap gap-2">
									<Button size="small" onClick={() => void copyError()}>
										{copied ? t('messageBubble.copied') : t('messageBubble.copyError')}
									</Button>
									{onRetry ? (
										<Button
											size="small"
											type="primary"
											title={t('messageBubble.regenerateHint')}
											onClick={() => {
												void onRetry(message);
											}}
										>
											{t('messageBubble.retry')}
										</Button>
									) : null}
								</div>
							</AlertDescription>
						</Alert>
					)}
					{dataBlocks.length > 0 ? (
						<AttachmentGroup className="max-w-full">
							{dataBlocks.map((block, index) => (
								<ASBlock block={block} key={index} />
							))}
						</AttachmentGroup>
					) : null}
				</div>
				)
			}
			footer={
				isUser ? (
					<div className="flex h-5 items-center gap-1 text-xs leading-none text-muted-foreground">
						<time dateTime={message.created_at}>{formatClock(message.created_at)}</time>
						<button
							type="button"
							className="inline-flex size-5 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
							aria-label={copied ? t('messageBubble.copied') : t('messageBubble.copy')}
							onClick={() => void copyUserText()}
						>
							{copied ? <CheckCircle className="size-3.5" /> : <Copy className="size-3.5" />}
						</button>
					</div>
				) : isRunning ? undefined : (
					<div className="flex w-full min-w-0 flex-col gap-1">
						<Actions variant="borderless" items={actionItems} />
						{(hasUsage || audioBlocks.length > 0) && (
							<Space size={8} className="font-mono text-xs text-muted-foreground">
								{hasUsage ? (
									<>
										<ArrowUp className="size-3" />
										<span className="tabular-nums">
											{formatNumber(message.usage?.input_tokens ?? 0)}
										</span>
										<ArrowDown className="size-3" />
										<span className="tabular-nums">
											{formatNumber(message.usage?.output_tokens ?? 0)}
										</span>
									</>
								) : null}
								{audioBlocks.map((block) => (
									<AudioInlineControl key={block.id} block={block} />
								))}
							</Space>
						)}
					</div>
				)
			}
		/>
	);
}

/**
 * A thinking block with a live-ticking "thinking for Xs" header. Kept as its
 * own component so only thinking blocks pay for the per-second timer.
 */
function ThinkingBlockView({ block }: { block: ThinkingBlock }) {
	const { t } = useTranslation();
	const isRunning = !block.finished_at;

	// Tick once per second while running so the elapsed time updates live.
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!isRunning) return;
		const id = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(id);
	}, [isRunning]);

	const startMs = new Date(block.created_at).getTime();
	const endMs = isRunning ? now : new Date(block.finished_at!).getTime();
	const elapsedSeconds = Math.max(0, (endMs - startMs) / 1000);
	const elapsedText = formatTime(elapsedSeconds);
	const title = t(elapsedText === '0s' ? 'messageBubble.thinking' : 'messageBubble.thinkingFor', { duration: elapsedText });
	return (
		<Think title={title} loading={isRunning} blink={isRunning} defaultExpanded={isRunning} className="w-full text-base">
			<Markdown animated isAnimating={isRunning} className="text-muted-foreground text-base">{block.thinking}</Markdown>
		</Think>
	);
}

interface ASBlockProps {
	block: ExtendedContentBlock;
}

export function ASBlock({ block, ...props }: ASBlockProps) {
	const { t } = useTranslation();

	switch (block.type) {
		case 'text':
			return (
				<Markdown animated isAnimating={!block.finished_at} {...props}>
					{block.text}
				</Markdown>
			);
		case 'data': {
			const dataType = block.source.media_type.split('/')[0];
			if (dataType === 'audio') return null;
			const data =
				block.source.type === 'url'
					? block.source.url
					: `data:${block.source.media_type};base64,${block.source.data}`;
			switch (dataType) {
				case 'image':
					return (
						<Attachment>
							<AttachmentMedia variant={'image'}>
								<img src={data} alt={block.name || 'Uploaded image'} />
							</AttachmentMedia>
							<AttachmentContent>
								<AttachmentTitle>{block.name}</AttachmentTitle>
								<AttachmentDescription>
									{(
										mime.getExtension(block.source.media_type) || 'bin'
									).toUpperCase()}
								</AttachmentDescription>
							</AttachmentContent>
						</Attachment>
					);
				case 'video':
					return (
						<Attachment>
							<AttachmentMedia variant={'icon'}>
								<FileVideo2 />
							</AttachmentMedia>
							<AttachmentContent>
								<AttachmentTitle>{block.name}</AttachmentTitle>
								<AttachmentDescription>
									{(
										mime.getExtension(block.source.media_type) || 'bin'
									).toUpperCase()}
								</AttachmentDescription>
							</AttachmentContent>
						</Attachment>
					);
				default:
					// Unknown files
					return (
						<Attachment>
							<AttachmentMedia variant={'icon'}>
								<FileText />
							</AttachmentMedia>
							<AttachmentContent>
								<AttachmentTitle>{block.name}</AttachmentTitle>
								<AttachmentDescription>
									{(
										mime.getExtension(block.source.media_type) || 'bin'
									).toUpperCase()}
								</AttachmentDescription>
							</AttachmentContent>
						</Attachment>
					);
			}
		}
		case 'thinking':
			return <ThinkingBlockView block={block} />;
		case 'hint': {
			// Parse source: try JSON, fall back to plain string, default to t('common.message').
			let hintLabel: string;
			let hintSublabel: string | null = null;

			if (block.source) {
				try {
					const parsed = JSON.parse(block.source) as {
						label?: string;
						sublabel?: string;
					};
					hintLabel = parsed.label
						? t(`messageBubble.hintSource.${parsed.label.toLowerCase()}`, {
								defaultValue: parsed.label,
							})
						: block.source;
					hintSublabel = parsed.sublabel
						? t(`messageBubble.hintSource.${parsed.sublabel.toLowerCase()}`, {
								defaultValue: parsed.sublabel,
							})
						: null;
				} catch {
					hintLabel = block.source;
				}
			} else {
				hintLabel = t('common.message');
			}
			const items: (TextBlock | DataBlock)[] =
				typeof block.hint === 'string'
					? [
							{
								type: 'text',
								id: `${block.id}-text`,
								text: block.hint,
								created_at: block.created_at,
							},
						]
					: block.hint;
			return (
				<Collapsible>
					<CollapsibleTrigger asChild>
						<div
							className={cn(
								'group w-full flex gap-2 items-center text-base text-muted-foreground cursor-pointer hover:text-primary',
								!block.finished_at && 'shimmer',
							)}
						>
							<span>{hintLabel + (hintSublabel ? ` - ${hintSublabel}` : '')}</span>
							<ChevronRight className="size-3 shrink-0 transition-transform group-data-[state=open]:rotate-90" />
						</div>
					</CollapsibleTrigger>
					<CollapsibleContent className="bg-muted p-2 rounded text-base">
						{items.map((item, index) => (
							<ASBlock block={item} key={index} />
						))}
					</CollapsibleContent>
				</Collapsible>
			);
		}
		case 'tool_call_group': {
			const { title, insertions, deletions } = summarizeToolGroup(block.calls, t);
			const allFinished = block.calls.some((c) => !c.result || c.result.state === 'running');
			return <ThoughtChain defaultExpandedKeys={allFinished ? ['tools'] : []} items={[{
				key: 'tools',
				title: <span className="flex items-center gap-2">{title}<DiffStats insertions={insertions} deletions={deletions} /></span>,
				description: allFinished ? t('messageBubble.running') : undefined,
				status: allFinished ? 'loading' : 'success',
				blink: allFinished,
				collapsible: true,
				content: <div className="flex w-full flex-col gap-y-1 rounded-lg bg-muted p-2 text-base text-muted-foreground">{block.calls.map((pair) => renderToolCall(pair, t))}</div>,
			}]} />;
		}

		default:
			return null;
	}
}
