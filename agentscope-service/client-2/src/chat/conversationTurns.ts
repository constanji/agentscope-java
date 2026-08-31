import type { Msg, TextBlock } from '@agentscope-ai/agentscope/message';

import { groupChatTurns } from './chatTurns';

export type ConversationTurn = {
	id: string;
	replyIds: string[];
	title: string;
	overview: string;
};

function textBlocks(message: Msg): string {
	return message.content
		.filter((block): block is TextBlock => block.type === 'text')
		.map((block) => block.text)
		.join('\n\n')
		.trim();
}

function clipTitle(value: string, max: number): string {
	const title = value.replace(/\s+/g, ' ').trim();
	if (title.length <= max) return title;
	return `${title.slice(0, max).trimEnd()}…`;
}

export function buildConversationTurns(msgs: Msg[]): ConversationTurn[] {
	return groupChatTurns(msgs).map((turn) => {
		const latest = turn.replies.at(-1);
		return {
			id: turn.turnId,
			replyIds: turn.replies.map((item) => item.id),
			title: clipTitle(textBlocks(turn.user), 56) || '…',
			overview: latest ? textBlocks(latest) : '',
		};
	});
}

export function flattenOutlineMarkdown(markdown: string): string {
	return markdown
		.replace(/```[\w+-]*\r?\n?([\s\S]*?)```/g, (_, body: string) => body.replace(/^\n+|\n+$/g, ''))
		.replace(/`([^`]+)`/g, '$1')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/** Distant ticks stay at least this wide so they remain clickable. */
export const MIN_TICK_WIDTH_PX = 12;
/** Distant ticks stay at least this opaque so they remain visible. */
export const MIN_TICK_OPACITY = 0.5;

export function tickWidthPx(distance: number): number {
	return Math.max(
		MIN_TICK_WIDTH_PX,
		Math.round(28 * Math.exp(-0.52 * Math.max(0, distance))),
	);
}

export function tickOpacity(distance: number): number {
	return Math.max(MIN_TICK_OPACITY, 1 - Math.max(0, distance) * 0.2);
}

export function activeTurnId(
	turns: ConversationTurn[],
	visibleMessageIds: string[],
	anchorId: string | null,
): string | null {
	if (turns.length === 0) return null;
	if (anchorId) {
		const anchored = turns.find(
			(turn) => turn.id === anchorId || turn.replyIds.includes(anchorId),
		);
		if (anchored) return anchored.id;
	}
	const visible = new Set(visibleMessageIds);
	for (let index = turns.length - 1; index >= 0; index -= 1) {
		const turn = turns[index];
		if (visible.has(turn.id) || turn.replyIds.some((id) => visible.has(id))) {
			return turn.id;
		}
	}
	return turns[turns.length - 1]?.id ?? null;
}

export function turnTickTop(index: number, tickSize = 10, gap = 2): string {
	return `${index * (tickSize + gap) + tickSize / 2}px`;
}
