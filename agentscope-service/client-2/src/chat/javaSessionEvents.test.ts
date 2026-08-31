import { describe, expect, it } from 'vitest';
import type { SessionEvent } from '@web/api';
import {
  mergeSessionEventsBySeq,
  normalizeSessionEvent,
  projectRuntimeEvents,
  projectToClientMsgs,
  titleFromEvents,
} from './javaSessionEvents';

function evt(
  partial: Partial<SessionEvent> & Pick<SessionEvent, 'id' | 'seq' | 'type'>,
): SessionEvent {
  return {
    sessionId: 'sess_1',
    createdAt: 1_700_000_000_000 + (partial.seq ?? 0),
    payload: {},
    ...partial,
  };
}

describe('normalizeSessionEvent', () => {
  it('maps user.message / agent.message / agent.thinking', () => {
    expect(normalizeSessionEvent(evt({ id: '1', seq: 1, type: 'user.message', payload: { text: 'Hi' } }))).toMatchObject({
      kind: 'user_message',
      text: 'Hi',
    });
    expect(
      normalizeSessionEvent(evt({ id: '2', seq: 2, type: 'agent.message', payload: { text: 'Hello' } })),
    ).toMatchObject({ kind: 'agent_message', text: 'Hello' });
    expect(
      normalizeSessionEvent(evt({ id: '3', seq: 3, type: 'agent.thinking', payload: { text: '...' } })),
    ).toMatchObject({ kind: 'agent_thinking', text: '...' });
  });

  it('maps event_delta previews for message and thinking', () => {
    const delta = normalizeSessionEvent(
      evt({
        id: 'd1',
        seq: 4,
        type: 'event_delta',
        payload: { event_id: 'evt_msg', type: 'agent.message', delta: 'Hel' },
      }),
    );
    expect(delta).toMatchObject({ kind: 'agent_message', id: 'evt_msg', text: 'Hel', preview: true });
  });

  it('maps tool use/result and HITL requires_action with toolUseId', () => {
    expect(
      normalizeSessionEvent(
        evt({
          id: 't1',
          seq: 5,
          type: 'agent.tool_use',
          payload: { id: 'call_1', name: 'write_file', input: { path: 'a.txt' } },
        }),
      ),
    ).toMatchObject({ kind: 'tool_use', toolUseId: 'call_1', toolName: 'write_file' });

    expect(
      normalizeSessionEvent(
        evt({
          id: 't2',
          seq: 6,
          type: 'agent.tool_result',
          payload: { tool_use_id: 'call_1', output: 'ok' },
        }),
      ),
    ).toMatchObject({ kind: 'tool_result', toolUseId: 'call_1', output: 'ok' });

    expect(
      normalizeSessionEvent(
        evt({
          id: 'h1',
          seq: 7,
          type: 'session.requires_action',
          payload: { toolUseId: 'call_1', toolName: 'write_file' },
        }),
      ),
    ).toMatchObject({ kind: 'requires_action', toolUseId: 'call_1' });
  });

  it('keeps unknown events as unknown without throwing', () => {
    expect(
      normalizeSessionEvent(evt({ id: 'u1', seq: 8, type: 'agent.mcp_tool_use' })),
    ).toMatchObject({ kind: 'unknown', type: 'agent.mcp_tool_use' });
  });
});

describe('mergeSessionEventsBySeq', () => {
  it('dedupes by seq:id and sorts ascending', () => {
    const a = evt({ id: 'a', seq: 2, type: 'agent.message' });
    const b = evt({ id: 'b', seq: 1, type: 'user.message' });
    const dup = evt({ id: 'a', seq: 2, type: 'agent.message', payload: { text: 'newer' } });
    const merged = mergeSessionEventsBySeq([a, b, dup]);
    expect(merged.map((e) => e.id)).toEqual(['b', 'a']);
    expect(merged[1].payload?.text).toBe('newer');
  });
});

