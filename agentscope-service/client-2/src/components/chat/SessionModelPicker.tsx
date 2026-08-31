import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import {
	javaAgentApi,
	javaCredentialApi,
	javaModelApi,
	javaSessionApi,
	type CredentialSummary,
	type ModelCatalogEntry,
} from '@web/api';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select';
import { formatApiErrorForAlert } from '@/lib/api-error';

/**
 * Session-scoped model picker: credential → model, written via PATCH session
 * agentOverrides.modelBinding (next turn). Does not mutate Agent defaults.
 */
export function SessionModelPicker({
	sessionId,
	agentId,
}: {
	sessionId: string | null;
	agentId: string | null;
}) {
	const [credentials, setCredentials] = useState<CredentialSummary[]>([]);
	const [credentialId, setCredentialId] = useState('');
	const [models, setModels] = useState<ModelCatalogEntry[]>([]);
	const [modelId, setModelId] = useState('');
	const [source, setSource] = useState<string>('');
	const [warning, setWarning] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		void javaCredentialApi
			.list()
			.then((list) => {
				setCredentials(list);
				setCredentialId((cur) =>
					cur && list.some((c) => c.id === cur) ? cur : (list[0]?.id ?? ''),
				);
			})
			.catch(() => setCredentials([]));
	}, [agentId]);

	useEffect(() => {
		if (!credentialId) {
			setModels([]);
			setModelId('');
			return;
		}
		let cancelled = false;
		void javaModelApi
			.list(credentialId)
			.then((res) => {
				if (cancelled) return;
				setModels(res.models);
				setSource(res.source);
				setWarning(res.warning ?? null);
				setModelId((cur) =>
					cur && res.models.some((m) => m.id === cur)
						? cur
						: (res.models[0]?.id ?? ''),
				);
			})
			.catch(() => {
				if (!cancelled) {
					setModels([]);
					setWarning('模型目录加载失败');
				}
			});
		return () => {
			cancelled = true;
		};
	}, [credentialId]);

	const apply = useCallback(
		async (nextCredentialId: string, nextModelId: string) => {
			if (!sessionId || !nextCredentialId || !nextModelId) return;
			setBusy(true);
			try {
				await javaSessionApi.patch(sessionId, {
					agentOverrides: {
						modelBinding: {
							credentialId: nextCredentialId,
							model: nextModelId,
						},
					},
				});
				toast.success('已应用到当前会话（下一轮生效）');
			} catch (e) {
				toast.error(formatApiErrorForAlert(e));
			} finally {
				setBusy(false);
			}
		},
		[sessionId],
	);

	const saveToAgent = useCallback(async () => {
		if (!agentId || !credentialId || !modelId) return;
		setBusy(true);
		try {
			const agent = await javaAgentApi.get(agentId);
			if (agent.version == null) {
				throw new Error('Agent 缺少 version，无法乐观锁更新');
			}
			await javaAgentApi.update(agentId, {
				name: agent.name,
				version: agent.version,
				model: modelId,
				modelBinding: { credentialId, model: modelId },
			});
			toast.success('已保存为 Agent 默认模型');
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setBusy(false);
		}
	}, [agentId, credentialId, modelId]);

	if (!sessionId || credentials.length === 0) {
		return null;
	}

	return (
		<div className="flex max-w-full flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
			{busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
			<Select
				value={credentialId}
				onValueChange={(id) => {
					setCredentialId(id);
					setModelId('');
				}}
			>
				<SelectTrigger className="h-8 w-36 border-none bg-transparent shadow-none">
					<SelectValue placeholder="端点" />
				</SelectTrigger>
				<SelectContent>
					{credentials.map((c) => (
						<SelectItem key={c.id} value={c.id}>
							{c.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			<Select
				value={modelId}
				onValueChange={(id) => {
					setModelId(id);
					void apply(credentialId, id);
				}}
				disabled={!models.length}
			>
				<SelectTrigger className="h-8 w-40 border-none bg-transparent shadow-none">
					<SelectValue placeholder="模型" />
				</SelectTrigger>
				<SelectContent>
					{models.map((m) => (
						<SelectItem key={m.id} value={m.id}>
							{m.name || m.id}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			{source === 'static' || warning ? (
				<span className="truncate text-[10px] text-amber-600" title={warning ?? undefined}>
					回退目录
				</span>
			) : null}
			<button
				type="button"
				className="text-[10px] text-emerald-600 hover:underline disabled:opacity-40"
				disabled={busy || !modelId}
				onClick={() => void saveToAgent()}
			>
				设为 Agent 默认
			</button>
		</div>
	);
}
