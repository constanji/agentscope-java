import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Plus, Trash2 } from 'lucide-react';

import {
	javaAgentApi,
	javaAgentMcpApi,
	javaWorkspaceApi,
	type McpCatalogEntry,
	type McpServerSpec,
	type SkillRef,
} from '@web/api';
import {
	AgentCapabilityPickerDialog,
	type PickerMcpItem,
	type PickerSkillItem,
} from '@/components/form/AgentCapabilityPickerDialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import {
	getOrCreateSkillLibrary,
	librarySkillRef,
	skillRefKey,
	skillRefName,
} from '@/lib/skillLibrary';

export type AgentCapabilityConfig = {
	skillsEnabled: boolean;
	/** Formal SkillRef rows (must include workspaceId for library binds). */
	skills: SkillRef[];
	mcpIds: string[];
};

export const EMPTY_AGENT_CAPABILITIES: AgentCapabilityConfig = {
	skillsEnabled: false,
	skills: [],
	mcpIds: [],
};

export function catalogEntryToMcpSpec(entry: McpCatalogEntry): McpServerSpec {
	return {
		name: entry.name,
		type: entry.url ? 'url' : 'stdio',
		transport: entry.transport,
		url: entry.url,
		command: entry.command,
		args: entry.args,
		env: entry.env,
		headers: entry.headers,
		queryParams: entry.queryParams,
	};
}

