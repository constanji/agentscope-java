import type { SessionEvent } from '@web/api';
import { ReplyFinishedReason, ErrorType } from '@agentscope-ai/agentscope/event';
import {
  AssistantMsg,
  SystemMsg,
  UserMsg,
  type ContentBlock as AgentscopeContentBlock,
  type Msg,
} from '@agentscope-ai/agentscope/message';

export type ReplyPhase = 'idle' | 'streaming' | 'interrupting';
export type StreamConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'error';

export type ContentBlock =
  | { kind: 'text'; id: string; text: string }
  | { kind: 'thinking'; id: string; text: string }
  | {
      kind: 'tool';
      id: string;
      toolName: string;
      input?: string;
      result?: string;
      state: 'running' | 'asking' | 'finished';
    };

export type TimelineMessage = {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'error';
  blocks: ContentBlock[];
  pending?: boolean;
  closed?: boolean;
  createdAt: number;
  /** Wall clock when the assistant turn closed (idle / error / interrupt). */
  finishedAt?: number;
  /** Populated from session.error so the assistant bubble can render the failure. */
  error?: string;
};

export type PendingConfirmation = {
  toolUseId: string;
  toolName: string;
  input?: Record<string, unknown>;
};

export type MessageTimelineState = {
  messages: TimelineMessage[];
  phase: ReplyPhase;
  pendingConfirmation: PendingConfirmation | null;
  lastSeq: number;
  lastEventType: string | null;
  errorMessage: string | null;
};

export type RuntimeEvent =
  | { kind: 'user_message'; id: string; seq: number; text: string; createdAt: number }
  | { kind: 'agent_message'; id: string; seq: number; text: string; createdAt: number; preview?: boolean }
  | { kind: 'agent_thinking'; id: string; seq: number; text: string; createdAt: number; preview?: boolean }
  | {
      kind: 'tool_use';
      id: string;
      seq: number;
      toolUseId: string;
      toolName: string;
      input?: Record<string, unknown>;
      createdAt: number;
    }
  | {
      kind: 'tool_result';
      id: string;
      seq: number;
      toolUseId: string;
      output: string;
      createdAt: number;
    }
  | {
      kind: 'requires_action';
      id: string;
      seq: number;
      toolUseId: string;
      toolName: string;
      input?: Record<string, unknown>;
      createdAt: number;
    }
  | {
      kind: 'status';
      id: string;
      seq: number;
      status: 'running' | 'idle' | 'requires_action' | 'terminated' | 'other';
      createdAt: number;
    }
  | { kind: 'error'; id: string; seq: number; message: string; createdAt: number }
  | { kind: 'interrupted'; id: string; seq: number; createdAt: number }
  | { kind: 'regenerate'; id: string; seq: number; createdAt: number }
  | { kind: 'unknown'; id: string; seq: number; type: string; createdAt: number };

function payloadText(payload?: Record<string, unknown>): string {
  if (!payload) return '';
  const text = payload.text ?? payload.message ?? payload.content;
  if (typeof text === 'string') return text;
  if (Array.isArray(text)) {
    return text
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part) {
          return String((part as { text?: unknown }).text ?? '');
        }
        return '';
      })
      .join('');
  }
  return text != null ? String(text) : '';
}

function errorText(payload?: Record<string, unknown>): string {
  const raw = payload?.error;
  const err = (typeof raw === 'object' && raw != null ? raw : {}) as Record<string, unknown>;
  const code = err.code != null ? String(err.code) : '';
  const message = err.message != null ? String(err.message) : payloadText(payload);
  const label = code ? `[${code}]` : '[error]';
  return `${label} ${message || 'Session turn failed'}`.trim();
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value != null ? (value as Record<string, unknown>) : undefined;
}

/**
 * Normalize an official SessionEvent into an internal RuntimeEvent.
 * Unknown types become `unknown` and must not break the stream.
 */
