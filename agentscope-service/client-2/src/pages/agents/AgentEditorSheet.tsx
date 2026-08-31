import { Archive, ChevronDown, CircleAlert, Copy, PlusCircle, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import {
	javaAgentApi,
	javaAgentMcpApi,
	javaCredentialApi,
	javaEnvironmentApi,
	type AgentShareGrant,
	type AgentToolset,
	type AgentVersionEntry,
	type CredentialSummary,
	type JavaAgent,
	type JavaEnvironment,
	type McpCatalogEntry,
	type McpServerSpec,
	type ShareTier,
	type SkillRef,
} from '@web/api';
import {
	AgentCapabilityFields,
	EMPTY_AGENT_CAPABILITIES,
	catalogEntryToMcpSpec,
	type AgentCapabilityConfig,
} from '@/components/form/AgentCapabilityFields';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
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
	/** Shared RUN/CLONE viewers cannot save. */
	readOnly?: boolean;
	onOpenChange: (open: boolean) => void;
	onSaved?: (agent: JavaAgent) => void;
	onArchived?: (id: string) => void;
}

const CATEGORY_OPTIONS = AGENT_CATEGORIES.filter((c): c is AgentCategory => c !== '全部');
const SHARE_TIERS: ShareTier[] = ['RUN', 'EDIT', 'CLONE'];
const TOOL_POLICIES = ['always_ask', 'always_allow', 'deny'] as const;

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

function agentToolsetDefault(tools?: AgentToolset[]): (typeof TOOL_POLICIES)[number] {
	const set = tools?.find((t) => t.type === 'agent_toolset');
	const policy = set?.defaultConfig?.permissionPolicy?.type;
	if (policy === 'always_allow' || policy === 'deny' || policy === 'always_ask') {
		return policy;
	}
	return 'always_ask';
}

