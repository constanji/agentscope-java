import type { Msg } from '@agentscope-ai/agentscope/message';
import { describe, expect, it } from 'vitest';

import {
	activeTurnId,
	buildConversationTurns,
	flattenOutlineMarkdown,
	MIN_TICK_OPACITY,
	MIN_TICK_WIDTH_PX,
	tickOpacity,
	tickWidthPx,
	turnTickTop,
} from './conversationTurns';

function text(id: string, role: Msg['role'], value: string): Msg {
	return {
		id,
		name: role === 'user' ? 'user' : 'assistant',
		role,
		created_at: '2026-08-27T08:00:00.000Z',
		content: [{ type: 'text', text: value }],
	} as Msg;
}

describe('buildConversationTurns', () => {
	it('groups assistant replies under the preceding user message', () => {
		const turns = buildConversationTurns([
			text('u1', 'user', '把算子巡检合到 T5'),
			text('a1', 'assistant', '已将「算子巡检」合并到 T5 业务。'),
			text('u2', 'user', '再看下知识库'),
			text('a2', 'assistant', '知识库分类已更新。'),
		]);
		expect(turns).toHaveLength(2);
		expect(turns[0]).toMatchObject({
			id: 'u1',
			replyIds: ['a1'],
			title: '把算子巡检合到 T5',
			overview: '已将「算子巡检」合并到 T5 业务。',
		});
		expect(turns[1].id).toBe('u2');
		expect(turns[1].replyIds).toEqual(['a2']);
	});

	it('groups a physically later sibling under its original user turn', () => {
		const turns = buildConversationTurns([
			text('u1', 'user', '第一问'),
			{
				...text('a1', 'assistant', '答一'),
				metadata: { turn_id: 'u1', revision_index: 1 },
			} as Msg,
			text('u2', 'user', '第二问'),
			text('a2', 'assistant', '答二'),
			{
				...text('a1b', 'assistant', '答一改'),
				metadata: { turn_id: 'u1', revision_index: 2 },
			} as Msg,
		]);
		expect(turns).toHaveLength(2);
		expect(turns[0].replyIds).toEqual(['a1', 'a1b']);
		expect(turns[0].overview).toBe('答一改');
		expect(turns[1].replyIds).toEqual(['a2']);
	});
});

describe('flattenOutlineMarkdown', () => {
	it('inlines fenced code so the preview is not an empty box', () => {
		expect(
			flattenOutlineMarkdown(
				'我的工作区目录是：\n\n```\n/Users/me/workspace\n```\n\n当前结构如下：\n\n```text\ndata/\nskills/\n```',
			),
		).toBe('我的工作区目录是：\n\n/Users/me/workspace\n\n当前结构如下：\n\ndata/\nskills/');
	});
});

describe('tick fisheye', () => {
	it('is longest at the focused turn and tapers away', () => {
		expect(tickWidthPx(0)).toBe(28);
		expect(tickWidthPx(0)).toBeGreaterThan(tickWidthPx(1));
		expect(tickWidthPx(1)).toBeGreaterThan(tickWidthPx(2));
		expect(tickOpacity(0)).toBeGreaterThan(tickOpacity(2));
	});

	it('does not shrink or fade distant ticks below a visible floor', () => {
		expect(tickWidthPx(20)).toBe(MIN_TICK_WIDTH_PX);
		expect(tickOpacity(20)).toBe(MIN_TICK_OPACITY);
		expect(tickWidthPx(20)).toBeGreaterThanOrEqual(12);
		expect(tickOpacity(20)).toBeGreaterThanOrEqual(0.5);
	});
});

describe('activeTurnId', () => {
	const turns = buildConversationTurns([
		text('u1', 'user', '一'),
		text('a1', 'assistant', '答一'),
		text('u2', 'user', '二'),
		text('a2', 'assistant', '答二'),
	]);

	it('prefers the turn that owns the current scroll anchor', () => {
		expect(activeTurnId(turns, ['u1', 'a1'], 'a2')).toBe('u2');
	});

	it('falls back to the last visible turn', () => {
		expect(activeTurnId(turns, ['u1', 'a1'], null)).toBe('u1');
	});
});

describe('turnTickTop', () => {
	it('places ticks from the start of a centered stack', () => {
		expect(turnTickTop(0)).toBe('5px');
		expect(turnTickTop(2, 10, 2)).toBe('29px');
	});
});
