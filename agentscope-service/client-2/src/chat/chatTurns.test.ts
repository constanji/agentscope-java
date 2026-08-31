import type { Msg } from '@agentscope-ai/agentscope/message';
import { describe, expect, it } from 'vitest';

import { groupChatTurns, latestReply, selectedReplyId } from './chatTurns';

function msg(id: string, role: Msg['role'], extra?: Partial<Msg>): Msg {
	return {
		id,
		name: role,
		role,
		created_at: '2026-08-28T10:00:00.000Z',
		content: [{ type: 'text', text: id }],
		...extra,
	} as Msg;
}

describe('groupChatTurns', () => {
	it('keeps a later sibling on the original user turn', () => {
		const turns = groupChatTurns([
			msg('u1', 'user'),
			msg('a1', 'assistant', { metadata: { turn_id: 'u1', revision_index: 1 } }),
			msg('u2', 'user'),
			msg('a2', 'assistant', { metadata: { turn_id: 'u2', revision_index: 1 } }),
			msg('a1b', 'assistant', { metadata: { turn_id: 'u1', revision_index: 2 } }),
		]);
		expect(turns.map((turn) => turn.turnId)).toEqual(['u1', 'u2']);
		expect(turns[0].replies.map((item) => item.id)).toEqual(['a1', 'a1b']);
		expect(latestReply(turns[0])?.id).toBe('a1b');
	});

	it('selects a live reply over a historic viewer pick', () => {
		const turns = groupChatTurns([
			msg('u1', 'user'),
			msg('a1', 'assistant', {
				metadata: { turn_id: 'u1', revision_index: 1 },
				finished_at: '2026-08-28T10:00:01.000Z',
			}),
			msg('a2', 'assistant', { metadata: { turn_id: 'u1', revision_index: 2 } }),
		]);
		expect(selectedReplyId(turns[0], { u1: 'a1' })).toBe('a2');
	});
});