function withToolPolicy(
	tools: AgentToolset[] | undefined,
	policy: (typeof TOOL_POLICIES)[number],
): AgentToolset[] {
	const list = [...(tools ?? [])];
	const idx = list.findIndex((t) => t.type === 'agent_toolset');
	const next: AgentToolset = {
		type: 'agent_toolset',
		defaultConfig: {
			enabled: true,
			permissionPolicy: { type: policy },
		},
	};
	if (idx >= 0) list[idx] = { ...list[idx], ...next };
	else list.unshift(next);
	return list;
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
	readOnly = false,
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
	const [defaultVaultIds, setDefaultVaultIds] = useState<string[]>([]);
	const [toolPolicy, setToolPolicy] =
		useState<(typeof TOOL_POLICIES)[number]>('always_ask');
	const [credentials, setCredentials] = useState<CredentialSummary[]>([]);
	const [environments, setEnvironments] = useState<JavaEnvironment[]>([]);
	const [catalogModels, setCatalogModels] = useState<Array<{ id: string; name?: string }>>([]);
	const [capabilities, setCapabilities] =
		useState<AgentCapabilityConfig>(EMPTY_AGENT_CAPABILITIES);
	const [mcpCatalog, setMcpCatalog] = useState<McpCatalogEntry[]>([]);
	const [shares, setShares] = useState<AgentShareGrant[]>([]);
	const [versions, setVersions] = useState<AgentVersionEntry[]>([]);
	const [shareUserId, setShareUserId] = useState('');
	const [shareTier, setShareTier] = useState<ShareTier>('RUN');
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
		setDefaultVaultIds(next?.defaultVaultIds ?? []);
		setToolPolicy(agentToolsetDefault(next?.tools));
	}, []);

	useEffect(() => {
		if (!open) {
			setErrorMsg('');
			setCapabilities(EMPTY_AGENT_CAPABILITIES);
			setShares([]);
			setVersions([]);
			return;
		}
		void javaCredentialApi
			.list()
			.then(setCredentials)
			.catch(() => setCredentials([]));
		void (async () => {
			try {
				const list = await javaEnvironmentApi.list();
				let active = list.filter((e) => !e.archivedAt);
				if (active.length === 0) {
					const created = await javaEnvironmentApi.getOrCreateDefault();
					active = [created];
				}
				setEnvironments(active);
				setDefaultEnvironmentId((prev) => prev || active[0]?.id || '');
			} catch {
				setEnvironments([]);
			}
		})();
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
		void javaAgentApi
			.listShares(agent.id)
			.then(setShares)
			.catch(() => setShares([]));
		void javaAgentApi
			.listVersions(agent.id)
			.then(setVersions)
			.catch(() => setVersions([]));
	}, [agent, applyAgent, mode, open]);

	useEffect(() => {
		if (!credentialId) {
			setCatalogModels([]);
			return;
		}
		const stored =
			credentials.find((c) => c.id === credentialId)?.models?.filter(Boolean) ?? [];
		setCatalogModels(stored.map((id) => ({ id, name: id })));
	}, [credentialId, credentials]);

	const trimmedName = name.trim();
	const canWrite = !readOnly;
	/** Shared EDIT may change prompt/tools only — not mounts, MCP secrets, or credentials. */
	const sharedEdit = current?.tierForCurrentUser === 'EDIT';
	const ownerWrite = canWrite && !sharedEdit;

	const save = async () => {
		if (!canWrite) return;
		if (!trimmedName) {
			setErrorMsg('请填写专家名称');
			return;
		}
		const modelTrim = model.trim();
		if (modelTrim && !credentialId) {
			setErrorMsg('请选择模型端点后再保存，或清空模型以使用平台默认。');
			return;
		}
		setSaving(true);
		setErrorMsg('');
		try {
			const binding =
				credentialId && modelTrim ? { credentialId, model: modelTrim } : null;
			const parsedMax = Number.parseInt(maxIters, 10);
			const maxItersValue = Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : 20;
			const skills = skillRefsFromConfig(capabilities);
			const desiredMcp = mcpSpecsFromConfig(
				capabilities,
				mcpCatalog,
				current?.mcpServers ?? [],
			);
			const tools = withToolPolicy(current?.tools, toolPolicy);

			if (mode === 'create') {
				const created = await javaAgentApi.create({
					name: trimmedName,
					description: description.trim() || undefined,
					category,
					system: system.trim() || undefined,
					model: modelTrim || undefined,
					modelBinding: binding,
					maxIters: maxItersValue,
					tools,
					skills,
					mcpServers: desiredMcp,
					defaultEnvironmentId: defaultEnvironmentId.trim() || null,
					defaultVaultIds,
				});
				try {
					await materializeLibrarySkillsOnAgent(created.id, skills);
				} catch (materializeError) {
					// Compensate: clear skill refs then delete the new Agent so UI failure
					// does not leave an orphan the user thinks was never created.
					try {
						if (skills.length > 0) {
							await rollbackAgentSkillRefs(created.id, []);
						}
						await javaAgentApi.delete(created.id);
						setErrorMsg(
							`Skill 绑定失败，已回滚创建：${
								materializeError instanceof Error
									? materializeError.message
									: String(materializeError)
							}`,
						);
					} catch (compensateError) {
						setErrorMsg(
							`专家已创建（${created.name}），但 Skill 绑定失败，请打开编辑页重试。补偿删除也失败：${
								compensateError instanceof Error
									? compensateError.message
									: String(compensateError)
							}`,
						);
						onSaved?.(created);
					}
					return;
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
			const sharedEdit = fresh.tierForCurrentUser === 'EDIT';
			let updated = await javaAgentApi.update(
				current.id,
				sharedEdit
					? {
							version: fresh.version,
							name: trimmedName,
							description: description.trim(),
							category,
							system: system.trim(),
							maxIters: maxItersValue,
							tools: withToolPolicy(fresh.tools, toolPolicy),
						}
					: {
							version: fresh.version,
							name: trimmedName,
							description: description.trim(),
							category,
							system: system.trim(),
							model: modelTrim || undefined,
							modelBinding: binding,
							maxIters: maxItersValue,
							skills,
							tools: withToolPolicy(fresh.tools, toolPolicy),
							defaultEnvironmentId: defaultEnvironmentId.trim() || null,
							defaultVaultIds,
						},
			);
			if (!sharedEdit) {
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
			} else {
				updated = await javaAgentApi.get(updated.id);
			}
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
		if (!current?.id || !canWrite) return;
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

	const cloneSelf = async () => {
		if (!current?.id) return;
		setSaving(true);
		try {
			const created = await javaAgentApi.clone(current.id);
			toast.success(`已克隆为「${created.name}」`);
			onSaved?.(created);
			onOpenChange(false);
		} catch (e) {
			setErrorMsg(formatApiErrorForAlert(e));
		} finally {
			setSaving(false);
		}
	};

	const addShare = async () => {
		if (!current?.id || !shareUserId.trim()) return;
		try {
			const next = await javaAgentApi.addShare(current.id, {
				granteeType: 'USER',
				granteeId: shareUserId.trim(),
				tier: shareTier,
			});
			setShares(next);
			setShareUserId('');
			toast.success('已分享');
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		}
	};

	const revokeShare = async (grant: AgentShareGrant) => {
		if (!current?.id) return;
		try {
			await javaAgentApi.revokeShare(current.id, grant.granteeType, grant.granteeId);
			setShares((prev) =>
				prev.filter(
					(s) =>
						!(
							s.granteeType === grant.granteeType &&
							s.granteeId === grant.granteeId
						),
				),
			);
			toast.success('已撤销');
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		}
	};

	const toggleVault = (id: string, on: boolean) => {
		setDefaultVaultIds((prev) =>
			on ? [...new Set([...prev, id])] : prev.filter((v) => v !== id),
		);
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="!w-[640px] !max-w-[min(640px,calc(100%-2rem))]">
				<DialogHeader>
					<DialogTitle>
						{mode === 'create' ? '创建专家' : readOnly ? '专家详情' : '编辑专家'}
						{readOnly ? (
							<Badge variant="secondary" className="ml-2 align-middle">
								只读
							</Badge>
						) : null}
					</DialogTitle>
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
									disabled={!canWrite}
									onChange={(event) => setName(event.target.value)}
									placeholder="我的专家"
								/>
							</div>
							<div className="space-y-1.5">
								<Label htmlFor="agent-description">描述</Label>
								<Input
									id="agent-description"
									value={description}
									disabled={!canWrite}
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
									disabled={!canWrite}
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
									disabled={!canWrite}
									onChange={(event) => setSystem(event.target.value)}
									placeholder="You're a helpful assistant."
									className="min-h-28 font-mono text-xs"
								/>
							</div>
							<div className="space-y-1.5">
								<Label>端点</Label>
								<Select
									value={credentialId || '__none__'}
									disabled={!ownerWrite}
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
								<Label htmlFor="agent-model">模型</Label>
								{catalogModels.length > 0 ? (
									<Select
										value={model || undefined}
										disabled={!ownerWrite}
										onValueChange={setModel}
									>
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
										disabled={!ownerWrite}
										onChange={(event) => setModel(event.target.value)}
										placeholder="留空则使用平台默认模型"
									/>
								)}
							</div>
						</div>

						{sharedEdit ? (
							<Alert>
								<CircleAlert />
								<AlertDescription>
									当前为分享的 EDIT 权限：可改名称/提示词/工具策略；模型端点、Vault、MCP
									与 Skill 绑定由所有者管理，保存时不会覆盖。
								</AlertDescription>
							</Alert>
						) : null}

						{ownerWrite ? (
							<AgentCapabilityFields
								agentId={mode === 'edit' ? current?.id : undefined}
								onChange={setCapabilities}
								onCatalogReady={setMcpCatalog}
							/>
						) : null}

						<Collapsible className="rounded-lg border">
							<CollapsibleTrigger className="group flex w-full items-center justify-between px-3 py-2 text-left text-sm font-medium hover:bg-muted/40">
								高级配置
								<ChevronDown className="size-4 text-muted-foreground transition-transform [[data-state=open]_&]:rotate-180" />
							</CollapsibleTrigger>
							<CollapsibleContent className="space-y-3 border-t px-3 pt-3 pb-3">
								<div className="space-y-1.5">
									<Label htmlFor="agent-max-iters">最大迭代次数</Label>
									<Input
										id="agent-max-iters"
										type="number"
										min={1}
										disabled={!canWrite}
										value={maxIters}
										onChange={(event) => setMaxIters(event.target.value)}
									/>
								</div>
								<div className="space-y-1.5">
									<Label>默认 Environment</Label>
									<Select
										value={defaultEnvironmentId || '__none__'}
										disabled={!ownerWrite}
										onValueChange={(v) =>
											setDefaultEnvironmentId(v === '__none__' ? '' : v)
										}
									>
										<SelectTrigger>
											<SelectValue placeholder="可选" />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="__none__">不指定</SelectItem>
											{environments.map((env) => (
												<SelectItem key={env.id} value={env.id}>
													{env.name} ({env.type})
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
								<div className="space-y-1.5">
									<Label>默认端点绑定（Vault）</Label>
									{credentials.length === 0 ? (
										<p className="text-xs text-muted-foreground">暂无端点</p>
									) : (
										<div className="space-y-1">
											{credentials.map((c) => {
												const on = defaultVaultIds.includes(c.id);
												return (
													<label
														key={c.id}
														className="flex items-center gap-2 text-sm"
													>
														<input
															type="checkbox"
															checked={on}
															disabled={!ownerWrite}
															onChange={(e) =>
																toggleVault(c.id, e.target.checked)
															}
														/>
														{c.label}
													</label>
												);
											})}
										</div>
									)}
								</div>
								<div className="space-y-1.5">
									<Label>内置工具默认权限</Label>
									<Select
										value={toolPolicy}
										disabled={!canWrite}
										onValueChange={(v) =>
											setToolPolicy(v as (typeof TOOL_POLICIES)[number])
										}
									>
										<SelectTrigger>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{TOOL_POLICIES.map((p) => (
												<SelectItem key={p} value={p}>
													{p}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
							</CollapsibleContent>
						</Collapsible>

						{mode === 'edit' && current?.id && canWrite ? (
							<Collapsible className="rounded-lg border">
								<CollapsibleTrigger className="group flex w-full items-center justify-between px-3 py-2 text-left text-sm font-medium hover:bg-muted/40">
									分享管理
									<ChevronDown className="size-4 text-muted-foreground transition-transform [[data-state=open]_&]:rotate-180" />
								</CollapsibleTrigger>
								<CollapsibleContent className="space-y-3 border-t px-3 pt-3 pb-3">
									<div className="flex flex-wrap gap-2">
										<Input
											className="min-w-[10rem] flex-1"
											placeholder="用户 ID"
											value={shareUserId}
											onChange={(e) => setShareUserId(e.target.value)}
										/>
										<Select
											value={shareTier}
											onValueChange={(v) => setShareTier(v as ShareTier)}
										>
											<SelectTrigger className="w-28">
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												{SHARE_TIERS.map((t) => (
													<SelectItem key={t} value={t}>
														{t}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
										<Button size="sm" onClick={() => void addShare()}>
											添加
										</Button>
									</div>
									{shares.length === 0 ? (
										<p className="text-xs text-muted-foreground">尚未分享</p>
									) : (
										shares.map((s) => (
											<div
												key={`${s.granteeType}:${s.granteeId}`}
												className="flex items-center justify-between text-sm"
											>
												<span>
													{s.granteeId}{' '}
													<Badge variant="outline">{s.tier}</Badge>
												</span>
												<Button
													size="icon-sm"
													variant="ghost"
													onClick={() => void revokeShare(s)}
												>
													<Trash2 className="size-3.5" />
												</Button>
											</div>
										))
									)}
								</CollapsibleContent>
							</Collapsible>
						) : null}

						{mode === 'edit' && versions.length > 0 ? (
							<Collapsible className="rounded-lg border">
								<CollapsibleTrigger className="group flex w-full items-center justify-between px-3 py-2 text-left text-sm font-medium hover:bg-muted/40">
									版本历史（只读）
									<ChevronDown className="size-4 text-muted-foreground transition-transform [[data-state=open]_&]:rotate-180" />
								</CollapsibleTrigger>
								<CollapsibleContent className="space-y-2 border-t px-3 pt-3 pb-3">
									<p className="text-xs text-muted-foreground">
										回滚请使用官方 Console；此处仅查看快照版本号。
									</p>
									{versions.map((v) => (
										<div
											key={v.version}
											className="flex items-center justify-between text-sm"
										>
											<span>v{v.version}</span>
											<span className="text-xs text-muted-foreground">
												{new Date(v.createdAt).toLocaleString()}
											</span>
										</div>
									))}
								</CollapsibleContent>
							</Collapsible>
						) : null}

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
						<div className="flex gap-1">
							{canWrite ? (
								<Button
									variant="ghost"
									disabled={saving}
									onClick={() => void archive()}
								>
									<Archive />
									归档
								</Button>
							) : null}
							<Button
								variant="ghost"
								disabled={saving}
								onClick={() => void cloneSelf()}
							>
								<Copy />
								克隆
							</Button>
						</div>
					) : (
						<span />
					)}
					<div className="flex items-center gap-2">
						<Button variant="outline" onClick={() => onOpenChange(false)}>
							{canWrite ? '取消' : '关闭'}
						</Button>
						{canWrite ? (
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
						) : null}
					</div>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