describe('projectRuntimeEvents', () => {
  it('builds user + thinking + text + tool pairing', () => {
    const state = projectRuntimeEvents([
      evt({ id: 'u', seq: 1, type: 'user.message', payload: { text: 'Write a file' } }),
      evt({ id: 's1', seq: 2, type: 'session.status_running' }),
      evt({ id: 'th', seq: 3, type: 'agent.thinking', payload: { text: 'plan' } }),
      evt({
        id: 'tu',
        seq: 4,
        type: 'agent.tool_use',
        payload: { id: 'call_1', name: 'write_file', input: { path: 'x' } },
      }),
      evt({
        id: 'tr',
        seq: 5,
        type: 'agent.tool_result',
        payload: { tool_use_id: 'call_1', output: 'written' },
      }),
      evt({ id: 'am', seq: 6, type: 'agent.message', payload: { text: 'Done' } }),
      evt({ id: 's2', seq: 7, type: 'session.status_idle' }),
    ]);

    expect(state.messages).toHaveLength(2);
    expect(state.messages[0].role).toBe('user');
    expect(state.messages[1].role).toBe('assistant');
    expect(state.messages[1].blocks.map((b) => b.kind)).toEqual(['thinking', 'tool', 'text']);
    const tool = state.messages[1].blocks.find((b) => b.kind === 'tool');
    expect(tool).toMatchObject({ kind: 'tool', id: 'call_1', result: 'written', state: 'finished' });
    expect(state.phase).toBe('idle');
    expect(state.lastSeq).toBe(7);
  });

  it('surfaces pending confirmation from session.requires_action', () => {
    const state = projectRuntimeEvents([
      evt({ id: 'u', seq: 1, type: 'user.message', payload: { text: 'Delete' } }),
      evt({
        id: 'tu',
        seq: 2,
        type: 'agent.tool_use',
        payload: { id: 'call_x', name: 'bash' },
      }),
      evt({
        id: 'ra',
        seq: 3,
        type: 'session.requires_action',
        payload: { toolUseId: 'call_x', toolName: 'bash', input: { cmd: 'rm' } },
      }),
    ]);
    expect(state.pendingConfirmation).toEqual({
      toolUseId: 'call_x',
      toolName: 'bash',
      input: { cmd: 'rm' },
    });
    expect(state.phase).toBe('streaming');
  });

  it('appends event_delta previews into the same block id', () => {
    const state = projectRuntimeEvents([
      evt({ id: 'u', seq: 1, type: 'user.message', payload: { text: 'Hi' } }),
      evt({
        id: 'es',
        seq: 2,
        type: 'event_start',
        payload: { event_id: 'evt_msg', type: 'agent.message' },
      }),
      evt({
        id: 'ed1',
        seq: 3,
        type: 'event_delta',
        payload: { event_id: 'evt_msg', type: 'agent.message', delta: 'Hel' },
      }),
      evt({
        id: 'ed2',
        seq: 4,
        type: 'event_delta',
        payload: { event_id: 'evt_msg', type: 'agent.message', delta: 'lo' },
      }),
      evt({
        id: 'evt_msg',
        seq: 5,
        type: 'agent.message',
        payload: { text: 'Hello' },
      }),
    ]);
    const text = state.messages[1].blocks.find((b) => b.kind === 'text');
    expect(text).toMatchObject({ kind: 'text', id: 'evt_msg', text: 'Hello' });
  });

  it('keeps messages after session.error and interrupted', () => {
    const withError = projectRuntimeEvents([
      evt({ id: 'u', seq: 1, type: 'user.message', payload: { text: 'Hi' } }),
      evt({ id: 'am', seq: 2, type: 'agent.message', payload: { text: 'partial' } }),
      evt({
        id: 'err',
        seq: 3,
        type: 'session.error',
        payload: { error: { code: 'turn_failed', message: 'boom' } },
      }),
    ]);
    expect(withError.messages.some((m) => m.role === 'assistant')).toBe(true);
    expect(withError.messages.some((m) => m.role === 'error')).toBe(true);
    expect(withError.phase).toBe('idle');

    const interrupted = projectRuntimeEvents([
      evt({ id: 'u', seq: 1, type: 'user.message', payload: { text: 'Hi' } }),
      evt({ id: 'am', seq: 2, type: 'agent.message', payload: { text: 'partial' } }),
      evt({ id: 'i', seq: 3, type: 'session.interrupted' }),
    ]);
    expect(interrupted.messages[1].closed).toBe(true);
    expect(interrupted.phase).toBe('idle');
  });
});

describe('titleFromEvents', () => {
  it('uses first user.message text', () => {
    expect(
      titleFromEvents([
        evt({ id: 'u', seq: 1, type: 'user.message', payload: { text: 'Hello world' } }),
      ]),
    ).toBe('Hello world');
  });
});

describe('projectToClientMsgs', () => {
  it('maps user/assistant/tool asking into agentscope Msg blocks', () => {
    const state = projectRuntimeEvents([
      evt({ id: 'u', seq: 1, type: 'user.message', payload: { text: 'Delete' } }),
      evt({
        id: 'tu',
        seq: 2,
        type: 'agent.tool_use',
        payload: { id: 'call_x', name: 'bash', input: { cmd: 'rm' } },
      }),
      evt({
        id: 'ra',
        seq: 3,
        type: 'session.requires_action',
        payload: { toolUseId: 'call_x', toolName: 'bash' },
      }),
    ]);
    const msgs = projectToClientMsgs(state.messages);
    expect(msgs[0]?.role).toBe('user');
    expect(msgs[1]?.role).toBe('assistant');
    const tool = msgs[1]?.content.find((b) => b.type === 'tool_call');
    expect(tool).toMatchObject({ type: 'tool_call', id: 'call_x', state: 'asking' });
  });
});
