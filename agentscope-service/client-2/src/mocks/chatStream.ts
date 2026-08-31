import { delay } from 'msw';

type Sink = ReadableStreamDefaultController<Uint8Array>;

const sinks = new Map<string, Set<Sink>>();
const encoder = new TextEncoder();
const pending = new Map<
	string,
	{ replyId: string; toolCallId: string; toolName: string; scenario: string }
>();

function push(sessionId: string, event: Record<string, unknown>) {
	const payload = {
		id: crypto.randomUUID(),
		created_at: new Date().toISOString(),
		...event,
	};
	const chunk = encoder.encode(`data: ${JSON.stringify(payload)}\n\n`);
	for (const controller of sinks.get(sessionId) ?? []) {
		try {
			controller.enqueue(chunk);
		} catch {
			// Stream already closed.
		}
	}
}

function userText(input: unknown): string {
	if (!input || typeof input !== 'object') return '';
	const record = input as { type?: string; content?: Array<{ type?: string; text?: string }> };
	if (Array.isArray(record.content)) {
		return record.content
			.map((block) => (block.type === 'text' ? block.text ?? '' : ''))
			.join(' ');
	}
	return '';
}

async function emitText(sessionId: string, replyId: string, text: string) {
	const blockId = crypto.randomUUID();
	push(sessionId, { type: 'TEXT_BLOCK_START', reply_id: replyId, block_id: blockId });
	const step = Math.max(8, Math.ceil(text.length / 12));
	for (let i = 0; i < text.length; i += step) {
		push(sessionId, {
			type: 'TEXT_BLOCK_DELTA',
			reply_id: replyId,
			block_id: blockId,
			delta: text.slice(i, i + step),
		});
		await delay(40);
	}
	push(sessionId, { type: 'TEXT_BLOCK_END', reply_id: replyId, block_id: blockId });
}

async function emitThinking(sessionId: string, replyId: string, text: string) {
	const blockId = crypto.randomUUID();
	push(sessionId, { type: 'THINKING_BLOCK_START', reply_id: replyId, block_id: blockId });
	push(sessionId, {
		type: 'THINKING_BLOCK_DELTA',
		reply_id: replyId,
		block_id: blockId,
		delta: text,
	});
	await delay(180);
	push(sessionId, { type: 'THINKING_BLOCK_END', reply_id: replyId, block_id: blockId });
}

async function emitToolCall(
	sessionId: string,
	replyId: string,
	name: string,
	input: Record<string, unknown>,
) {
	const toolCallId = crypto.randomUUID();
	push(sessionId, {
		type: 'TOOL_CALL_START',
		reply_id: replyId,
		tool_call_id: toolCallId,
		tool_call_name: name,
	});
	push(sessionId, {
		type: 'TOOL_CALL_DELTA',
		reply_id: replyId,
		tool_call_id: toolCallId,
		delta: JSON.stringify(input),
	});
	push(sessionId, {
		type: 'TOOL_CALL_END',
		reply_id: replyId,
		tool_call_id: toolCallId,
	});
	return toolCallId;
}

async function emitToolResult(
	sessionId: string,
	replyId: string,
	toolCallId: string,
	name: string,
	output: string,
) {
	push(sessionId, {
		type: 'TOOL_RESULT_START',
		reply_id: replyId,
		tool_call_id: toolCallId,
		tool_call_name: name,
	});
	push(sessionId, {
		type: 'TOOL_RESULT_TEXT_DELTA',
		reply_id: replyId,
		tool_call_id: toolCallId,
		delta: output,
	});
	push(sessionId, {
		type: 'TOOL_RESULT_END',
		reply_id: replyId,
		tool_call_id: toolCallId,
		state: 'success',
	});
}

function finish(sessionId: string, replyId: string, reason = 'completed', error?: object) {
	push(sessionId, {
		type: 'REPLY_END',
		session_id: sessionId,
		reply_id: replyId,
		finished_reason: reason,
		...(error ? { error } : {}),
	});
	pending.delete(sessionId);
}

export function attachChatStream(sessionId: string, controller: Sink) {
	let bucket = sinks.get(sessionId);
	if (!bucket) {
		bucket = new Set();
		sinks.set(sessionId, bucket);
	}
	bucket.add(controller);
	const heartbeat = setInterval(() => {
		try {
			controller.enqueue(encoder.encode(': keepalive\n\n'));
		} catch {
			clearInterval(heartbeat);
		}
	}, 15000);
	return () => {
		clearInterval(heartbeat);
		bucket?.delete(controller);
		if (bucket && bucket.size === 0) sinks.delete(sessionId);
	};
}

