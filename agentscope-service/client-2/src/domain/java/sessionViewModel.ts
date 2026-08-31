import type { ManagedSession } from '@web/api';

/**
 * UI view model derived only from ManagedSession + event-derived title.
 * Must not invent Python SessionRecord.config fields.
 */
export type JavaSessionItem = {
	session: ManagedSession;
	title: string;
	statusLabel: string;
	updatedAt: number;
	environmentId: string;
	environmentLabel?: string;
};

export function statusLabelOf(status: string): string {
	switch (status) {
		case 'running':
			return '运行中';
		case 'requires_action':
			return '等待确认';
		case 'idle':
			return '空闲';
		case 'terminated':
			return '已结束';
		default:
			return status || '未知';
	}
}

export function toJavaSessionItem(
	session: ManagedSession,
	title: string,
	environmentLabel?: string,
): JavaSessionItem {
	return {
		session,
		title: title.trim() || '会话',
		statusLabel: statusLabelOf(session.status),
		updatedAt: session.updatedAt,
		environmentId: session.environmentId,
		environmentLabel,
	};
}
