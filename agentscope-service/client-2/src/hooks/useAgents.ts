import { useCallback, useEffect, useState } from 'react';
import {
	ApiError,
	javaAgentApi,
	type AgentCreateRequest,
	type AgentUpdateRequest,
	type JavaAgent,
} from '@web/api';
import { toJavaAgentItem, type JavaAgentItem } from '@/domain/java';

/** Java Agent list plus the mutations backing the in-app editor. */
export function useAgents() {
	const [agents, setAgents] = useState<JavaAgentItem[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<Error | null>(null);

	const refetch = useCallback(async () => {
		setLoading(true);
		setError(null);
		try {
			const list = await javaAgentApi.list();
			setAgents(list.filter((a) => !a.archivedAt).map(toJavaAgentItem));
		} catch (e) {
			setAgents([]);
			if (!(e instanceof ApiError && e.status === 404)) setError(e as Error);
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void refetch();
	}, [refetch]);

	const create = useCallback(
		async (body: AgentCreateRequest) => {
			const created = await javaAgentApi.create(body);
			await refetch();
			return created;
		},
		[refetch],
	);

	const update = useCallback(
		async (id: string, body: AgentUpdateRequest) => {
			const updated = await javaAgentApi.update(id, body);
			await refetch();
			return updated;
		},
		[refetch],
	);

	const archive = useCallback(
		async (id: string) => {
			await javaAgentApi.archive(id);
			await refetch();
		},
		[refetch],
	);

	/** Raw DTOs for callers that need JavaAgent fields (e.g. defaultEnvironmentId). */
	const javaAgents: JavaAgent[] = agents.map((item) => item.agent);

	return { agents, javaAgents, loading, error, refetch, create, update, archive };
}