export function normalizeSessionEvent(event: SessionEvent): RuntimeEvent {
  const createdAt = event.createdAt ?? Date.now();
  const base = { id: event.id, seq: event.seq, createdAt };
  const payload = event.payload ?? {};

  switch (event.type) {
    case 'user.message':
      return { kind: 'user_message', ...base, text: payloadText(payload) };

    case 'user.regenerate':
      return { kind: 'regenerate', ...base };

    case 'agent.message':
      return { kind: 'agent_message', ...base, text: payloadText(payload) };

    case 'agent.thinking':
      return { kind: 'agent_thinking', ...base, text: payloadText(payload) };

    case 'event_start': {
      const targetType = String(payload.type ?? '');
      const eventId = String(payload.event_id ?? event.id);
      if (targetType === 'agent.message') {
        return { kind: 'agent_message', id: eventId, seq: event.seq, text: '', createdAt, preview: true };
      }
      if (targetType === 'agent.thinking') {
        return { kind: 'agent_thinking', id: eventId, seq: event.seq, text: '', createdAt, preview: true };
      }
      return { kind: 'unknown', ...base, type: event.type };
    }

    case 'event_delta': {
      const targetType = String(payload.type ?? '');
      const eventId = String(payload.event_id ?? event.id);
      const delta = String(payload.delta ?? '');
      if (targetType === 'agent.message') {
        return { kind: 'agent_message', id: eventId, seq: event.seq, text: delta, createdAt, preview: true };
      }
      if (targetType === 'agent.thinking') {
        return { kind: 'agent_thinking', id: eventId, seq: event.seq, text: delta, createdAt, preview: true };
      }
      return { kind: 'unknown', ...base, type: event.type };
    }

    case 'agent.tool_use': {
      const toolUseId = String(
        payload.id ?? payload.toolCallId ?? payload.tool_use_id ?? payload.toolUseId ?? event.id,
      );
      const toolName = String(payload.name ?? payload.toolName ?? 'tool');
      const input = asRecord(payload.input);
      return { kind: 'tool_use', ...base, toolUseId, toolName, input };
    }

    case 'agent.tool_result': {
      const toolUseId = String(
        payload.tool_use_id ?? payload.toolCallId ?? payload.toolUseId ?? payload.id ?? '',
      );
      const output =
        payload.output != null
          ? String(payload.output)
          : payload.content != null
            ? String(payload.content)
            : payloadText(payload);
      return { kind: 'tool_result', ...base, toolUseId, output };
    }

    case 'session.requires_action': {
      const toolUseId = String(payload.toolUseId ?? payload.tool_use_id ?? '');
      const toolName = String(payload.toolName ?? payload.tool_name ?? 'tool');
      const input = asRecord(payload.input);
      return { kind: 'requires_action', ...base, toolUseId, toolName, input };
    }

    case 'session.status_running':
      return { kind: 'status', ...base, status: 'running' };
    case 'session.status_idle':
      return { kind: 'status', ...base, status: 'idle' };
    case 'session.status_requires_action': {
      const stop = asRecord(payload.stopReason) ?? asRecord(payload.stop_reason);
      const toolUseId = String(
        stop?.toolUseId ?? stop?.tool_use_id ?? payload.toolUseId ?? payload.tool_use_id ?? '',
      );
      if (toolUseId) {
        return {
          kind: 'requires_action',
          ...base,
          toolUseId,
          toolName: String(stop?.toolName ?? stop?.tool_name ?? payload.toolName ?? 'tool'),
          input: asRecord(stop?.input) ?? asRecord(payload.input),
        };
      }
      return { kind: 'status', ...base, status: 'requires_action' };
    }
    case 'session.status_terminated':
      return { kind: 'status', ...base, status: 'terminated' };
    case 'session.status_created':
    case 'session.status_archived':
    case 'session.status_rescheduled':
    case 'session.updated':
      return { kind: 'status', ...base, status: 'other' };

    case 'session.error':
      return { kind: 'error', ...base, message: errorText(payload) };

    case 'session.interrupted':
      return { kind: 'interrupted', ...base };

    default:
      return { kind: 'unknown', ...base, type: event.type };
  }
}

