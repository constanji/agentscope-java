import type { Msg } from '@agentscope-ai/agentscope/message';

/**
 * User turn + assistant replies for that turn.
 * Regenerates append sibling replies under the same user (no new user.message).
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

export function revisionIndexOf(msg: Msg): number | null {
	const raw = msg.metadata?.revision_index;
	if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
	if (typeof raw === 'string' && /^\d+$/.test(raw)) return Number(raw);
	return null;
}

function replySortKey(msg: Msg): number {
	return revisionIndexOf(msg) ?? Number.POSITIVE_INFINITY;
}

/** Pair each user message with its assistant replies. */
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

/** Latest assistant reply for a turn (execution path when no viewer override). */
export function latestReply(turn: ChatTurn): Msg | null {
	return turn.replies.at(-1) ?? null;
}

/** Live generation wins; otherwise the viewer's pick, else the latest sibling. */
export function selectedReplyId(
	turn: ChatTurn,
	viewed: Record<string, string>,
): string | null {
	const latest = turn.replies.at(-1);
	if (latest && !latest.finished_at) return latest.id;
	const viewedId = viewed[turn.turnId];
	if (viewedId && turn.replies.some((item) => item.id === viewedId)) {
		return viewedId;
	}
	return latest?.id ?? null;
}

export function nextRevisionIndex(turn: ChatTurn): number {
	const indexes = turn.replies.map((item) => revisionIndexOf(item) ?? 0);
	return (indexes.length ? Math.max(...indexes) : 0) + 1;
}