function CapabilityCard({
	title,
	hint,
	action,
	children,
}: {
	title: string;
	hint?: string;
	action?: ReactNode;
	children: ReactNode;
}) {
	return (
		<section className="rounded-lg border p-3">
			<div className="mb-2 flex items-start justify-between gap-3">
				<div>
					<p className="text-sm font-medium">{title}</p>
					{hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
				</div>
				{action}
			</div>
			{children}
		</section>
	);
}

function BoundRow({
	title,
	kind,
	onRemove,
}: {
	title: string;
	kind: string;
	onRemove: () => void;
}) {
	return (
		<div className="flex items-center justify-between rounded-md px-1 py-1.5 hover:bg-muted/40">
			<div className="min-w-0">
				<p className="truncate text-sm">{title}</p>
				<p className="text-[10px] text-muted-foreground">{kind}</p>
			</div>
			<button
				type="button"
				className="text-destructive hover:text-destructive/80"
				onClick={onRemove}
				aria-label={`移除 ${title}`}
			>
				<Trash2 className="size-3.5" />
			</button>
		</div>
	);
}

interface Props {
	agentId?: string;
	onChange: (config: AgentCapabilityConfig) => void;
	onCatalogReady?: (catalog: McpCatalogEntry[]) => void;
	/** Expose library workspace id so the parent can materialize on save. */
	onLibraryReady?: (libraryId: string) => void;
}

export function AgentCapabilityFields({
	agentId,
	onChange,
	onCatalogReady,
	onLibraryReady,
}: Props) {
	const [config, setConfig] = useState<AgentCapabilityConfig>(EMPTY_AGENT_CAPABILITIES);
	const [picking, setPicking] = useState(false);
	const [loading, setLoading] = useState(false);
	const [libraryId, setLibraryId] = useState('');
	const [skills, setSkills] = useState<PickerSkillItem[]>([]);
	const [mcps, setMcps] = useState<PickerMcpItem[]>([]);

	useEffect(() => {
		let cancelled = false;
		setLoading(true);
		void (async () => {
			try {
				const catalog = await javaAgentMcpApi
					.listPlatformCatalog()
					.catch(() => [] as McpCatalogEntry[]);

				let libId = '';
				const skillMap = new Map<string, PickerSkillItem>();
				try {
					const library = await getOrCreateSkillLibrary();
					libId = library.id;
					const disk = await javaWorkspaceApi.listSkills(library.id).catch(() => []);
					for (const skill of disk) {
						const key = skill.dirName || skill.name;
						skillMap.set(key, {
							id: key,
							name: skill.name,
							description: skill.description,
						});
					}
				} catch {
					// Library unavailable — picker stays empty for skills.
				}

				const catalogMap = new Map(catalog.map((entry) => [entry.id || entry.name, entry]));
				const mcpItems: PickerMcpItem[] = [];
				try {
					const { listLibraryMcps } = await import('@/lib/mcpLibrary');
					const { servers } = await listLibraryMcps();
					for (const server of servers) {
						const id = server.name;
						if (!catalogMap.has(id)) {
							catalogMap.set(id, {
								id,
								name: server.name,
								description: server.url || server.command || server.transport,
								transport: server.transport || 'sse',
								url: server.url,
								command: server.command,
								args: server.args,
								env: server.env,
								headers: server.headers,
								queryParams: server.queryParams,
							});
						}
						mcpItems.push({
							id,
							name: server.name,
							description: server.url || server.command || '个人库 MCP',
						});
					}
				} catch {
					// fall through to platform catalog
				}
				for (const entry of catalog) {
					const id = entry.id || entry.name;
					if (!mcpItems.some((m) => m.id === id)) {
						mcpItems.push({
							id,
							name: entry.name,
							description: entry.description,
						});
					}
				}

				if (agentId) {
					const agent = await javaAgentApi.get(agentId).catch(() => null);
					if (agent) {
						for (const ref of agent.skills ?? []) {
							const name = skillRefName(ref);
							const key = skillRefKey(ref);
							if (name && !skillMap.has(name) && !skillMap.has(key)) {
								skillMap.set(name, {
									id: name,
									name,
									description: ref.workspaceId
										? `来自 Workspace ${ref.workspaceId}`
										: '绑定引用（文件可能已缺失）',
								});
							}
						}
						for (const server of agent.mcpServers ?? []) {
							const id = server.name;
							if (!catalogMap.has(id)) {
								catalogMap.set(id, {
									id,
									name: server.name,
									description: server.url || server.transport,
									transport: server.transport || 'sse',
									url: server.url,
									command: server.command,
									args: server.args,
									env: server.env,
									headers: server.headers,
									queryParams: server.queryParams,
								});
								mcpItems.push({
									id,
									name: server.name,
									description: server.url || server.transport,
								});
							}
						}
						if (!cancelled) {
							const next: AgentCapabilityConfig = {
								skillsEnabled: (agent.skills ?? []).length > 0,
								skills: (agent.skills ?? []).map((ref) =>
									ref.workspaceId || !libId
										? ref
										: librarySkillRef(libId, skillRefName(ref)),
								),
								mcpIds: (agent.mcpServers ?? []).map((s) => s.name),
							};
							setConfig(next);
							onChange(next);
						}
					}
				} else if (!cancelled) {
					setConfig(EMPTY_AGENT_CAPABILITIES);
					onChange(EMPTY_AGENT_CAPABILITIES);
				}

				if (!cancelled) {
					setLibraryId(libId);
					if (libId) onLibraryReady?.(libId);
					setSkills([...skillMap.values()]);
					setMcps(mcpItems);
					onCatalogReady?.([...catalogMap.values()]);
				}
			} finally {
				if (!cancelled) setLoading(false);
			}
		})();
		return () => {
			cancelled = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [agentId]);

	const update = (next: AgentCapabilityConfig) => {
		setConfig(next);
		onChange(next);
	};

	const selectedSkillIds = useMemo(
		() => config.skills.map((ref) => skillRefName(ref)).filter(Boolean),
		[config.skills],
	);

	const selectedSkills = useMemo(
		() => skills.filter((skill) => selectedSkillIds.includes(skill.id)),
		[selectedSkillIds, skills],
	);
	const selectedMcps = useMemo(
		() => mcps.filter((mcp) => config.mcpIds.includes(mcp.id)),
		[config.mcpIds, mcps],
	);

	return (
		<div className="flex flex-col gap-3">
			<CapabilityCard
				title="沙箱"
				hint="聊天时使用工作区沙箱运行命令、读写文件。对应 BeCause 的代码解释器。"
			>
				<label className="flex items-start gap-2 rounded-md p-1">
					<Checkbox checked disabled />
					<span className="min-w-0">
						<span className="block text-sm">启用沙箱</span>
						<span className="block text-xs text-muted-foreground">
							当前专家会话默认带工作区沙箱，暂不支持单独关闭。
						</span>
					</span>
				</label>
			</CapabilityCard>

			<CapabilityCard
				title="能力"
				hint="从个人技能库绑定 Skill；从个人 MCP 库或平台目录选择 MCP。Marketplace/目录安装请先在技能/MCP 页完成。"
				action={
					<div className="flex items-center gap-2">
						<span className="text-xs text-muted-foreground">启用技能</span>
						<Switch
							checked={config.skillsEnabled}
							onCheckedChange={(checked) => update({ ...config, skillsEnabled: checked })}
						/>
					</div>
				}
			>
				{selectedSkills.length === 0 && selectedMcps.length === 0 ? (
					<p className="mb-2 px-1 text-xs text-muted-foreground">尚未添加技能或 MCP。</p>
				) : (
					<div className="mb-2">
						{selectedSkills.map((skill) => (
							<BoundRow
								key={skill.id}
								title={skill.name}
								kind={libraryId ? `个人库 · ${libraryId.slice(0, 8)}…` : '技能'}
								onRemove={() =>
									update({
										...config,
										skills: config.skills.filter(
											(ref) => skillRefName(ref) !== skill.id,
										),
									})
								}
							/>
						))}
						{selectedMcps.map((mcp) => (
							<BoundRow
								key={mcp.id}
								title={mcp.name}
								kind="本专家 MCP"
								onRemove={() =>
									update({
										...config,
										mcpIds: config.mcpIds.filter((id) => id !== mcp.id),
									})
								}
							/>
						))}
					</div>
				)}
				<Button type="button" variant="outline" className="w-full" onClick={() => setPicking(true)}>
					<Plus className="size-3.5" />
					添加工具
				</Button>
			</CapabilityCard>

			<AgentCapabilityPickerDialog
				open={picking}
				onOpenChange={setPicking}
				skills={skills}
				mcps={mcps}
				loading={loading}
				skillIds={selectedSkillIds}
				mcpIds={config.mcpIds}
				onToggleSkill={(id, selected) => {
					if (!libraryId) return;
					const nextSkills = selected
						? [
								...config.skills.filter((ref) => skillRefName(ref) !== id),
								librarySkillRef(libraryId, id),
							]
						: config.skills.filter((ref) => skillRefName(ref) !== id);
					update({
						...config,
						skills: nextSkills,
						skillsEnabled: selected ? true : config.skillsEnabled,
					});
				}}
				onToggleMcp={(id, selected) => {
					const ids = selected
						? [...config.mcpIds, id]
						: config.mcpIds.filter((item) => item !== id);
					update({ ...config, mcpIds: ids });
				}}
			/>
		</div>
	);
}