/** Merge by seq ascending; later events with the same seq/id replace earlier ones. */
export function mergeSessionEventsBySeq(events: SessionEvent[]): SessionEvent[] {
  const byKey = new Map<string, SessionEvent>();
  for (const event of events) {
    const key = `${event.seq}:${event.id}`;
    byKey.set(key, event);
  }
  return [...byKey.values()].sort((a, b) => a.seq - b.seq || a.createdAt - b.createdAt);
}

function emptyState(): MessageTimelineState {
  return {
    messages: [],
    phase: 'idle',
    pendingConfirmation: null,
    lastSeq: 0,
    lastEventType: null,
    errorMessage: null,
  };
}

function closeOpenAssistant(messages: TimelineMessage[], finishedAt: number): void {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg.role === 'assistant' && !msg.closed) {
      msg.pending = false;
      msg.closed = true;
      msg.finishedAt = Math.max(finishedAt, msg.createdAt);
      return;
    }
  }
}

function ensureOpenAssistant(messages: TimelineMessage[], seedId: string, createdAt: number): TimelineMessage {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg.role === 'assistant' && !msg.closed) {
      msg.pending = true;
      return msg;
    }
  }
  const msg: TimelineMessage = {
    id: `${seedId}-turn`,
    role: 'assistant',
    blocks: [],
    pending: true,
    createdAt,
  };
  messages.push(msg);
  return msg;
}

function upsertTextLike(
  msg: TimelineMessage,
  kind: 'text' | 'thinking',
  id: string,
  text: string,
  append: boolean,
): void {
  const idx = msg.blocks.findIndex((b) => b.kind === kind && b.id === id);
  if (idx >= 0) {
    const prev = msg.blocks[idx];
    if (prev.kind === kind) {
      msg.blocks[idx] = {
        ...prev,
        text: append ? prev.text + text : text || prev.text,
      };
    }
    return;
  }
  msg.blocks.push({ kind, id, text });
}

/**
 * Project ordered SessionEvents into timeline state for the workbench UI.
 */
