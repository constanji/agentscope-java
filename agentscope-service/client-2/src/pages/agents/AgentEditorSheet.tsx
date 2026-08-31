import { Archive, ChevronDown, CircleAlert, PlusCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import {
	javaAgentApi,
	javaAgentMcpApi,
	javaCredentialApi,
	javaModelApi,
	type CredentialSummary,
	type JavaAgent,
	type McpCatalogEntry,
	type McpServerSpec,
	type SkillRef,
} from '@web/api';
import {
	AgentCapabilityFields,
	EMPTY_AGENT_CAPABILITIES,
	catalogEntryToMcpSpec,
	type AgentCapabilityConfig,
} from '@/components/form/AgentCapabilityFields';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { AGENT_CATEGORIES, type AgentCategory } from '@/constants/agentCategories';
import { formatApiErrorForAlert } from '@/lib/api-error';
import {
	formatWorkspaceSyncError,
	materializeLibrarySkillsOnAgent,
	rollbackAgentSkillRefs,
	syncAgentSkillFiles,
	WorkspaceSkillSyncError,
} from '@/lib/skillLibrary';

export type AgentEditorMode = 'create' | 'edit';

interface AgentEditorSheetProps {
	open: boolean;
	mode: AgentEditorMode;
	agent?: JavaAgent | null;
	onOpenChange: (open: boolean) => void;
	onSaved?: (agent: JavaAgent) => void;
	onArchived?: (id: string) => void;
}

const CATEGORY_OPTIONS = AGENT_CATEGORIES.filter((c): c is AgentCategory => c !== '全部');

function skillRefsFromConfig(config: AgentCapabilityConfig): SkillRef[] {
	if (!config.skillsEnabled) return [];
	return config.skills.filter((ref) => Boolean(ref.name || ref.id));
}

function mcpSpecsFromConfig(
	config: AgentCapabilityConfig,
	catalog: McpCatalogEntry[],
	fallback: McpServerSpec[] = [],
): McpServerSpec[] {
	const byKey = new Map<string, McpServerSpec>();
	for (const entry of catalog) {
		byKey.set(entry.id || entry.name, catalogEntryToMcpSpec(entry));
		byKey.set(entry.name, catalogEntryToMcpSpec(entry));
	}
	for (const server of fallback) {
		byKey.set(server.name, server);
	}
	return config.mcpIds
		.map((id) => byKey.get(id))
		.filter((spec): spec is McpServerSpec => Boolean(spec));
}

/** Sync Agent MCP via RMW endpoints so we never clobber unrelated fields. */
async function syncAgentMcpViaRmw(
	agentId: string,
	desired: McpServerSpec[],
	previous: McpServerSpec[],
): Promise<JavaAgent | null> {
	const desiredNames = new Set(desired.map((s) => s.name));
	const previousNames = new Set(previous.map((s) => s.name));
	let last: JavaAgent | null = null;

	for (const server of previous) {
		if (desiredNames.has(server.name)) continue;
		const fresh = await javaAgentApi.get(agentId);
		await javaAgentMcpApi.deleteMcpServer(agentId, server.name, fresh.version);
	}
	for (const server of desired) {
		if (previousNames.has(server.name)) continue;
		const fresh = await javaAgentApi.get(agentId);
		last = await javaAgentMcpApi.addMcpServer(agentId, {
			...server,
			baseVersion: fresh.version,
		});
	}
	return last;
}

export function AgentEditorSheet({
	open,
	mode,
	agent,
	onOpenChange,
	onSaved,
	onArchived,
}: AgentEditorSheetProps) {
	const [current, setCurrent] = useState<JavaAgent | null>(agent ?? null);
	const [name, setName] = useState('');
	const [description, setDescription] = useState('');
	const [category, setCategory] = useState<AgentCategory>('通用');
	const [system, setSystem] = useState("You're a helpful assistant.");
	const [model, setModel] = useState('');
	const [credentialId, setCredentialId] = useState('');
	const [maxIters, setMaxIters] = useState('20');
	const [defaultEnvironmentId, setDefaultEnvironmentId] = useState('');
	const [credentials, setCredentials] = useState<CredentialSummary[]>([]);
	const [catalogModels, setCatalogModels] = useState<Array<{ id: string; name?: string }>>([]);
	const [capabilities, setCapabilities] =
		useState<AgentCapabilityConfig>(EMPTY_AGENT_CAPABILITIES);
	const [mcpCatalog, setMcpCatalog] = useState<McpCatalogEntry[]>([]);
	const [saving, setSaving] = useState(false);
	const [errorMsg, setErrorMsg] = useState('');

	const applyAgent = useCallback((next: JavaAgent | null) => {
		setCurrent(next);
		setName(next?.name ?? '');
		setDescription(next?.description ?? '');
		setCategory(
			(CATEGORY_OPTIONS.includes(next?.category as AgentCategory)
				? next?.category
				: '通用') as AgentCategory,
		);
		setSystem(next?.system ?? "You're a helpful assistant.");
		setModel(next?.modelBinding?.model ?? next?.model ?? '');
		setCredentialId(next?.modelBinding?.credentialId ?? '');
		setMaxIters(String(next?.maxIters ?? 20));
		setDefaultEnvironmentId(next?.defaultEnvironmentId ?? '');
	}, []);

	useEffect(() => {
		if (!open) {
			setErrorMsg('');
			setCapabilities(EMPTY_AGENT_CAPABILITIES);
			return;
		}
		void javaCredentialApi
			.list()
			.then(setCredentials)
			.catch(() => setCredentials([]));
		if (mode === 'create') {
			applyAgent(null);
			return;
		}
		applyAgent(agent ?? null);
		if (!agent?.id) return;
		void javaAgentApi
			.get(agent.id)
			.then(applyAgent)
			.catch(() => undefined);
	}, [agent, applyAgent, mode, open]);

	useEffect(() => {
		if (!credentialId) {
			setCatalogModels([]);
			return;
		}
		let cancelled = false;
		void javaModelApi
			.list(credentialId)
			.then((res) => {
				if (!cancelled) setCatalogModels(res.models);
			})
			.catch(() => {
				if (!cancelled) setCatalogModels([]);
			});
		return () => {
			cancelled = true;
		};
	}, [credentialId]);

	const trimmedName = name.trim();

	const save = async () => {
		if (!trimmedName) {
			setErrorMsg('请填写专家名称');
			return;
		}
		setSaving(true);
		setErrorMsg('');
		try {
			const modelTrim = model.trim();
			const binding =
				credentialId && modelTrim
					? { credentialId, model: modelTrim }
					: modelTrim
						? { model: modelTrim }
						: null;
			const parsedMax = Number.parseInt(maxIters, 10);
			const maxItersValue = Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : 20;
			const skills = skillRefsFromConfig(capabilities);
			const desiredMcp = mcpSpecsFromConfig(
				capabilities,
				mcpCatalog,
				current?.mcpServers ?? [],
			);

			if (mode === 'create') {
				const created = await javaAgentApi.create({
					name: trimmedName,
					description: description.trim() || undefined,
					category,
					system: system.trim() || undefined,
					model: modelTrim || undefined,
					modelBinding: binding,
					maxIters: maxItersValue,
					skills,
					mcpServers: desiredMcp,
					defaultEnvironmentId: defaultEnvironmentId.trim() || null,
				});
				try {
					await materializeLibrarySkillsOnAgent(created.id, skills);
				} catch (materializeError) {
					// Clear binds; materializeLibrarySkillsOnAgent already removes partial disk copies.
					if (skills.length > 0) {
						await rollbackAgentSkillRefs(created.id, []);
					}
					throw materializeError;
				}
				toast.success(`已创建 ${created.name}`);
				onSaved?.(created);
				onOpenChange(false);
				return;
			}
			if (!current?.id) return;
			const fresh = await javaAgentApi.get(current.id);
			if (fresh.version == null) {
				setErrorMsg('专家缺少 version，无法保存（乐观锁）');
				return;
			}
			const previousSkills = fresh.skills ?? [];
			let updated = await javaAgentApi.update(current.id, {
				version: fresh.version,
				name: trimmedName,
				description: description.trim(),
				category,
				system: system.trim(),
				model: modelTrim || undefined,
				modelBinding: binding,
				maxIters: maxItersValue,
				skills,
				defaultEnvironmentId: defaultEnvironmentId.trim() || null,
			});
			try {
				await syncAgentSkillFiles(updated.id, previousSkills, skills);
			} catch (syncError) {
				const rolled = await rollbackAgentSkillRefs(updated.id, previousSkills);
				if (rolled) updated = rolled;
				if (
					syncError instanceof WorkspaceSkillSyncError &&
					syncError.workspaceRepairNeeded
				) {
					setErrorMsg(formatWorkspaceSyncError(syncError));
					return;
				}
				throw syncError;
			}
			const afterMcp = await syncAgentMcpViaRmw(
				updated.id,
				desiredMcp,
				fresh.mcpServers ?? [],
			);
			if (afterMcp) updated = afterMcp;
			else updated = await javaAgentApi.get(updated.id);
			applyAgent(updated);
			toast.success('已保存');
			onSaved?.(updated);
			onOpenChange(false);
		} catch (e) {
			setErrorMsg(
				e instanceof WorkspaceSkillSyncError
					? formatWorkspaceSyncError(e)
					: formatApiErrorForAlert(e),
			);
		} finally {
			setSaving(false);
		}
	};

	const archive = async () => {
		if (!current?.id) return;
		if (!window.confirm(`确定归档「${current.name}」？归档后将不再出现在列表中。`)) return;
		setSaving(true);
		try {
			await javaAgentApi.archive(current.id);
			toast.success('已归档');
			onArchived?.(current.id);
			onOpenChange(false);
		} catch (e) {
			setErrorMsg(formatApiErrorForAlert(e));
		} finally {
			setSaving(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="!w-[640px] !max-w-[min(640px,calc(100%-2rem))]">
				<DialogHeader>
					<DialogTitle>{mode === 'create' ? '创建专家' : '编辑专家'}</DialogTitle>
				</DialogHeader>
				<div className="no-scrollbar -mx-4 max-h-[75vh] overflow-y-auto px-4">
					<div className="flex flex-col gap-5">
						<div className="flex flex-col gap-3">
							<div className="space-y-1.5">
								<Label htmlFor="agent-name">
									名称 <span className="text-destructive">*</span>
								</Label>
								<Input
									id="agent-name"
									value={name}
									onChange={(event) => setName(event.target.value)}
									placeholder="我的专家"
								/>
							</div>
							<div className="space-y-1.5">
								<Label htmlFor="agent-description">描述</Label>
								<Input
									id="agent-description"
									value={description}
									onChange={(event) => setDescription(event.target.value)}
									placeholder="可选：在此描述您的智能体"
								/>
							</div>
							<div className="space-y-1.5">
								<Label>
									类别 <span className="text-destructive">*</span>
								</Label>
								<Select
									value={category}
									onValueChange={(value) => setCategory(value as AgentCategory)}
								>
									<SelectTrigger>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{CATEGORY_OPTIONS.map((item) => (
											<SelectItem key={item} value={item}>
												{item}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
							<div className="space-y-1.5">
								<Label htmlFor="agent-system">系统提示词</Label>
								<Textarea
									id="agent-system"
									value={system}
									onChange={(event) => setSystem(event.target.value)}
									placeholder="You're a helpful assistant."
									className="min-h-28 font-mono text-xs"
								/>
							</div>
						</div>

						<AgentCapabilityFields
							agentId={mode === 'edit' ? current?.id : undefined}
							onChange={setCapabilities}
							onCatalogReady={setMcpCatalog}
						/>

						<Collapsible className="rounded-lg border">
							<CollapsibleTrigger className="group flex w-full items-center justify-between px-3 py-2 text-left text-sm font-medium hover:bg-muted/40">
								高级配置
								<ChevronDown className="size-4 text-muted-foreground transition-transform [[data-state=open]_&]:rotate-180" />
							</CollapsibleTrigger>
							<CollapsibleContent className="space-y-3 border-t px-3 pt-3 pb-3">
								<div className="space-y-1.5">
									<Label>端点（可选）</Label>
									<Select
										value={credentialId || '__none__'}
										onValueChange={(v) => {
											setCredentialId(v === '__none__' ? '' : v);
										}}
									>
										<SelectTrigger>
											<SelectValue placeholder="使用平台默认" />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="__none__">使用平台默认</SelectItem>
											{credentials.map((c) => (
												<SelectItem key={c.id} value={c.id}>
													{c.label}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
								<div className="space-y-1.5">
									<Label htmlFor="agent-model">模型（可选）</Label>
									{catalogModels.length > 0 ? (
										<Select value={model || undefined} onValueChange={setModel}>
											<SelectTrigger>
												<SelectValue placeholder="选择模型" />
											</SelectTrigger>
											<SelectContent>
												{catalogModels.map((m) => (
													<SelectItem key={m.id} value={m.id}>
														{m.name || m.id}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									) : (
										<Input
											id="agent-model"
											value={model}
											onChange={(event) => setModel(event.target.value)}
											placeholder="留空则使用平台默认模型"
										/>
									)}
								</div>
								<div className="space-y-1.5">
									<Label htmlFor="agent-max-iters">最大迭代次数</Label>
									<Input
										id="agent-max-iters"
										type="number"
										min={1}
										value={maxIters}
										onChange={(event) => setMaxIters(event.target.value)}
									/>
								</div>
								<div className="space-y-1.5">
									<Label htmlFor="agent-env">默认环境 ID</Label>
									<Input
										id="agent-env"
										value={defaultEnvironmentId}
										onChange={(event) => setDefaultEnvironmentId(event.target.value)}
										placeholder="可选，例如 env_local"
									/>
								</div>
							</CollapsibleContent>
						</Collapsible>

						{errorMsg ? (
							<Alert variant="destructive">
								<CircleAlert />
								<AlertDescription>{errorMsg}</AlertDescription>
							</Alert>
						) : null}
					</div>
				</div>
				<DialogFooter className="gap-2 sm:justify-between">
					{mode === 'edit' && current ? (
						<Button variant="ghost" disabled={saving} onClick={() => void archive()}>
							<Archive />
							归档
						</Button>
					) : (
						<span />
					)}
					<div className="flex items-center gap-2">
						<Button variant="outline" onClick={() => onOpenChange(false)}>
							取消
						</Button>
						<Button disabled={saving || !trimmedName} onClick={() => void save()}>
							{mode === 'create' ? (
								<>
									<PlusCircle />
									创建
								</>
							) : (
								'保存'
							)}
						</Button>
					</div>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
