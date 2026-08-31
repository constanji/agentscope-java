import { CheckCircleOutlined, LoadingOutlined, StopOutlined, WarningOutlined } from '@ant-design/icons';
import { Skeleton, Tag } from 'antd';
import { useEffect, useRef, useState } from 'react';

import type { Msg } from '@agentscope-ai/agentscope/message';
import { projectReplyVisualState } from '@/chat/replyVisualState';
import type { ReplyPhase, StreamConnectionState } from '@/chat/replyVisualState';
import { useTranslation } from '@/i18n/useI18n';

type ActivityProps = {
	message?: Msg | null;
	phase: ReplyPhase;
	connectionState?: StreamConnectionState;
	reconnectCount?: number;
	lastEventType?: string | null;
	modelName?: string | null;
	loading?: boolean;
	/** Compact line under the agent name, without the bordered card. */
	compact?: boolean;
};

function formatElapsed(ms: number) {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function MessageActivity({
	message,
	phase,
	connectionState,
	reconnectCount = 0,
	lastEventType,
	modelName,
	loading = false,
	compact = false,
}: ActivityProps) {
	const { t } = useTranslation();
	const startedAtRef = useRef<number | null>(null);
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (phase === 'idle' && !loading) {
			startedAtRef.current = null;
			return;
		}
		if (startedAtRef.current == null) {
			startedAtRef.current = message?.created_at
				? new Date(message.created_at).getTime()
				: Date.now();
		}
		setNow(Date.now());
		const id = window.setInterval(() => setNow(Date.now()), 1000);
		return () => window.clearInterval(id);
	}, [loading, message?.created_at, phase]);

	const created = message?.created_at
		? new Date(message.created_at).getTime()
		: (startedAtRef.current ?? now);

	const snap = projectReplyVisualState({
		message,
		phase,
		connectionState,
		reconnectCount,
		lastEventType,
		modelName,
		loadingHistory: loading,
		now,
	});
	const elapsedMs = Math.max(0, now - created);

	const running =
		snap.state !== 'idle' && snap.state !== 'completed' && snap.state !== 'error';
	if (!running && !loading) return null;

	const icon =
		snap.state === 'error' ? (
			<WarningOutlined />
		) : snap.state === 'interrupting' || snap.state === 'disconnected' ? (
			<StopOutlined />
		) : snap.state === 'completed' ? (
			<CheckCircleOutlined />
		) : (
			<LoadingOutlined spin />
		);
	const color =
		snap.state === 'error' ? 'error' : snap.state === 'disconnected' ? 'warning' : 'processing';

	if (compact) {
		return (
			<div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
				{icon}
				<span>{t(snap.titleKey, snap.titleParams)}</span>
				<span className="tabular-nums">{formatElapsed(elapsedMs)}</span>
			</div>
		);
	}

	return (
		<div className="mb-2 flex w-full flex-col gap-2 rounded-lg border border-border/70 bg-card/80 px-3 py-2 text-sm shadow-sm">
			<div className="flex flex-wrap items-center gap-2">
				{icon}
				<span>{t(snap.titleKey, snap.titleParams)}</span>
				<Tag bordered={false} color={color}>
					{formatElapsed(elapsedMs)}
				</Tag>
			</div>
			{running && snap.emptyContent && elapsedMs >= 300 ? (
				<Skeleton active title={false} paragraph={{ rows: 2 }} />
			) : null}
		</div>
	);
}

export function ConnectionActivity({
	reconnecting = false,
	error = false,
	count = 0,
}: {
	reconnecting?: boolean;
	error?: boolean;
	count?: number;
}) {
	const { t } = useTranslation();
	if (!reconnecting && !error) return null;
	return (
		<div className="mb-2 flex w-full items-center gap-2 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
			{error ? <WarningOutlined /> : <LoadingOutlined spin />}
			<span>
				{error
					? t('reply.disconnectedError')
					: t('reply.disconnected', { count })}
			</span>
		</div>
	);
}
