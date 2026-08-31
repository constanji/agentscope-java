import { ReplyFinishedReason } from '@agentscope-ai/agentscope/event';
import type { Msg, ToolCallBlock } from '@agentscope-ai/agentscope/message';

export type ReplyPhase = 'idle' | 'streaming' | 'interrupting';
export type StreamConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'error';

export const PENDING_REPLY_ID = '__pending_reply__';

export type ReplyVisualState =
	| 'idle'
	| 'queued'
	| 'thinking'
	| 'generating'
	| 'tool-running'
	| 'awaiting-confirm'
	| 'awaiting-external'
	| 'interrupting'
	| 'completed'
	| 'error'
	| 'disconnected';

export type ReplyVisualSnapshot = {
	state: ReplyVisualState;
	titleKey: string;
	titleParams?: Record<string, string | number>;
	modelName?: string;
	toolName?: string;
	elapsedMs: number;
	showSkeleton: boolean;
	showStageDetail: boolean;
	emptyContent: boolean;
};

const SKELETON_AFTER_MS = 300;
const STAGE_AFTER_MS = 2000;

function toolCalls(message?: Msg): ToolCallBlock[] {
	return (message?.content ?? []).filter((block): block is ToolCallBlock => block.type === 'tool_call');
}

export function projectReplyVisualState(input: {
	message?: Msg | null;
	phase: ReplyPhase;
	connectionState?: StreamConnectionState;
	reconnectCount?: number;
	lastEventType?: string | null;
	modelName?: string | null;
	loadingHistory?: boolean;
	now?: number;
}): ReplyVisualSnapshot {
	const now = input.now ?? Date.now();
	const message = input.message ?? undefined;
	const created = message ? new Date(message.created_at).getTime() : now;
	const elapsedMs = Math.max(0, now - created);
	const blocks = message?.content ?? [];
	const emptyContent = blocks.length === 0;
	const hasText = blocks.some((block) => block.type === 'text' && 'text' in block && String(block.text).trim());
	const hasThinking = blocks.some((block) => block.type === 'thinking');
	const tools = toolCalls(message);
	const waiting = tools.find((block) => block.state === 'asking');
	const external = tools.find((block) => block.state === 'submitted');
	const runningTool = tools.find((block) => block.state !== 'finished' && block.state !== 'asking' && block.state !== 'submitted');
	const finishedReason = message?.finished_reason;
	const reconnectCount = input.reconnectCount ?? 0;

	let state: ReplyVisualState = 'idle';
	let titleKey = 'reply.completed';
	let titleParams: Record<string, string | number> | undefined;
	let toolName: string | undefined;
	const modelName = input.modelName ?? undefined;

	if (input.loadingHistory) {
		state = 'queued';
		titleKey = 'reply.loadingSession';
	} else if (
		input.phase !== 'idle' &&
		(input.connectionState === 'reconnecting' || input.connectionState === 'error')
	) {
		state = 'disconnected';
		titleKey = input.connectionState === 'error' ? 'reply.disconnectedError' : 'reply.disconnected';
		titleParams = { count: reconnectCount };
	} else if (input.phase === 'interrupting') {
		state = 'interrupting';
		titleKey = 'reply.interrupting';
	} else if (finishedReason === ReplyFinishedReason.ERROR) {
		state = 'error';
		titleKey = 'reply.error';
	} else if (finishedReason === ReplyFinishedReason.INTERRUPTED) {
		state = 'completed';
		titleKey = 'reply.stopped';
	} else if (waiting) {
		state = 'awaiting-confirm';
		titleKey = 'reply.awaitingConfirm';
		toolName = waiting.name;
	} else if (external || input.lastEventType === 'REQUIRE_EXTERNAL_EXECUTION') {
		state = 'awaiting-external';
		titleKey = 'reply.awaitingExternal';
		toolName = external?.name;
	} else if (runningTool) {
		state = 'tool-running';
		titleKey = 'reply.toolRunning';
		toolName = runningTool.name;
		titleParams = { name: runningTool.name };
	} else if (input.phase !== 'idle' && hasThinking && !hasText) {
		state = 'thinking';
		titleKey = 'reply.thinking';
	} else if (input.phase !== 'idle' && hasText) {
		state = 'generating';
		titleKey = 'reply.generating';
	} else if (input.phase !== 'idle' && emptyContent) {
		state = 'queued';
		titleKey = modelName ? 'reply.callingModel' : 'reply.preparing';
		titleParams = modelName ? { name: modelName } : undefined;
	} else if (message && finishedReason) {
		state = 'completed';
		titleKey = 'reply.completed';
	} else {
		state = 'idle';
		titleKey = 'reply.completed';
	}

	if (state === 'queued' && modelName && titleKey === 'reply.preparing') {
		titleKey = 'reply.callingModel';
		titleParams = { name: modelName };
	}

	const running =
		state !== 'idle' &&
		state !== 'completed' &&
		state !== 'error';

	return {
		state,
		titleKey,
		titleParams,
		modelName,
		toolName,
		elapsedMs,
		showSkeleton: running && emptyContent && elapsedMs >= SKELETON_AFTER_MS,
		showStageDetail: running && elapsedMs >= STAGE_AFTER_MS,
		emptyContent,
	};
}

export function pairToolCalls(message?: Msg | null): ToolCallBlock[] {
	return toolCalls(message ?? undefined);
}
