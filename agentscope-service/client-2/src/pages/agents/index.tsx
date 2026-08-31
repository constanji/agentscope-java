import {
	Archive,
	Bot,
	Copy,
	MessageSquarePlus,
	MoreHorizontal,
	Pencil,
	Plus,
	RefreshCw,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import type { JavaAgentItem } from '@/domain/java';
import {
	FilterChip,
	MarketCard,
	MarketGrid,
	MarketplaceShell,
	MarketTag,
	SortChip,
} from '@/components/market/MarketplaceShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
	AGENT_CATEGORIES,
	classifyResource,
	type AgentCategoryFilter,
} from '@/constants/agentCategories';
import { useAgents } from '@/hooks/useAgents';
import { useMarketplaceMode } from '@/hooks/useMarketplaceMode';
import { formatApiErrorForAlert } from '@/lib/api-error';
import { AgentEditorSheet, type AgentEditorMode } from '@/pages/agents/AgentEditorSheet';
import { DRAFT_SESSION_SEGMENT } from '@/pages/chat/draft';
import { avatarTint, isUnreachableError } from '@/utils/common';

function classifyAgent(item: JavaAgentItem) {
	const stored = item.agent.category?.trim();
	if (stored && stored !== '全部') return stored;
	return classifyResource(
		`${item.displayName} ${item.description} ${item.agent.system ?? ''}`,
	);
}

/** Resource counts straight off the Agent DTO — no extra requests. */
function resourceCounts(item: JavaAgentItem) {
	return [
		{ label: '技能', count: item.agent.skills?.length ?? 0 },
		{ label: 'MCP', count: item.agent.mcpServers?.length ?? 0 },
		{ label: '端点', count: item.agent.defaultVaultIds?.length ?? 0 },
	].filter((entry) => entry.count > 0);
}

function AgentCard({
	item,
	onOpen,
	onStart,
	onEdit,
	onArchive,
	onClone,
}: {
	item: JavaAgentItem;
	onOpen: () => void;
	onStart: () => void;
	onEdit: () => void;
	onArchive: () => void;
	onClone: () => void;
}) {
	const category = classifyAgent(item);
	const canClone = item.editable || item.tier === 'CLONE';
	return (
		<MarketCard
			onClick={onOpen}
			onKeyDown={(event) => {
				if (event.key === 'Enter' || event.key === ' ') onOpen();
			}}
			tabIndex={0}
			role="button"
		>
			<div className="flex items-start gap-3">
				<span
					className="flex size-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
					style={avatarTint(item.agent.id)}
				>
					{item.displayName.slice(0, 1).toUpperCase()}
				</span>
				<div className="min-w-0 flex-1">
					<div className="flex min-w-0 items-center gap-2">
						<h2 className="truncate text-[15px] font-semibold">{item.displayName}</h2>
						{!item.editable && <Badge variant="secondary">共享</Badge>}
						{item.tier && item.tier !== 'OWNER' ? (
							<Badge variant="outline">{item.tier}</Badge>
						) : null}
					</div>
					<p className="mt-0.5 truncate text-xs text-muted-foreground">
						{item.editable ? '我' : item.agent.ownerId || '共享'}
					</p>
				</div>
			</div>
			<p className="mt-3 line-clamp-3 text-sm leading-6 text-muted-foreground">
				{item.description || '尚未设置描述。'}
			</p>
			<div className="mt-3 flex flex-wrap items-center gap-1.5">
				<MarketTag>{category}</MarketTag>
				{resourceCounts(item).map((entry) => (
					<MarketTag key={entry.label}>
						{entry.label} {entry.count}
					</MarketTag>
				))}
			</div>
			{(item.editable || canClone) && (
				<DropdownMenu>
					<DropdownMenuTrigger asChild onClick={(event) => event.stopPropagation()}>
						<Button
							size="icon-sm"
							variant="ghost"
							className="absolute right-3 top-3 opacity-0 group-hover:opacity-100"
							aria-label={`${item.displayName} 操作`}
						>
							<MoreHorizontal />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						{item.editable ? (
							<DropdownMenuItem
								onClick={(event) => {
									event.stopPropagation();
									onEdit();
								}}
							>
								<Pencil />
								编辑
							</DropdownMenuItem>
						) : null}
						<DropdownMenuItem
							onClick={(event) => {
								event.stopPropagation();
								onStart();
							}}
						>
							<MessageSquarePlus />
							开始任务
						</DropdownMenuItem>
						{canClone ? (
							<DropdownMenuItem
								onClick={(event) => {
									event.stopPropagation();
									onClone();
								}}
							>
								<Copy />
								克隆到我的专家
							</DropdownMenuItem>
						) : null}
						{item.editable ? (
							<DropdownMenuItem
								variant="destructive"
								onClick={(event) => {
									event.stopPropagation();
									onArchive();
								}}
							>
								<Archive />
								归档
							</DropdownMenuItem>
						) : null}
					</DropdownMenuContent>
				</DropdownMenu>
			)}
		</MarketCard>
	);
}

