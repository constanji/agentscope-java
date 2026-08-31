import { Check, Download, Plus, Plug, RefreshCw, Sparkles, Trash2, TriangleAlert, Upload } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
	javaAgentApi,
	javaMarketplaceApi,
	javaWorkspaceApi,
	type JavaAgent,
	type Marketplace,
	type MarketplaceSkill,
	type WorkspaceSkillDetail,
	type WorkspaceSkillInfo,
} from '@web/api';
import {
	FilterChip,
	MarketCard,
	MarketGrid,
	MarketplaceShell,
	MarketTag,
	SortChip,
} from '@/components/market/MarketplaceShell';
import { Markdown } from '@/components/markdown';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { AGENT_CATEGORIES, classifyResource, type AgentCategoryFilter } from '@/constants/agentCategories';
import { useMarketplaceMode } from '@/hooks/useMarketplaceMode';
import { formatApiErrorForAlert } from '@/lib/api-error';
import {
	filterCatalogByScope,
	filterLibraryByOrigin,
	resolveMarketplaceScope,
	toCatalogItem,
	toLibraryItem,
} from '@/lib/skillHub';
import {
	installTargetLabel,
	libraryOriginLabel,
	marketplaceScopeLabel,
	type MarketplaceScope,
	type SkillHubCatalogItem,
	type SkillHubLibraryItem,
	type SkillOriginKind,
} from '@/lib/skillHubModel';
import {
	formatSkillPurgeError,
	getOrCreateSkillLibrary,
	purgeAgentSkillBindings,
	skillRefName,
	type SkillPurgeResult,
} from '@/lib/skillLibrary';
import { avatarTint, isUnreachableError } from '@/utils/common';

type SkillDetail = {
	name: string;
	dirName: string;
	description: string;
	origin: string;
	version?: string;
	tags?: string[];
	author?: string;
	kind: 'catalog' | 'installed';
	markdown?: string;
	resources?: Record<string, string>;
	resourceCount?: number;
	hasScripts?: boolean;
	hasReferences?: boolean;
	boundAgents?: string[];
	detailError?: string;
	detailLoading?: boolean;
	catalogItem?: SkillHubCatalogItem;
	libraryItem?: SkillHubLibraryItem;
};

type PendingSkillPurge = {
	skillName: string;
	libraryId: string;
	result: SkillPurgeResult;
};

type DiscoverScope = Extract<MarketplaceScope, 'public' | 'organization'>;
type MineOriginFilter = SkillOriginKind | 'all';

function classifySkill(name: string, description?: string | null, tags: string[] = []) {
	return classifyResource(`${name} ${description ?? ''}`, tags);
}

function installedAtMs(skill: WorkspaceSkillInfo): number {
	const raw = skill.marketplace?.installedAt;
	if (!raw) return 0;
	const parsed = Date.parse(raw);
	return Number.isNaN(parsed) ? 0 : parsed;
}

function skillKey(skill: { dirName?: string; name: string }) {
	return skill.dirName || skill.name;
}

function SkillMarketCard({
	title,
	subtitle,
	description,
	tags,
	badges,
	actionLabel,
	actionDisabled,
	busy,
	onOpen,
	onAction,
	actionIcon,
}: {
	title: string;
	subtitle: string;
	description: string;
	tags: string[];
	badges?: string[];
	actionLabel: string;
	actionDisabled?: boolean;
	busy?: boolean;
	onOpen: () => void;
	onAction: () => void;
	actionIcon: 'download' | 'check' | 'trash';
}) {
	return (
		<MarketCard
			onClick={onOpen}
			onKeyDown={(event) => {
				if (event.key === 'Enter' || event.key === ' ') onOpen();
			}}
			tabIndex={0}
			role="button"
		>
			<button
				type="button"
				className="absolute top-3 right-3 flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-40"
				disabled={busy || actionDisabled}
				onClick={(event) => {
					event.stopPropagation();
					onAction();
				}}
				aria-label={actionLabel}
				title={actionLabel}
			>
				{actionIcon === 'trash' ? (
					<Trash2 className="size-4" />
				) : actionIcon === 'check' ? (
					<Check className="size-4" />
				) : (
					<Download className="size-4" />
				)}
			</button>
			<div className="flex items-start gap-3 pr-8">
				<span
					className="flex size-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
					style={avatarTint(title)}
				>
					{title.slice(0, 1).toUpperCase()}
				</span>
				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-2">
						<h2 className="truncate text-[15px] font-semibold">{title}</h2>
						{badges?.map((badge) => (
							<Badge key={badge} variant="secondary">
								{badge}
							</Badge>
						))}
					</div>
					<p className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</p>
				</div>
			</div>
			<p className="mt-3 line-clamp-3 text-sm leading-6 text-muted-foreground">
				{description || '暂无描述'}
			</p>
			<div className="mt-3 flex min-w-0 flex-wrap gap-1.5">
				{tags.slice(0, 4).map((tag) => (
					<MarketTag key={tag}>{tag}</MarketTag>
				))}
			</div>
		</MarketCard>
	);
}