export function projectRuntimeEvents(events: SessionEvent[]): MessageTimelineState {
  const ordered = mergeSessionEventsBySeq(events);
  const state = emptyState();
  const messages = state.messages;
  let lastEventAt = 0;

  for (const raw of ordered) {
    if (raw.seq > state.lastSeq) state.lastSeq = raw.seq;
    state.lastEventType = raw.type;
    const evt = normalizeSessionEvent(raw);
    lastEventAt = evt.createdAt || lastEventAt;

    switch (evt.kind) {
      case 'user_message': {
        closeOpenAssistant(messages, evt.createdAt);
        state.pendingConfirmation = null;
        messages.push({
          id: evt.id,
          role: 'user',
          blocks: [{ kind: 'text', id: evt.id, text: evt.text }],
          createdAt: evt.createdAt,
        });
        break;
      }
      case 'regenerate': {
        // Sibling assistant under the same user bubble — close the previous
        // revision so the next agent events open a new one.
        closeOpenAssistant(messages, evt.createdAt);
        state.pendingConfirmation = null;
        state.phase = 'streaming';
        break;
      }
      case 'agent_message': {
        const msg = ensureOpenAssistant(messages, evt.id, evt.createdAt);
        upsertTextLike(msg, 'text', evt.id, evt.text, Boolean(evt.preview));
        break;
      }
      case 'agent_thinking': {
        const msg = ensureOpenAssistant(messages, evt.id, evt.createdAt);
        upsertTextLike(msg, 'thinking', evt.id, evt.text, Boolean(evt.preview));
        break;
      }
      case 'tool_use': {
        const msg = ensureOpenAssistant(messages, evt.id, evt.createdAt);
        const existing = msg.blocks.findIndex((b) => b.kind === 'tool' && b.id === evt.toolUseId);
        const block: ContentBlock = {
          kind: 'tool',
          id: evt.toolUseId,
          toolName: evt.toolName,
          input: evt.input != null ? JSON.stringify(evt.input, null, 2) : undefined,
          state: 'running',
        };
        if (existing >= 0) msg.blocks[existing] = block;
        else msg.blocks.push(block);
        break;
      }
      case 'tool_result': {
        for (const msg of messages) {
          const idx = msg.blocks.findIndex((b) => b.kind === 'tool' && b.id === evt.toolUseId);
          if (idx >= 0) {
            const prev = msg.blocks[idx];
            if (prev.kind === 'tool') {
              msg.blocks[idx] = { ...prev, result: evt.output, state: 'finished' };
            }
            break;
          }
        }
        break;
      }
      case 'requires_action': {
        state.phase = 'streaming';
        if (evt.toolUseId) {
          state.pendingConfirmation = {
            toolUseId: evt.toolUseId,
            toolName: evt.toolName,
            input: evt.input,
          };
          for (const msg of messages) {
            const idx = msg.blocks.findIndex((b) => b.kind === 'tool' && b.id === evt.toolUseId);
            if (idx >= 0) {
              const prev = msg.blocks[idx];
              if (prev.kind === 'tool') {
                msg.blocks[idx] = { ...prev, state: 'asking' };
              }
              break;
            }
          }
        }
        break;
      }
      case 'status': {
        if (evt.status === 'running' || evt.status === 'requires_action') {
          state.phase = 'streaming';
          for (let i = messages.length - 1; i >= 0; i -= 1) {
            if (messages[i].role === 'assistant' && !messages[i].closed) {
              messages[i].pending = evt.status === 'running';
              break;
            }
          }
        } else if (evt.status === 'idle' || evt.status === 'terminated') {
          if (state.phase !== 'interrupting') state.phase = 'idle';
          state.pendingConfirmation = null;
          closeOpenAssistant(messages, evt.createdAt);
        }
        break;
      }
      case 'error': {
        state.phase = 'idle';
        state.pendingConfirmation = null;
        state.errorMessage = evt.message;
        let assistant: TimelineMessage | undefined;
        for (let i = messages.length - 1; i >= 0; i -= 1) {
          if (messages[i].role === 'assistant') {
            assistant = messages[i];
            break;
          }
        }
        if (!assistant) {
          assistant = {
            id: `${evt.id}-turn`,
            role: 'assistant',
            blocks: [],
            createdAt: evt.createdAt,
          };
          messages.push(assistant);
        }
        assistant.pending = false;
        assistant.closed = true;
        assistant.finishedAt = Math.max(evt.createdAt, assistant.createdAt);
        assistant.error = evt.message;
        messages.push({
          id: evt.id,
          role: 'error',
          blocks: [{ kind: 'text', id: evt.id, text: evt.message }],
          createdAt: evt.createdAt,
        });
        break;
      }
      case 'interrupted': {
        state.phase = 'idle';
        state.pendingConfirmation = null;
        for (let i = messages.length - 1; i >= 0; i -= 1) {
          if (messages[i].role === 'assistant') {
            messages[i].pending = false;
            messages[i].closed = true;
            messages[i].finishedAt = Math.max(evt.createdAt, messages[i].createdAt);
            break;
          }
        }
        break;
      }
      case 'unknown':
        // Intentionally ignore — do not break the stream.
        console.debug('[javaSessionEvents] unknown event type', evt.type, evt.id);
        break;
    }
  }

  if (state.phase === 'idle') {
    closeOpenAssistant(messages, lastEventAt);
  }

  return state;
}

export function titleFromEvents(events: SessionEvent[]): string {
  for (const event of mergeSessionEventsBySeq(events)) {
    if (event.type === 'user.message') {
      const text = payloadText(event.payload).trim();
      if (text) return text.length > 48 ? `${text.slice(0, 48)}…` : text;
    }
  }
  return '新会话';
}

/**
 * Map projected timeline messages onto `@agentscope-ai/agentscope` Msg so
 * existing MessageTimeline / ConfirmCard / ASMessageBubble keep working.
 */
