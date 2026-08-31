import type { Msg } from '@agentscope-ai/agentscope/message';

/**
 * User turn + assistant replies for that turn.
 * Java Service has no regenerate / turn_path; UI always shows the latest reply.
 * Multiple replies may still appear in mock/history fixtures.
 */
export type ChatTurn = {
	turnId: string;
	user: Msg;
	replies: Msg[];
};

export function turnIdOf(msg: Msg): string | null {
	if (msg.role === 'user') return msg.id;
	const raw = msg.metadata?.turn_id;
	return typeof raw === 'string' && raw ? raw : null;
}

function replySortKey(msg: Msg): number {
	const raw = msg.metadata?.revision_index;
	if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
	if (typeof raw === 'string' && /^\d+$/.test(raw)) return Number(raw);
	return Number.POSITIVE_INFINITY;
}

/** Pair each user message with its assistant replies (latest used for display). */
export function groupChatTurns(msgs: Msg[]): ChatTurn[] {
	const users = new Map<string, Msg>();
	const order: string[] = [];
	const replies = new Map<string, Msg[]>();
	let lastUserId: string | null = null;
	for (const msg of msgs) {
		if (msg.role === 'user') {
			users.set(msg.id, msg);
			if (!replies.has(msg.id)) {
				replies.set(msg.id, []);
				order.push(msg.id);
			}
			lastUserId = msg.id;
			continue;
		}
		if (msg.role !== 'assistant') continue;
		const tid = turnIdOf(msg) ?? lastUserId;
		if (!tid || !users.has(tid)) continue;
		if (!replies.has(tid)) {
			replies.set(tid, []);
			order.push(tid);
		}
		replies.get(tid)!.push(msg);
	}
	return order.map((tid) => ({
		turnId: tid,
		user: users.get(tid)!,
		replies: [...(replies.get(tid) ?? [])].sort((a, b) => {
			const ai = replySortKey(a);
			const bi = replySortKey(b);
			if (ai !== bi) return ai - bi;
			return a.created_at.localeCompare(b.created_at);
		}),
	}));
}

/** Latest assistant reply for a turn (Java has no turn_path selection). */
export function latestReply(turn: ChatTurn): Msg | null {
	return turn.replies.at(-1) ?? null;
}