export async function playChatScenario(sessionId: string, body: { input?: unknown }) {
	const input = body.input as { type?: string; reply_id?: string } | undefined;
	if (input?.type === 'USER_CONFIRM_RESULT' || input?.type === 'EXTERNAL_EXECUTION_RESULT') {
		const parked = pending.get(sessionId);
		const replyId = input.reply_id ?? parked?.replyId;
		if (!replyId) return;
		const toolCallId = parked?.toolCallId ?? crypto.randomUUID();
		const toolName = parked?.toolName ?? 'Read';
		await emitToolResult(sessionId, replyId, toolCallId, toolName, '已继续执行。');
		await emitText(sessionId, replyId, '操作已完成，可以继续下一步。');
		finish(sessionId, replyId);
		return;
	}

	const text = userText(body.input).toLowerCase();
	const replyId = crypto.randomUUID();
	push(sessionId, {
		type: 'REPLY_START',
		session_id: sessionId,
		reply_id: replyId,
		name: 'assistant',
		role: 'assistant',
	});

	if (/错误|error|失败/.test(text)) {
		await delay(400);
		push(sessionId, {
			type: 'MODEL_CALL_START',
			reply_id: replyId,
			model_name: 'qwen3.7-max',
		});
		finish(sessionId, replyId, 'error', {
			type: 'upstream',
			message: '模拟上游模型错误，可用于验证重试。',
		});
		return;
	}

	if (/等待|wait|黑屏/.test(text)) {
		await delay(800);
		push(sessionId, {
			type: 'MODEL_CALL_START',
			reply_id: replyId,
			model_name: 'qwen3.7-max',
		});
		await delay(500);
		await emitText(sessionId, replyId, '等待阶段已结束，现在可以看到完整回复。');
		finish(sessionId, replyId);
		return;
	}

	push(sessionId, {
		type: 'MODEL_CALL_START',
		reply_id: replyId,
		model_name: 'qwen3.7-max',
	});
	await emitThinking(sessionId, replyId, '先确认任务目标，再决定是否调用工具。');

	if (/权限|确认|confirm|ask/.test(text)) {
		const toolCallId = await emitToolCall(sessionId, replyId, 'Bash', {
			command: 'ls -la',
		});
		const toolCall = {
			type: 'tool_call',
			id: toolCallId,
			name: 'Bash',
			input: { command: 'ls -la' },
			state: 'asking',
			created_at: new Date().toISOString(),
		};
		push(sessionId, {
			type: 'REQUIRE_USER_CONFIRM',
			reply_id: replyId,
			tool_calls: [toolCall],
		});
		pending.set(sessionId, { replyId, toolCallId, toolName: 'Bash', scenario: 'confirm' });
		return;
	}

	if (/外部|external/.test(text)) {
		const toolCallId = await emitToolCall(sessionId, replyId, 'ExternalAPI', {
			endpoint: '/orders/sync',
		});
		push(sessionId, {
			type: 'REQUIRE_EXTERNAL_EXECUTION',
			reply_id: replyId,
			tool_calls: [
				{
					type: 'tool_call',
					id: toolCallId,
					name: 'ExternalAPI',
					input: { endpoint: '/orders/sync' },
					state: 'submitted',
					created_at: new Date().toISOString(),
				},
			],
		});
		pending.set(sessionId, {
			replyId,
			toolCallId,
			toolName: 'ExternalAPI',
			scenario: 'external',
		});
		return;
	}

	if (/中断|interrupt|stop/.test(text)) {
		await delay(1200);
		await emitText(sessionId, replyId, '这是一条较慢的回复，点击停止可以中断。');
		finish(sessionId, replyId);
		return;
	}

	if (/工具|tool|read|bash/.test(text)) {
		const toolCallId = await emitToolCall(sessionId, replyId, 'Read', { path: 'README.md' });
		await emitToolResult(sessionId, replyId, toolCallId, 'Read', '# AgentScope\n演示文件内容。');
		await emitText(sessionId, replyId, '已读取文件，并整理出关键说明。');
		finish(sessionId, replyId);
		return;
	}

	await emitText(
		sessionId,
		replyId,
		'已收到。你可以发送「权限」「外部」「错误」「等待」或「工具」来预览不同运行状态。',
	);
	finish(sessionId, replyId);
}

export function interruptChatStream(sessionId: string) {
	const parked = pending.get(sessionId);
	if (!parked) return;
	finish(sessionId, parked.replyId, 'interrupted');
}
