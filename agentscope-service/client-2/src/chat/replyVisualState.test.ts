import { ReplyFinishedReason } from '@agentscope-ai/agentscope/event';
import type { Msg, ToolCallBlock } from '@agentscope-ai/agentscope/message';
import { describe, expect, it } from 'vitest';

import { PENDING_REPLY_ID, projectReplyVisualState } from './replyVisualState';

function msg(partial: Partial<Msg> & { content?: Msg['content'] }): Msg {
	return {
		id: 'reply-1',
		name: 'assistant',
		role: 'assistant',
		created_at: '2026-08-27T08:00:00.000Z',
		content: [],
		...partial,
	} as Msg;
}

function tool(state: ToolCallBlock['state'], name = 'Read'): ToolCallBlock {
	return {
		type: 'tool_call',
		id: 'call-1',
		name,
		input: '{}',
		state,
		created_at: '2026-08-27T08:00:00.000Z',
	};
}

describe('projectReplyVisualState', () => {
	it('shows queued placeholder for empty streaming assistant', () => {
		const snap = projectReplyVisualState({
			message: msg({ id: PENDING_REPLY_ID }),
			phase: 'streaming',
			now: Date.parse('2026-08-27T08:00:00.400Z'),
		});
		expect(snap.state).toBe('queued');
		expect(snap.emptyContent).toBe(true);
		expect(snap.showSkeleton).toBe(true);
		expect(snap.titleKey).toBe('reply.preparing');
	});

	it('does not show skeleton in the first 300ms', () => {
		const snap = projectReplyVisualState({
			message: msg({ id: PENDING_REPLY_ID }),
			phase: 'streaming',
			now: Date.parse('2026-08-27T08:00:00.200Z'),
		});
		expect(snap.showSkeleton).toBe(false);
		expect(snap.showStageDetail).toBe(false);
	});

	it('promotes queued state to model calling when MODEL_CALL_START is known', () => {
		const snap = projectReplyVisualState({
			message: msg({}),
			phase: 'streaming',
			modelName: 'deepseek-v4-pro',
		});
		expect(snap.titleKey).toBe('reply.callingModel');
		expect(snap.titleParams).toEqual({ name: 'deepseek-v4-pro' });
	});

	it('maps thinking without text', () => {
		const snap = projectReplyVisualState({
			message: msg({
				content: [{ type: 'thinking', id: 't', thinking: '…', created_at: '2026-08-27T08:00:00.000Z' }],
			}),
			phase: 'streaming',
		});
		expect(snap.state).toBe('thinking');
	});

	it('maps generating when text exists', () => {
		const snap = projectReplyVisualState({
			message: msg({
				content: [{ type: 'text', id: 'x', text: 'hello', created_at: '2026-08-27T08:00:00.000Z' }],
			}),
			phase: 'streaming',
		});
		expect(snap.state).toBe('generating');
	});

	it('pairs asking tools as awaiting-confirm', () => {
		const snap = projectReplyVisualState({
			message: msg({ content: [tool('asking', 'Bash')] }),
			phase: 'streaming',
		});
		expect(snap.state).toBe('awaiting-confirm');
		expect(snap.toolName).toBe('Bash');
	});

	it('maps submitted tools and REQUIRE_EXTERNAL_EXECUTION as awaiting-external', () => {
		expect(
			projectReplyVisualState({
				message: msg({ content: [tool('submitted')] }),
				phase: 'streaming',
			}).state,
		).toBe('awaiting-external');
		expect(
			projectReplyVisualState({
				message: msg({}),
				phase: 'streaming',
				lastEventType: 'REQUIRE_EXTERNAL_EXECUTION',
			}).state,
		).toBe('awaiting-external');
	});

	it('keeps disconnected while reconnecting without clearing content', () => {
		const snap = projectReplyVisualState({
			message: msg({
				content: [{ type: 'text', id: 'x', text: 'kept', created_at: '2026-08-27T08:00:00.000Z' }],
			}),
			phase: 'streaming',
			connectionState: 'reconnecting',
			reconnectCount: 2,
		});
		expect(snap.state).toBe('disconnected');
		expect(snap.emptyContent).toBe(false);
	});

	it('maps error and interrupted finished reasons', () => {
		expect(
			projectReplyVisualState({
				message: msg({ finished_reason: ReplyFinishedReason.ERROR, finished_at: '2026-08-27T08:00:02.000Z' }),
				phase: 'idle',
			}).state,
		).toBe('error');
		expect(
			projectReplyVisualState({
				message: msg({
					finished_reason: ReplyFinishedReason.INTERRUPTED,
					finished_at: '2026-08-27T08:00:02.000Z',
				}),
				phase: 'idle',
			}).titleKey,
		).toBe('reply.stopped');
	});

	it('does not duplicate a second running state when phase is interrupting', () => {
		const snap = projectReplyVisualState({
			message: msg({ content: [tool('pending')] }),
			phase: 'interrupting',
		});
		expect(snap.state).toBe('interrupting');
	});
});