/**
 * SkillHub — 个人库 + 组织/公共市场统一入口。
 * 市场目录项不可直接绑定专家；安装到「我的技能」后才可绑定。
 */
export function SkillPage() {
	const [libraryId, setLibraryId] = useState('');
	const [marketplaces, setMarketplaces] = useState<Marketplace[]>([]);
	const [marketplaceId, setMarketplaceId] = useState('');
	const [catalog, setCatalog] = useState<MarketplaceSkill[]>([]);
	const [installed, setInstalled] = useState<WorkspaceSkillInfo[]>([]);

	const { mode, setMode } = useMarketplaceMode('discover');
	const [discoverScope, setDiscoverScope] = useState<DiscoverScope>('public');
	const [mineOrigin, setMineOrigin] = useState<MineOriginFilter>('all');
	const [query, setQuery] = useState('');
	const [category, setCategory] = useState<AgentCategoryFilter>('全部');
	const [sort, setSort] = useState<'relevance' | 'popular' | 'latest'>('relevance');
	const [loading, setLoading] = useState(false);
	const [busyName, setBusyName] = useState('');
	const [detail, setDetail] = useState<SkillDetail | null>(null);
	const [loadError, setLoadError] = useState<unknown>(null);

	const [uploadOpen, setUploadOpen] = useState(false);
	const [uploadName, setUploadName] = useState('');
	const [uploadMarkdown, setUploadMarkdown] = useState('');
	const [uploading, setUploading] = useState(false);

	const [sourceOpen, setSourceOpen] = useState(false);
	const [sourceName, setSourceName] = useState('ClawHub');
	const [sourceUrl, setSourceUrl] = useState('');
	const [sourceBusy, setSourceBusy] = useState(false);
	const [pendingPurge, setPendingPurge] = useState<PendingSkillPurge | null>(null);
	const [purgeRetrying, setPurgeRetrying] = useState(false);

	const bootstrap = useCallback(async () => {
		const [library, marketList] = await Promise.all([
			getOrCreateSkillLibrary(),
			javaMarketplaceApi.list().catch(() => [] as Marketplace[]),
		]);
		setLibraryId(library.id);
		setMarketplaces(marketList);
		const firstEnabled = marketList.find((m) => m.enabled) ?? marketList[0];
		if (firstEnabled) setMarketplaceId(firstEnabled.id);
		return { libraryId: library.id, marketplaceId: firstEnabled?.id ?? '' };
	}, []);

	useEffect(() => {
		void bootstrap().catch((e) => {
			setLoadError(e);
			toast.error(formatApiErrorForAlert(e));
		});
	}, [bootstrap]);

	const [boundBySkill, setBoundBySkill] = useState<Record<string, string[]>>({});

	const refreshBindings = useCallback(async (libId: string, skills: WorkspaceSkillInfo[]) => {
		const agents = await javaAgentApi.list().catch(() => [] as JavaAgent[]);
		const map: Record<string, string[]> = {};
		for (const skill of skills) {
			const key = skill.dirName || skill.name;
			map[key] = agents
				.filter((agent) =>
					(agent.skills ?? []).some((ref) => {
						const name = skillRefName(ref);
						if (name !== skill.name && name !== skill.dirName) return false;
						if (!ref.workspaceId) return true;
						return ref.workspaceId === libId;
					}),
				)
				.map((agent) => agent.name);
		}
		setBoundBySkill(map);
	}, []);

	const load = useCallback(async () => {
		setLoading(true);
		setLoadError(null);
		try {
			let libId = libraryId;
			let marketId = marketplaceId;
			if (!libId) {
				const boot = await bootstrap();
				libId = boot.libraryId;
				marketId = marketId || boot.marketplaceId;
			}
			const [disk, market] = await Promise.all([
				javaWorkspaceApi.listSkills(libId).catch(() => [] as WorkspaceSkillInfo[]),
				marketId
					? javaMarketplaceApi.browseSkills(marketId).catch(() => [] as MarketplaceSkill[])
					: Promise.resolve([] as MarketplaceSkill[]),
			]);
			setInstalled(disk);
			setCatalog(market);
			await refreshBindings(libId, disk);
		} catch (e) {
			setLoadError(e);
			toast.error(formatApiErrorForAlert(e));
			setInstalled([]);
			setCatalog([]);
		} finally {
			setLoading(false);
		}
	}, [bootstrap, libraryId, marketplaceId, refreshBindings]);

	useEffect(() => {
		if (!libraryId && !marketplaceId) return;
		void load();
	}, [libraryId, marketplaceId, load]);

	const scopedMarkets = useMemo(
		() => marketplaces.filter((m) => resolveMarketplaceScope(m) === discoverScope),
		[marketplaces, discoverScope],
	);

	useEffect(() => {
		if (mode !== 'discover') return;
		if (scopedMarkets.length === 0) {
			setMarketplaceId('');
			return;
		}
		if (!scopedMarkets.some((m) => m.id === marketplaceId)) {
			setMarketplaceId(scopedMarkets[0]!.id);
		}
	}, [mode, scopedMarkets, marketplaceId]);

	const catalogItems = useMemo(() => {
		const market = marketplaces.find((m) => m.id === marketplaceId);
		if (!market) return [] as SkillHubCatalogItem[];
		return catalog.map((skill) => toCatalogItem(market, skill, installed));
	}, [catalog, installed, marketplaceId, marketplaces]);

	const libraryItems = useMemo(() => {
		if (!libraryId) return [] as SkillHubLibraryItem[];
		return installed.map((skill) =>
			toLibraryItem(libraryId, skill, boundBySkill[skillKey(skill)] ?? []),
		);
	}, [boundBySkill, installed, libraryId]);

	const needle = query.trim().toLowerCase();
	const matches = useCallback(
		(name: string, description?: string | null, tags: string[] = []) => {
			if (category !== '全部' && classifySkill(name, description, tags) !== category) {
				return false;
			}
			return (
				!needle ||
				name.toLowerCase().includes(needle) ||
				(description ?? '').toLowerCase().includes(needle) ||
				tags.some((tag) => tag.toLowerCase().includes(needle))
			);
		},
		[category, needle],
	);

	const shownCatalog = useMemo(() => {
		const scoped = filterCatalogByScope(catalogItems, discoverScope).filter((s) =>
			matches(s.name, s.description, s.tags),
		);
		if (sort === 'popular') {
			return [...scoped].sort(
				(a, b) => (b.installs ?? 0) - (a.installs ?? 0) || a.name.localeCompare(b.name),
			);
		}
		if (sort === 'latest') {
			return [...scoped].sort(
				(a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.name.localeCompare(b.name),
			);
		}
		return scoped;
	}, [catalogItems, discoverScope, matches, sort]);

	const shownLibrary = useMemo(() => {
		const scoped = filterLibraryByOrigin(libraryItems, mineOrigin).filter((s) =>
			matches(s.name, s.description),
		);
		if (sort === 'latest') {
			const byName = new Map(installed.map((s) => [skillKey(s), installedAtMs(s)]));
			return [...scoped].sort(
				(a, b) =>
					(byName.get(a.dirName) ?? 0) - (byName.get(b.dirName) ?? 0) ||
					a.name.localeCompare(b.name),
			);
		}
		return scoped;
	}, [installed, libraryItems, matches, mineOrigin, sort]);

	const showPopular = catalogItems.some((item) => item.installs != null);
	const showLatest =
		mode === 'mine' || catalogItems.some((item) => item.updatedAt != null);

	const installToUserLibrary = async (item: SkillHubCatalogItem) => {
		if (!libraryId) {
			toast.error('个人技能库未就绪');
			return;
		}
		if (!item.canInstallToUser) {
			toast.error('当前账号无权安装此技能');
			return;
		}
		setBusyName(item.name);
		try {
			await javaWorkspaceApi.marketplaceInstall(libraryId, {
				marketplaceId: item.marketplaceId,
				skillName: item.name,
				version: item.version,
				targetScope: 'user',
			});
			toast.success(`已安装到我的技能：${item.name}`);
			setMode('mine');
			setMineOrigin('marketplace_install');
			await load();
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setBusyName('');
		}
	};

	const applyPurgeResult = (
		skillLabel: string,
		libraryIdForPurge: string,
		skillName: string,
		result: SkillPurgeResult,
		libraryDeleted: boolean,
	) => {
		const failedNames = result.failed.map((f) => f.agent.name);
		const remainingNames = result.remaining.map((a) => a.name);
		const unresolved = [...new Set([...failedNames, ...remainingNames])];
		if (unresolved.length === 0) {
			setPendingPurge(null);
			toast.success(
				result.cleaned.length > 0
					? `已删除 ${skillLabel}，并清理 ${result.cleaned.length} 个专家（引用 + 工作区副本）`
					: `已删除 ${skillLabel}`,
			);
			return;
		}
		setPendingPurge({ skillName, libraryId: libraryIdForPurge, result });
		const detail = result.failed
			.map((f) => `${f.agent.name}: ${formatSkillPurgeError(f.error)}`)
			.join('；');
		toast.error(
			libraryDeleted
				? `「${skillLabel}」已从个人库删除，但部分专家未清理干净（${unresolved.join('、')}）${detail ? ` — ${detail}` : ''}。请点击重试。`
				: `部分专家解除绑定失败（${unresolved.join('、')}）${detail ? ` — ${detail}` : ''}。个人库未删除，请重试后再删。`,
		);
	};

	const retryPendingPurge = async () => {
		if (!pendingPurge) return;
		setPurgeRetrying(true);
		try {
			const orphanAgents = [
				...pendingPurge.result.failed.map((f) => f.agent),
				...pendingPurge.result.remaining,
			].filter((agent, index, arr) => arr.findIndex((a) => a.id === agent.id) === index);
			const result = await purgeAgentSkillBindings(
				pendingPurge.libraryId,
				pendingPurge.skillName,
				{ orphanAgents },
			);
			applyPurgeResult(
				pendingPurge.skillName,
				pendingPurge.libraryId,
				pendingPurge.skillName,
				result,
				true,
			);
			await load();
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setPurgeRetrying(false);
		}
	};

	const openLibraryDetail = async (item: SkillHubLibraryItem) => {
		const originLabel = `${libraryOriginLabel(item.origin)}${
			item.installedFrom?.marketplaceName
				? ` · ${item.installedFrom.marketplaceName}`
				: item.installedFrom?.skillName
					? ` · ${item.installedFrom.skillName}`
					: ''
		}`;
		setDetail({
			name: item.name,
			dirName: item.dirName,
			description: item.description || '无描述',
			origin: originLabel,
			version: item.version,
			author: item.publisher,
			kind: 'installed',
			resourceCount: item.resourceCount,
			hasScripts: item.hasScripts,
			hasReferences: item.hasReferences,
			boundAgents: item.boundAgentNames,
			libraryItem: item,
			detailLoading: true,
		});
		if (!libraryId) return;
		try {
			const full: WorkspaceSkillDetail = await javaWorkspaceApi.getSkill(
				libraryId,
				item.dirName,
			);
			setDetail({
				name: full.name || item.name,
				dirName: item.dirName,
				description: full.description || item.description || '无描述',
				origin: originLabel,
				version: item.version,
				author: item.publisher,
				kind: 'installed',
				markdown: full.markdown,
				resources: full.resources,
				resourceCount: Object.keys(full.resources ?? {}).length || item.resourceCount,
				hasScripts: item.hasScripts,
				hasReferences: item.hasReferences,
				boundAgents: item.boundAgentNames,
				libraryItem: item,
				detailLoading: false,
			});
		} catch (e) {
			setDetail((prev) =>
				prev
					? {
							...prev,
							detailLoading: false,
							detailError: formatApiErrorForAlert(e),
						}
					: prev,
			);
		}
	};

	const openCatalogDetail = (item: SkillHubCatalogItem) => {
		setDetail({
			name: item.name,
			dirName: item.name,
			description: item.description || '无描述',
			origin: `${marketplaceScopeLabel(item.marketplaceScope)} · ${item.marketplaceName}`,
			version: item.version,
			author: item.publisher,
			tags: item.tags,
			kind: 'catalog',
			catalogItem: item,
		});
	};

	const removeLibrarySkill = async (item: SkillHubLibraryItem) => {
		if (!libraryId) return;
		const skillName = item.dirName;
		const bound = item.boundAgentNames;
		const confirmMsg =
			bound.length > 0
				? `「${item.name}」仍绑定到 ${bound.length} 个专家（${bound.join('、')}）。删除将同时清理引用与工作区物化副本，是否继续？`
				: `确定从我的技能删除「${item.name}」？此操作不会删除市场上的原始条目。`;
		if (!window.confirm(confirmMsg)) return;
		setBusyName(skillName);
		try {
			const purgeResult = await purgeAgentSkillBindings(libraryId, skillName);
			if (purgeResult.failed.length > 0 || purgeResult.remaining.length > 0) {
				applyPurgeResult(item.name, libraryId, skillName, purgeResult, false);
				await load();
				return;
			}
			await javaWorkspaceApi.deleteSkill(libraryId, skillName);
			applyPurgeResult(item.name, libraryId, skillName, purgeResult, true);
			if (detail?.dirName === skillName || detail?.name === item.name) setDetail(null);
			await load();
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setBusyName('');
		}
	};

	const submitUpload = async () => {
		const name = uploadName.trim();
		if (!libraryId) {
			toast.error('技能库未就绪，请刷新后重试');
			return;
		}
		if (!name || !uploadMarkdown.trim()) {
			toast.error('请填写技能名称与内容');
			return;
		}
		setUploading(true);
		try {
			await javaWorkspaceApi.putSkill(libraryId, name, { markdown: uploadMarkdown });
			toast.success(`已上传到我的技能：${name}`);
			setUploadOpen(false);
			setUploadName('');
			setUploadMarkdown('');
			setMode('mine');
			setMineOrigin('upload');
			await load();
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setUploading(false);
		}
	};

	const submitSource = async () => {
		const name = sourceName.trim() || 'Skill Marketplace';
		const url = sourceUrl.trim();
		if (!url) {
			toast.error('请填写 Git 仓库地址');
			return;
		}
		setSourceBusy(true);
		try {
			const created = await javaMarketplaceApi.create({
				name,
				type: 'git',
				config: { remoteUrl: url, branch: 'main' },
				visibility: 'public',
				scope: 'public',
			});
			setMarketplaces((prev) => [...prev, created]);
			setDiscoverScope('public');
			setMarketplaceId(created.id);
			setMode('discover');
			setSourceOpen(false);
			setSourceUrl('');
			toast.success(`已添加公共市场来源 ${created.name}（浏览≠拥有，安装后才会进入我的技能）`);
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setSourceBusy(false);
		}
	};

	const openUpload = () => setUploadOpen(true);
	const hasScopedMarkets = scopedMarkets.length > 0;
	const list = mode === 'discover' ? shownCatalog : shownLibrary;
	const pageTitle = mode === 'mine' ? '我的技能' : '发现';
	const pageKicker =
		mode === 'mine'
			? mineOrigin === 'upload'
				? '我上传的'
				: mineOrigin === 'marketplace_install'
					? '已安装'
					: '个人库'
			: marketplaceScopeLabel(discoverScope);

	return (
		<MarketplaceShell
			title={pageTitle}
			kicker={pageKicker}
			showDescription
			description="SkillHub = 个人库 + 组织/公共市场。浏览市场不会自动拥有技能；安装到「我的技能」后才能绑定专家。组织库安装与审核权限将随后端逐步开放。"
			query={query}
			onQueryChange={setQuery}
			searchPlaceholder={
				mode === 'discover' ? '搜索市场中的技能' : '搜索我的技能（已安装 / 上传）'
			}
			mode={mode}
			onModeChange={(value) => {
				setMode(value);
				setQuery('');
				setCategory('全部');
			}}
			mineLabel="我的技能"
			onRefresh={() => void load()}
			refreshing={loading}
			action={
				<div className="flex items-center gap-2">
					{mode === 'discover' ? (
						<Button
							size="sm"
							variant="outline"
							className="h-9 rounded-full px-3.5"
							onClick={() => setSourceOpen(true)}
						>
							添加市场来源
						</Button>
					) : null}
					<Button size="sm" className="h-9 rounded-full px-3.5" onClick={openUpload}>
						<Plus className="size-4" />
						上传到我的技能
					</Button>
				</div>
			}
			sorts={
				<>
					<SortChip active={sort === 'relevance'} onClick={() => setSort('relevance')}>
						综合
					</SortChip>
					{showPopular ? (
						<SortChip active={sort === 'popular'} onClick={() => setSort('popular')}>
							最热
						</SortChip>
					) : null}
					{showLatest ? (
						<SortChip active={sort === 'latest'} onClick={() => setSort('latest')}>
							最新
						</SortChip>
					) : null}
				</>
			}
			filters={
				<div className="flex min-w-max flex-col gap-2">
					<div className="flex min-w-max items-center gap-1.5">
						{mode === 'discover' ? (
							<>
								<FilterChip
									active={discoverScope === 'public'}
									onClick={() => setDiscoverScope('public')}
								>
									公共市场
								</FilterChip>
								<FilterChip
									active={discoverScope === 'organization'}
									onClick={() => setDiscoverScope('organization')}
								>
									组织市场
								</FilterChip>
								{scopedMarkets.map((hub) => (
									<FilterChip
										key={hub.id}
										active={marketplaceId === hub.id}
										onClick={() => setMarketplaceId(hub.id)}
									>
										{hub.name}
									</FilterChip>
								))}
							</>
						) : (
							<>
								<FilterChip
									active={mineOrigin === 'all'}
									onClick={() => setMineOrigin('all')}
								>
									全部
								</FilterChip>
								<FilterChip
									active={mineOrigin === 'marketplace_install'}
									onClick={() => setMineOrigin('marketplace_install')}
								>
									已安装
								</FilterChip>
								<FilterChip
									active={mineOrigin === 'upload'}
									onClick={() => setMineOrigin('upload')}
								>
									我上传的
								</FilterChip>
							</>
						)}
					</div>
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
				</div>
			}
		>
			{pendingPurge ? (
				<div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-sm">
					<div className="min-w-0">
						<p className="font-medium text-amber-900 dark:text-amber-100">
							「{pendingPurge.skillName}」部分专家未清理干净
						</p>
						<p className="mt-0.5 text-xs text-muted-foreground">
							未完成：
							{[
								...pendingPurge.result.failed.map((f) => f.agent.name),
								...pendingPurge.result.remaining.map((a) => a.name),
							]
								.filter((name, i, arr) => arr.indexOf(name) === i)
								.join('、') || '未知'}
							。请重试解除绑定并删除工作区物化副本。
						</p>
					</div>
					<div className="flex shrink-0 gap-2">
						<Button
							size="sm"
							variant="outline"
							disabled={purgeRetrying}
							onClick={() => setPendingPurge(null)}
						>
							忽略
						</Button>
						<Button size="sm" disabled={purgeRetrying} onClick={() => void retryPendingPurge()}>
							<RefreshCw className={purgeRetrying ? 'animate-spin' : undefined} />
							重试清理
						</Button>
					</div>
				</div>
			) : null}
			{loading && installed.length === 0 && catalog.length === 0 ? (
				<div className="flex justify-center py-20">
					<Spinner />
				</div>
			) : isUnreachableError(loadError) ? (
				<div className="flex flex-col items-center gap-3 py-20">
					<TriangleAlert className="size-8 text-destructive" />
					<p className="text-sm text-destructive">Skill 加载失败</p>
					<Button variant="outline" onClick={() => void load()}>
						<RefreshCw />
						重试
					</Button>
				</div>
			) : mode === 'discover' && !hasScopedMarkets ? (
				<div className="rounded-md border border-dashed py-20 text-center">
					<Sparkles className="mx-auto mb-3 size-8 text-muted-foreground" />
					<p className="font-medium">
						{discoverScope === 'organization'
							? '暂无组织市场'
							: '暂无公共市场来源'}
					</p>
					<p className="mt-1 text-sm text-muted-foreground">
						{discoverScope === 'organization'
							? '组织市场需后端提供 organization scope；当前可先使用公共市场浏览，再安装到我的技能。'
							: '添加 Marketplace 来源后即可浏览；浏览不等于拥有，安装后才会进入我的技能。'}
					</p>
					<div className="mt-5 flex flex-wrap items-center justify-center gap-2">
						{discoverScope === 'public' ? (
							<Button size="sm" className="h-9 rounded-full" onClick={() => setSourceOpen(true)}>
								添加市场来源
							</Button>
						) : (
							<Button
								size="sm"
								className="h-9 rounded-full"
								onClick={() => setDiscoverScope('public')}
							>
								查看公共市场
							</Button>
						)}
						<Button size="sm" variant="outline" className="h-9 rounded-full" onClick={openUpload}>
							<Upload />
							上传到我的技能
						</Button>
					</div>
				</div>
			) : list.length === 0 ? (
				<div className="rounded-md border border-dashed py-20 text-center">
					<Plug className="mx-auto mb-3 size-8 text-muted-foreground" />
					<p className="font-medium">
						{query || category !== '全部'
							? '没有匹配的 Skill'
							: mode === 'mine'
								? mineOrigin === 'upload'
									? '还没有上传技能'
									: mineOrigin === 'marketplace_install'
										? '还没有从市场安装技能'
										: '我的技能为空'
								: '此市场暂无 Skill'}
					</p>
					<p className="mt-1 text-sm text-muted-foreground">
						{query || category !== '全部'
							? '尝试调整搜索关键词。'
							: mode === 'mine'
								? '从发现页安装，或直接上传；绑定专家请在专家编辑器中完成。'
								: '选中条目后可「安装到我的技能」，不会自动发布或拥有市场条目。'}
					</p>
					{mode === 'mine' && !query ? (
						<div className="mt-5 flex flex-wrap items-center justify-center gap-2">
							<Button size="sm" className="h-9 rounded-full" onClick={openUpload}>
								<Plus />
								上传到我的技能
							</Button>
							<Button
								size="sm"
								variant="outline"
								className="h-9 rounded-full"
								onClick={() => setMode('discover')}
							>
								去发现
							</Button>
						</div>
					) : null}
				</div>
			) : (
				<MarketGrid>
					{mode === 'discover'
						? shownCatalog.map((item) => {
								const tags = item.tags.length
									? item.tags
									: [classifySkill(item.name, item.description, item.tags)];
								const badges = [
									marketplaceScopeLabel(item.marketplaceScope),
									item.installedInUserLibrary ? '已在我的技能' : null,
									item.updateAvailable ? '有更新' : null,
									item.version ? `v${item.version}` : null,
								].filter(Boolean) as string[];
								return (
									<SkillMarketCard
										key={`${item.marketplaceId}:${item.name}`}
										title={item.name}
										subtitle={`发布者 ${item.publisher ?? '未知'} · 安装目标：我的技能`}
										description={item.description || '暂无描述'}
										tags={tags}
										badges={badges}
										busy={busyName === item.name}
										actionDisabled={item.installedInUserLibrary && !item.updateAvailable}
										actionLabel={
											item.installedInUserLibrary
												? item.updateAvailable
													? `更新到我的技能 ${item.name}`
													: `${item.name} 已在我的技能`
												: installTargetLabel('user_library')
										}
										actionIcon={
											item.installedInUserLibrary && !item.updateAvailable
												? 'check'
												: 'download'
										}
										onOpen={() => openCatalogDetail(item)}
										onAction={() => void installToUserLibrary(item)}
									/>
								);
							})
						: shownLibrary.map((item) => {
								const badges = [
									libraryOriginLabel(item.origin),
									item.version ? `v${item.version}` : null,
									item.boundAgentNames.length > 0
										? `已绑定 ${item.boundAgentNames.length}`
										: '未绑定',
								].filter(Boolean) as string[];
								return (
									<SkillMarketCard
										key={item.dirName}
										title={item.name}
										subtitle={
											item.publisher
												? `来源 ${item.publisher}`
												: item.origin === 'upload'
													? '个人上传 · 可绑定专家'
													: '市场安装实例 · 可绑定专家'
										}
										description={item.description || '暂无描述'}
										tags={[classifySkill(item.name, item.description)]}
										badges={badges}
										busy={busyName === item.dirName}
										actionLabel={`从我的技能删除 ${item.name}`}
										actionIcon="trash"
										onOpen={() => void openLibraryDetail(item)}
										onAction={() => void removeLibrarySkill(item)}
									/>
								);
							})}
				</MarketGrid>
			)}

			<Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
				<DialogContent className="sm:max-w-lg">
					<DialogHeader>
						<DialogTitle>上传到我的技能</DialogTitle>
						<DialogDescription>
							写入个人技能库（不是发布到市场）。上传后可在专家编辑器中绑定。
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<div className="space-y-1.5">
							<Label htmlFor="skill-name">
								名称 <span className="text-destructive">*</span>
							</Label>
							<Input
								id="skill-name"
								value={uploadName}
								onChange={(event) => setUploadName(event.target.value)}
								placeholder="例如：contract-review"
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="skill-markdown">
								内容 <span className="text-destructive">*</span>
							</Label>
							<Textarea
								id="skill-markdown"
								value={uploadMarkdown}
								onChange={(event) => setUploadMarkdown(event.target.value)}
								placeholder={'# 技能名称\n\n简要描述这个技能做什么，以及何时使用。'}
								className="min-h-48 font-mono text-xs"
							/>
						</div>
					</div>
					<DialogFooter>
						<Button variant="outline" onClick={() => setUploadOpen(false)}>
							取消
						</Button>
						<Button disabled={uploading || !libraryId} onClick={() => void submitUpload()}>
							上传
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<Dialog open={sourceOpen} onOpenChange={setSourceOpen}>
				<DialogContent className="sm:max-w-lg">
					<DialogHeader>
						<DialogTitle>添加市场来源</DialogTitle>
						<DialogDescription>
							添加可浏览的 Marketplace（默认公共可见）。添加后仅用于发现；安装到「我的技能」后才会拥有实例。
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<div className="space-y-1.5">
							<Label htmlFor="source-name">显示名称</Label>
							<Input
								id="source-name"
								value={sourceName}
								onChange={(event) => setSourceName(event.target.value)}
								placeholder="ClawHub"
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="source-url">
								Git 地址 <span className="text-destructive">*</span>
							</Label>
							<Input
								id="source-url"
								value={sourceUrl}
								onChange={(event) => setSourceUrl(event.target.value)}
								placeholder="https://github.com/org/skills.git"
							/>
						</div>
					</div>
					<DialogFooter>
						<Button variant="outline" onClick={() => setSourceOpen(false)}>
							取消
						</Button>
						<Button disabled={sourceBusy} onClick={() => void submitSource()}>
							添加
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<Sheet open={detail !== null} onOpenChange={(open) => !open && setDetail(null)}>
				<SheetContent className="sm:max-w-lg">
					<SheetHeader>
						<SheetTitle>{detail?.name}</SheetTitle>
						<SheetDescription>
							来源：{detail?.origin}
							{detail?.version ? ` · 版本 ${detail.version}` : ''}
							{detail?.author ? ` · @${detail.author}` : ''}
						</SheetDescription>
					</SheetHeader>
					<div className="space-y-4 overflow-auto px-4 pb-4">
						{detail?.tags?.length ? (
							<div className="flex flex-wrap gap-1.5">
								{detail.tags.map((tag) => (
									<MarketTag key={tag}>{tag}</MarketTag>
								))}
							</div>
						) : null}
						{detail?.boundAgents && detail.boundAgents.length > 0 ? (
							<p className="text-xs text-muted-foreground">
								已绑定专家：{detail.boundAgents.join('、')}
							</p>
						) : detail?.kind === 'installed' ? (
							<p className="text-xs text-muted-foreground">尚未绑定到任何专家</p>
						) : null}
						{detail?.kind === 'installed' ? (
							<div className="flex flex-wrap gap-1.5">
								{typeof detail.resourceCount === 'number' ? (
									<Badge variant="secondary">资源 {detail.resourceCount}</Badge>
								) : null}
								{detail.hasScripts ? <Badge variant="secondary">含脚本</Badge> : null}
								{detail.hasReferences ? <Badge variant="secondary">含引用</Badge> : null}
							</div>
						) : null}
						{detail?.detailLoading ? (
							<div className="flex justify-center py-10">
								<Spinner />
							</div>
						) : detail?.detailError ? (
							<div className="space-y-2 rounded-lg border border-destructive/40 p-3 text-sm">
								<p className="text-destructive">{detail.detailError}</p>
								<Button
									size="sm"
									variant="outline"
									onClick={() => {
										const item = libraryItems.find(
											(s) => s.dirName === detail.dirName || s.name === detail.name,
										);
										if (item) void openLibraryDetail(item);
									}}
								>
									<RefreshCw />
									重试
								</Button>
							</div>
						) : detail?.markdown ? (
							<div className="space-y-3">
								<div>
									<p className="mb-1.5 text-sm font-medium">SKILL.md</p>
									<div className="rounded-md border bg-muted/30 p-3">
										<Markdown>{detail.markdown}</Markdown>
									</div>
								</div>
								{detail.resources && Object.keys(detail.resources).length > 0 ? (
									<div>
										<p className="mb-1.5 text-sm font-medium">
											资源文件（{Object.keys(detail.resources).length}）
										</p>
										<ul className="space-y-1.5 text-xs text-muted-foreground">
											{Object.entries(detail.resources).map(([path, content]) => (
												<li
													key={path}
													className="flex items-center justify-between gap-2 rounded border px-2 py-1.5 font-mono"
												>
													<span className="min-w-0 truncate">{path}</span>
													<span className="shrink-0 text-[10px] text-muted-foreground/80">
														{content.length} B
													</span>
												</li>
											))}
										</ul>
									</div>
								) : (
									<p className="text-xs text-muted-foreground">无附加资源文件</p>
								)}
							</div>
						) : (
							<div className="text-sm leading-6 whitespace-pre-wrap">
								{detail?.description}
							</div>
						)}
						{detail?.kind === 'catalog' && detail.catalogItem ? (
							<div className="space-y-2">
								<p className="text-xs text-muted-foreground">
									市场目录项不可直接绑定专家。安装会在「我的技能」创建实例（锁定当前版本
									{detail.catalogItem.version ? ` ${detail.catalogItem.version}` : ''}
									）。
								</p>
								<Button
									disabled={
										busyName === detail.catalogItem.name ||
										(detail.catalogItem.installedInUserLibrary &&
											!detail.catalogItem.updateAvailable)
									}
									onClick={() => void installToUserLibrary(detail.catalogItem!)}
								>
									<Download />
									{detail.catalogItem.installedInUserLibrary
										? detail.catalogItem.updateAvailable
											? '更新到我的技能'
											: '已在我的技能'
										: installTargetLabel('user_library')}
								</Button>
								<Button
									variant="outline"
									disabled
									title="组织技能库 API 尚未开放"
								>
									{installTargetLabel('organization_library')}（即将支持）
								</Button>
								{detail.catalogItem.canRequestOrganization ? (
									<Button
										variant="outline"
										disabled
										title="组织审批流尚未开放"
									>
										{installTargetLabel('request_org')}（即将支持）
									</Button>
								) : null}
							</div>
						) : null}
						{detail?.kind === 'installed' ? (
							<p className="text-xs text-muted-foreground">
								这是个人库实例，可在专家编辑器中绑定。删除市场来源或市场条目不会自动删除此实例。
							</p>
						) : null}
					</div>
				</SheetContent>
			</Sheet>
		</MarketplaceShell>
	);
}