export function AgentsPage() {
	const navigate = useNavigate();
	const { mode, setMode } = useMarketplaceMode('mine');
	const { agents, loading, error, refetch, archive, clone } = useAgents('all');
	const [category, setCategory] = useState<AgentCategoryFilter>('全部');
	const [sort, setSort] = useState<'relevance' | 'updated'>('relevance');
	const [query, setQuery] = useState('');
	const [selected, setSelected] = useState<JavaAgentItem | null>(null);
	const [editorMode, setEditorMode] = useState<AgentEditorMode>('create');
	const [editing, setEditing] = useState<JavaAgentItem | null>(null);
	const [editorOpen, setEditorOpen] = useState(false);
	const [cloning, setCloning] = useState(false);

	const shown = useMemo(() => {
		const needle = query.trim().toLowerCase();
		const filtered = agents.filter((item) => {
			if (mode === 'discover' ? item.editable : !item.editable) return false;
			if (category !== '全部' && classifyAgent(item) !== category) return false;
			return (
				!needle ||
				[item.displayName, item.description, item.agent.system, item.agent.ownerId].some(
					(field) => field?.toLowerCase().includes(needle),
				)
			);
		});
		return sort === 'updated'
			? [...filtered].sort(
					(a, b) => (b.agent.updatedAt ?? 0) - (a.agent.updatedAt ?? 0),
				)
			: filtered;
	}, [agents, category, mode, query, sort]);

	const startTask = (item: JavaAgentItem) => {
		navigate(`/chat/${item.agent.id}/${DRAFT_SESSION_SEGMENT}`);
	};

	const openCreate = () => {
		setEditing(null);
		setEditorMode('create');
		setEditorOpen(true);
	};

	const openEdit = (item: JavaAgentItem) => {
		setEditing(item);
		setEditorMode('edit');
		setEditorOpen(true);
	};

	const archiveAgent = async (item: JavaAgentItem) => {
		if (!window.confirm(`确定归档「${item.displayName}」？归档后将不再出现在列表中。`)) return;
		try {
			await archive(item.agent.id);
			toast.success('已归档');
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		}
	};

	const cloneAgent = async (item: JavaAgentItem) => {
		setCloning(true);
		try {
			const created = await clone(item.agent.id);
			toast.success(`已复制到我的专家「${created.name}」`);
			setSelected(null);
			setMode('mine');
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setCloning(false);
		}
	};

	return (
		<MarketplaceShell
			title={mode === 'mine' ? '我的专家' : '专家'}
			kicker="专家"
			description="发现团队共享的专家，或管理你创建的专家。"
			query={query}
			onQueryChange={setQuery}
			searchPlaceholder="搜索专家名称或描述"
			mode={mode}
			onModeChange={(value) => {
				setMode(value);
				setQuery('');
			}}
			mineLabel="我的专家"
			onRefresh={() => void refetch()}
			refreshing={loading}
			action={
				<Button size="sm" className="h-9 rounded-full px-3.5" onClick={openCreate}>
					<Plus className="size-4" />
					创建专家
				</Button>
			}
			sorts={
				<>
					<SortChip active={sort === 'relevance'} onClick={() => setSort('relevance')}>
						综合
					</SortChip>
					<SortChip active={sort === 'updated'} onClick={() => setSort('updated')}>
						最新
					</SortChip>
				</>
			}
			filters={
				<div className="flex min-w-max items-center gap-1.5">
					{AGENT_CATEGORIES.map((item) => (
						<FilterChip
							key={item}
							active={category === item}
							onClick={() => setCategory(item)}
						>
							{item}
						</FilterChip>
					))}
				</div>
			}
		>
			{loading ? (
				<div className="py-20 text-center text-sm text-muted-foreground">
					正在加载专家...
				</div>
			) : isUnreachableError(error) ? (
				<div className="flex flex-col items-center gap-3 py-20">
					<p className="text-sm text-destructive">专家加载失败</p>
					<Button variant="outline" onClick={refetch}>
						<RefreshCw />
						重试
					</Button>
				</div>
			) : shown.length === 0 ? (
				<div className="rounded-2xl bg-muted/40 py-20 text-center">
					<Bot className="mx-auto mb-3 size-8 text-muted-foreground" />
					<p className="font-medium">
						{query || category !== '全部'
							? '没有匹配的专家'
							: mode === 'discover'
								? '暂无可发现的共享专家'
								: '暂无我的专家'}
					</p>
					<p className="mt-1 text-sm text-muted-foreground">
						{query || category !== '全部'
							? '尝试调整搜索或筛选条件。'
							: mode === 'discover'
								? '团队共享的只读专家会显示在这里。'
								: '创建一个专家后即可开始任务。'}
					</p>
					{mode === 'mine' && !query && category === '全部' ? (
						<Button className="mt-5" onClick={openCreate}>
							<Plus />
							创建专家
						</Button>
					) : null}
				</div>
			) : (
				<MarketGrid>
					{shown.map((item) => (
						<AgentCard
							key={item.agent.id}
							item={item}
							onOpen={() => setSelected(item)}
							onEdit={() => openEdit(item)}
							onStart={() => startTask(item)}
							onArchive={() => void archiveAgent(item)}
							onClone={() => void cloneAgent(item)}
						/>
					))}
				</MarketGrid>
			)}

			<Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
				<DialogContent className="sm:max-w-lg">
					<DialogHeader>
						<div className="flex items-center gap-3">
							<span
								className="flex size-11 items-center justify-center rounded-md text-lg font-semibold"
								style={avatarTint(selected?.agent.id ?? 'agent')}
							>
								{selected?.displayName.slice(0, 1)}
							</span>
							<div>
								<DialogTitle>{selected?.displayName}</DialogTitle>
								<p className="mt-1 text-xs text-muted-foreground">
									{selected?.editable
										? '我的专家'
										: `由 ${selected?.agent.ownerId ?? '他人'} 共享`}
								</p>
							</div>
						</div>
						<DialogDescription className="pt-3 leading-6 whitespace-pre-wrap">
							{selected?.description || '尚未设置描述。'}
						</DialogDescription>
					</DialogHeader>
					<div className="flex flex-wrap gap-2">
						<Badge variant="outline">{selected?.editable ? '可编辑' : '只读共享'}</Badge>
						{selected?.tier && selected.tier !== 'OWNER' ? (
							<Badge variant="outline">{selected.tier}</Badge>
						) : null}
					</div>
					<DialogFooter>
						{selected && !selected.editable ? (
							<Button
								variant="outline"
								disabled={cloning}
								onClick={() => void cloneAgent(selected)}
							>
								<Copy />
								{cloning ? '复制中...' : '复制到我的专家'}
							</Button>
						) : null}
						{selected?.editable ? (
							<Button
								variant="outline"
								onClick={() => {
									openEdit(selected);
									setSelected(null);
								}}
							>
								<Pencil />
								编辑
							</Button>
						) : null}
						{selected ? (
							<Button onClick={() => startTask(selected)}>
								<MessageSquarePlus />
								开始任务
							</Button>
						) : null}
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<AgentEditorSheet
				open={editorOpen}
				mode={editorMode}
				agent={editing?.agent ?? null}
				readOnly={editing ? !editing.editable : false}
				onOpenChange={setEditorOpen}
				onSaved={() => void refetch()}
				onArchived={() => void refetch()}
			/>
		</MarketplaceShell>
	);
}