export function projectToClientMsgs(
  messages: TimelineMessage[],
  agentName = 'assistant',
): Msg[] {
  const out: Msg[] = [];
  for (const message of messages) {
    const created_at = new Date(message.createdAt).toISOString();
    const finished_at = new Date(message.finishedAt ?? message.createdAt).toISOString();
    if (message.role === 'user') {
      const text = message.blocks
        .filter((b): b is Extract<ContentBlock, { kind: 'text' }> => b.kind === 'text')
        .map((b) => b.text)
        .join('\n');
      out.push(
        UserMsg({
          id: message.id,
          name: 'user',
          content: text,
          created_at,
          finished_at: created_at,
        }),
      );
      continue;
    }

    if (message.role === 'error' || message.role === 'system') {
      const text = message.blocks
        .filter((b): b is Extract<ContentBlock, { kind: 'text' }> => b.kind === 'text')
        .map((b) => b.text)
        .join('\n');
      out.push(
        SystemMsg({
          id: message.id,
          name: 'system',
          content: text || 'Session error',
          created_at,
          finished_at: created_at,
        }),
      );
      continue;
    }

    // assistant
    const content: AgentscopeContentBlock[] = [];
    for (const block of message.blocks) {
      if (block.kind === 'thinking') {
        content.push({
          type: 'thinking',
          id: block.id,
          thinking: block.text,
          created_at,
          finished_at: message.closed ? finished_at : null,
        });
      } else if (block.kind === 'text') {
        content.push({
          type: 'text',
          id: block.id,
          text: block.text,
          created_at,
          finished_at: message.closed ? finished_at : null,
        });
      } else if (block.kind === 'tool') {
        let inputObj: Record<string, unknown> = {};
        if (block.input) {
          try {
            inputObj = JSON.parse(block.input) as Record<string, unknown>;
          } catch {
            inputObj = { raw: block.input };
          }
        }
        const toolState =
          block.state === 'asking'
            ? 'asking'
            : block.state === 'finished'
              ? 'finished'
              : 'pending';
        content.push({
          type: 'tool_call',
          id: block.id,
          name: block.toolName,
          input: JSON.stringify(inputObj),
          state: toolState,
          created_at,
          finished_at: block.state === 'finished' ? created_at : null,
        });
        if (block.result != null) {
          // Must share the tool_call id so ASMessageBubble.groupToolCalls can
          // pair them. A suffixed id becomes an orphan group ("调用 1 次工具")
          // stacked on top of the still-running call.
          content.push({
            type: 'tool_result',
            id: block.id,
            name: block.toolName,
            output: block.result,
            state: 'success',
            created_at,
            finished_at: created_at,
          });
        }
      }
    }

    const msg = AssistantMsg({
      id: message.id,
      name: agentName,
      content,
      created_at,
    });
    if (message.error) {
      msg.finished_at = finished_at;
      msg.finished_reason = ReplyFinishedReason.ERROR;
      msg.error = { type: ErrorType.UNKNOWN, message: message.error };
    } else if (message.closed && !message.pending) {
      msg.finished_at = finished_at;
      msg.finished_reason = ReplyFinishedReason.COMPLETED;
    }
    out.push(msg);
  }
  stampTurnMetadata(out);
  return out;
}

/** Infer turn_id / revision_index so regenerate siblings group without backend stamps. */
function stampTurnMetadata(msgs: Msg[]): void {
  let lastUserId: string | null = null;
  let revision = 0;
  for (const msg of msgs) {
    if (msg.role === 'user') {
      lastUserId = msg.id;
      revision = 0;
      continue;
    }
    if (msg.role !== 'assistant' || !lastUserId) continue;
    revision += 1;
    const existingTurn = msg.metadata?.turn_id;
    const turnId = typeof existingTurn === 'string' && existingTurn ? existingTurn : lastUserId;
    const existingRev = msg.metadata?.revision_index;
    const revisionIndex =
      typeof existingRev === 'number' && Number.isFinite(existingRev)
        ? existingRev
        : typeof existingRev === 'string' && /^\d+$/.test(existingRev)
          ? Number(existingRev)
          : revision;
    msg.metadata = {
      ...(msg.metadata ?? {}),
      turn_id: turnId,
      revision_index: revisionIndex,
    };
  }
}
