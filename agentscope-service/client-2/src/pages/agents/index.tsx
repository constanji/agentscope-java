import {
	Archive,
	Bot,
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
import { FilterChip, MarketCard, MarketGrid, MarketplaceShell, MarketTag, SortChip } from '@/components/market/MarketplaceShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AGENT_CATEGORIES, classifyResource, type AgentCategoryFilter } from '@/constants/agentCategories';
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
	onEdit,
	onStart,
	onArchive,
}: {
	item: JavaAgentItem;
	onEdit: () => void;
	onStart: () => void;
	onArchive: () => void;
}) {
	const category = classifyAgent(item);
	return (
		<MarketCard
			onClick={onEdit}
			onKeyDown={(event) => {
				if (event.key === 'Enter' || event.key === ' ') onEdit();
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
			{item.editable && (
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
						<DropdownMenuItem
							onClick={(event) => {
								event.stopPropagation();
								onEdit();
							}}
						>
							<Pencil />
							编辑
						</DropdownMenuItem>
						<DropdownMenuItem
							onClick={(event) => {
								event.stopPropagation();
								onStart();
							}}
						>
							<MessageSquarePlus />
							开始任务
						</DropdownMenuItem>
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
					</DropdownMenuContent>
				</DropdownMenu>
			)}
		</MarketCard>
	);
}

export function AgentsPage() {
	const navigate = useNavigate();
	const { agents, loading, error, refetch, archive } = useAgents();
	const { mode, setMode } = useMarketplaceMode('mine');
	const [category, setCategory] = useState<AgentCategoryFilter>('全部');
	const [sort, setSort] = useState<'relevance' | 'updated'>('relevance');
	const [query, setQuery] = useState('');
	const [editorMode, setEditorMode] = useState<AgentEditorMode>('create');
	const [editing, setEditing] = useState<JavaAgentItem | null>(null);
	const [editorOpen, setEditorOpen] = useState(false);

	const shown = useMemo(() => {
		const needle = query.trim().toLowerCase();
		const filtered = agents.filter((item) => {
			if (mode === 'discover') return false;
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
								: '创建一个专家，随后可绑定技能与 MCP。'}
					</p>
					{!query && category === '全部' && mode !== 'discover' ? (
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
							onEdit={() => openEdit(item)}
							onStart={() => startTask(item)}
							onArchive={() => void archiveAgent(item)}
						/>
					))}
				</MarketGrid>
			)}

			<AgentEditorSheet
				open={editorOpen}
				mode={editorMode}
				agent={editing?.agent ?? null}
				onOpenChange={setEditorOpen}
				onSaved={() => void refetch()}
				onArchived={() => void refetch()}
			/>
		</MarketplaceShell>
	);
}
