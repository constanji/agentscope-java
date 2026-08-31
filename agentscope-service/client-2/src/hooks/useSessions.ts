import { useCallback, useEffect, useState } from 'react';
import {
	javaSessionApi,
	listEvents,
	type CreateManagedSessionRequest,
} from '@web/api';
import { titleFromEvents } from '@/chat/javaSessionEvents';
import { toJavaSessionItem, type JavaSessionItem } from '@/domain/java';
import { subscribeSessionsTouched } from '@/lib/sessionsSync';

function byRecentActivity(a: JavaSessionItem, b: JavaSessionItem) {
	return b.updatedAt - a.updatedAt;
}

/**
 * Java Managed Sessions — create body uses `agent` + `environmentId`.
 * Titles come from the first user.message (or fallback).
 */
export function useSessions(agentId: string | null) {
	const [sessions, setSessions] = useState<JavaSessionItem[]>([]);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<Error | null>(null);

	const refetch = useCallback(
		async (opts?: { silent?: boolean }): Promise<JavaSessionItem[]> => {
			if (!agentId) {
				setSessions([]);
				return [];
			}
			if (!opts?.silent) setLoading(true);
			setError(null);
			try {
				const list = await javaSessionApi.list(agentId, 'active');
				const withTitles = await Promise.all(
					list.map(async (session) => {
						try {
							const events = await listEvents(session.id);
							return toJavaSessionItem(session, titleFromEvents(events));
						} catch {
							return toJavaSessionItem(session, '会话');
						}
					}),
				);
				const next = [...withTitles].sort(byRecentActivity);
				setSessions(next);
				return next;
			} catch (e) {
				setError(e as Error);
				return [];
			} finally {
				if (!opts?.silent) setLoading(false);
			}
		},
		[agentId],
	);

	useEffect(() => {
		void refetch();
	}, [refetch]);

	useEffect(() => {
		let timer: ReturnType<typeof setTimeout> | null = null;
		const unsubscribe = subscribeSessionsTouched((sessionId) => {
			if (sessionId) {
				setSessions((prev) => {
					const index = prev.findIndex((item) => item.session.id === sessionId);
					if (index < 0) return prev;
					const now = Date.now();
					const next: JavaSessionItem = {
						...prev[index]!,
						updatedAt: now,
						session: { ...prev[index]!.session, updatedAt: now },
					};
					return [next, ...prev.filter((_, i) => i !== index)];
				});
			}
			if (timer) clearTimeout(timer);
			timer = setTimeout(() => {
				void refetch({ silent: true });
			}, 800);
		});
		return () => {
			unsubscribe();
			if (timer) clearTimeout(timer);
		};
	}, [refetch]);

	const createJava = useCallback(
		async (body: CreateManagedSessionRequest) => {
			const session = await javaSessionApi.create(body);
			await refetch();
			return { session_id: session.id, session };
		},
		[refetch],
	);

	const remove = useCallback(
		async (sessionId: string) => {
			await javaSessionApi.delete(sessionId);
			await refetch();
		},
		[refetch],
	);

	return { sessions, loading, error, refetch, createJava, remove };
}
