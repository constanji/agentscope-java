import {
	Check,
	Download,
	ExternalLink,
	Pencil,
	Plug,
	Plus,
	RefreshCw,
	Trash2,
	TriangleAlert,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
	javaAgentMcpApi,
	type McpCatalogEntry,
	type McpServerSpec,
} from '@web/api';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select';
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useMarketplaceMode } from '@/hooks/useMarketplaceMode';
import { formatApiErrorForAlert } from '@/lib/api-error';
import {
	catalogEntryToLibrarySpec,
	listLibraryMcps,
	removeLibraryMcp,
	upsertLibraryMcp,
} from '@/lib/mcpLibrary';
import { avatarTint, isUnreachableError } from '@/utils/common';

type DetailState = {
	kind: 'catalog' | 'library';
	title: string;
	description: string;
	author?: string;
	tags: string[];
	entry?: McpCatalogEntry;
	server?: McpServerSpec;
};

function MCPMarketCard({
	title,
	author,
	description,
	tags,
	installed,
	library,
	busy,
	onOpen,
	onPrimary,
	onDelete,
}: {
	title: string;
	author?: string | null;
	description: string;
	tags: string[];
	installed: boolean;
	library: boolean;
	busy?: boolean;
	onOpen: () => void;
	onPrimary: () => void;
	onDelete?: () => void;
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
				disabled={busy || (!library && installed)}
				onClick={(event) => {
					event.stopPropagation();
					onPrimary();
				}}
				aria-label={
					library ? `配置 ${title}` : installed ? `${title} 已安装` : `安装 ${title}`
				}
			>
				{library ? (
					<Pencil className="size-4" />
				) : installed ? (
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
					<div className="flex items-center gap-2">
						<h2 className="truncate text-[15px] font-semibold">{title}</h2>
						{installed && !library ? <Badge variant="secondary">已安装</Badge> : null}
					</div>
					<p className="mt-0.5 truncate text-xs text-muted-foreground">
						{author ? `@${author}` : 'MCP'}
					</p>
				</div>
			</div>
			<p className="mt-3 line-clamp-3 text-sm leading-6 text-muted-foreground">
				{description || '暂无描述'}
			</p>
			<div className="mt-3 flex min-w-0 flex-wrap items-center gap-1.5">
				{tags.slice(0, 3).map((tag) => (
					<MarketTag key={tag}>{tag}</MarketTag>
				))}
				{library && onDelete ? (
					<button
						type="button"
						className="ml-auto text-muted-foreground hover:text-destructive"
						aria-label={`删除 ${title}`}
						onClick={(event) => {
							event.stopPropagation();
							onDelete();
						}}
					>
						<Trash2 className="size-3.5" />
					</button>
				) : null}
			</div>
		</MarketCard>
	);
}

/**
 * MCP Hub — user-level library + platform catalog, aligned with Python MCPHubPage.
 * Install lands in `__mcp_library__`; binding to an Agent happens in the expert editor.
 */
export function McpPage() {
	const { mode, setMode } = useMarketplaceMode('discover');
	const [query, setQuery] = useState('');
	const [category, setCategory] = useState('全部');
	const [sort, setSort] = useState<'relevance' | 'latest'>('relevance');
	const [catalog, setCatalog] = useState<McpCatalogEntry[]>([]);
	const [library, setLibrary] = useState<McpServerSpec[]>([]);
	const [libraryId, setLibraryId] = useState('');
	const [loading, setLoading] = useState(false);
	const [busyName, setBusyName] = useState('');
	const [loadError, setLoadError] = useState<unknown>(null);
	const [detail, setDetail] = useState<DetailState | null>(null);

	const [installEntry, setInstallEntry] = useState<McpCatalogEntry | null>(null);
	const [installEnv, setInstallEnv] = useState<Record<string, string>>({});
	const [installing, setInstalling] = useState(false);

	const [addOpen, setAddOpen] = useState(false);
	const [addName, setAddName] = useState('');
	const [addTransport, setAddTransport] = useState('stdio');
	const [addCommand, setAddCommand] = useState('');
	const [addUrl, setAddUrl] = useState('');
	const [addArgs, setAddArgs] = useState('');
	const [adding, setAdding] = useState(false);

	const load = useCallback(async () => {
		setLoading(true);
		setLoadError(null);
		try {
			const [platform, mine] = await Promise.all([
				javaAgentMcpApi.listPlatformCatalog().catch(() => [] as McpCatalogEntry[]),
				listLibraryMcps(),
			]);
			setCatalog(platform);
			setLibrary(mine.servers);
			setLibraryId(mine.libraryId);
		} catch (e) {
			setLoadError(e);
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void load();
	}, [load]);

	const installedNames = useMemo(
		() => new Set(library.map((s) => s.name)),
		[library],
	);

	const categories = useMemo(() => {
		const tags = new Set<string>(['全部']);
		for (const entry of catalog) {
			if (entry.transport) tags.add(entry.transport);
		}
		for (const server of library) {
			if (server.transport) tags.add(server.transport);
			if (server.type) tags.add(server.type);
		}
		return [...tags];
	}, [catalog, library]);

	const needle = query.trim().toLowerCase();
	const shownCatalog = useMemo(() => {
		let list = catalog.filter((entry) => {
			if (category !== '全部' && entry.transport !== category) return false;
			if (!needle) return true;
			return [entry.name, entry.description ?? '', entry.id]
				.join(' ')
				.toLowerCase()
				.includes(needle);
		});
		if (sort === 'latest') list = [...list].sort((a, b) => a.name.localeCompare(b.name));
		return list;
	}, [catalog, category, needle, sort]);

	const shownLibrary = useMemo(() => {
		let list = library.filter((server) => {
			if (
				category !== '全部' &&
				server.transport !== category &&
				server.type !== category
			) {
				return false;
			}
			if (!needle) return true;
			return [server.name, server.url ?? '', server.command ?? '']
				.join(' ')
				.toLowerCase()
				.includes(needle);
		});
		if (sort === 'latest') list = [...list].sort((a, b) => a.name.localeCompare(b.name));
		return list;
	}, [category, library, needle, sort]);

	const list = mode === 'discover' ? shownCatalog : shownLibrary;

	const openInstall = (entry: McpCatalogEntry) => {
		const env: Record<string, string> = {};
		for (const key of entry.requiredEnv ?? []) env[key] = '';
		setInstallEnv(env);
		setInstallEntry(entry);
	};

	const submitInstall = async () => {
		if (!installEntry) return;
		const missing = (installEntry.requiredEnv ?? []).filter((key) => !installEnv[key]?.trim());
		if (missing.length > 0) {
			toast.error(`请填写：${missing.join(', ')}`);
			return;
		}
		setInstalling(true);
		try {
			const filled = Object.fromEntries(
				Object.entries(installEnv).filter(([, v]) => v.trim()),
			);
			const next = await upsertLibraryMcp(
				catalogEntryToLibrarySpec(installEntry, filled),
			);
			setLibrary(next);
			toast.success(`已安装 ${installEntry.name}`);
			setInstallEntry(null);
			setMode('mine');
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setInstalling(false);
		}
	};

	const submitAdd = async () => {
		const name = addName.trim();
		if (!name) {
			toast.error('请填写名称');
			return;
		}
		if (addTransport === 'stdio' && !addCommand.trim()) {
			toast.error('stdio 传输需要填写 command');
			return;
		}
		if (addTransport !== 'stdio' && !addUrl.trim()) {
			toast.error('请填写 URL');
			return;
		}
		setAdding(true);
		try {
			const args = addArgs
				.trim()
				.split(/\s+/)
				.filter(Boolean);
			const next = await upsertLibraryMcp({
				name,
				type: addTransport === 'stdio' ? 'stdio' : 'url',
				transport: addTransport,
				command: addTransport === 'stdio' ? addCommand.trim() : undefined,
				args: addTransport === 'stdio' && args.length ? args : undefined,
				url: addTransport !== 'stdio' ? addUrl.trim() : undefined,
			});
			setLibrary(next);
			toast.success(`已添加 ${name}`);
			setAddOpen(false);
			setAddName('');
			setAddCommand('');
			setAddUrl('');
			setAddArgs('');
			setMode('mine');
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setAdding(false);
		}
	};

	const remove = async (name: string) => {
		if (!window.confirm(`确定从个人库删除「${name}」？已绑定到专家的实例需在专家编辑器中另行解绑。`)) {
			return;
		}
		setBusyName(name);
		try {
			const next = await removeLibraryMcp(name);
			setLibrary(next);
			toast.success(`已删除 ${name}`);
			if (detail?.server?.name === name) setDetail(null);
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setBusyName('');
		}
	};

	return (
		<MarketplaceShell
			title={mode === 'mine' ? '我的 MCP' : 'MCP'}
			kicker="个人库"
			description="发现并配置 MCP，安装后进入个人库；在专家编辑器中绑定后才会注入运行时。"
			query={query}
			onQueryChange={setQuery}
			searchPlaceholder={mode === 'discover' ? '搜索 MCP 名称或描述' : '搜索已安装 MCP'}
			mode={mode}
			onModeChange={(value) => {
				setMode(value);
				setQuery('');
				setCategory('全部');
			}}
			mineLabel="我的 MCP"
			onRefresh={() => void load()}
			refreshing={loading}
			action={
				<Button size="sm" className="h-9 rounded-full px-3.5" onClick={() => setAddOpen(true)}>
					<Plus className="size-4" />
					添加 MCP
				</Button>
			}
			sorts={
				<>
					<SortChip active={sort === 'relevance'} onClick={() => setSort('relevance')}>
						综合
					</SortChip>
					<SortChip active={sort === 'latest'} onClick={() => setSort('latest')}>
						最新
					</SortChip>
				</>
			}
			filters={
				<div className="flex min-w-max items-center gap-1.5">
					{mode === 'discover' ? (
						<FilterChip active onClick={() => undefined}>
							平台目录
						</FilterChip>
					) : null}
					{categories.map((tag) => (
						<FilterChip
							key={tag}
							active={category === tag}
							onClick={() => setCategory(tag)}
						>
							{tag}
						</FilterChip>
					))}
				</div>
			}
		>
			{loading && catalog.length === 0 && library.length === 0 ? (
				<div className="flex justify-center py-20">
					<Spinner />
				</div>
			) : isUnreachableError(loadError) ? (
				<div className="flex flex-col items-center gap-3 py-20">
					<TriangleAlert className="size-8 text-destructive" />
					<p className="text-sm text-destructive">MCP 加载失败</p>
					<Button variant="outline" onClick={() => void load()}>
						<RefreshCw />
						重试
					</Button>
				</div>
			) : mode === 'discover' && catalog.length === 0 ? (
				<div className="rounded-md border border-dashed py-20 text-center">
					<Plug className="mx-auto mb-3 size-8 text-muted-foreground" />
					<p className="font-medium">暂无可用 MCP 来源</p>
					<p className="mt-1 text-sm text-muted-foreground">
						平台未返回 MCP 目录。你也可以手动添加 MCP 到个人库。
					</p>
					<div className="mt-5">
						<Button size="sm" className="h-9 rounded-full" onClick={() => setAddOpen(true)}>
							<Plus />
							添加 MCP
						</Button>
					</div>
				</div>
			) : list.length === 0 ? (
				<div className="rounded-md border border-dashed py-20 text-center">
					<Plug className="mx-auto mb-3 size-8 text-muted-foreground" />
					<p className="font-medium">
						{query || category !== '全部'
							? '没有匹配的 MCP'
							: mode === 'mine'
								? '尚未安装 MCP'
								: '此来源暂无 MCP'}
					</p>
					<p className="mt-1 text-sm text-muted-foreground">
						{query
							? '尝试调整搜索关键词。'
							: '安装后可在专家编辑器中绑定到具体专家。'}
					</p>
					{mode === 'mine' && !query ? (
						<div className="mt-5">
							<Button size="sm" className="h-9 rounded-full" onClick={() => setAddOpen(true)}>
								<Plus />
								添加 MCP
							</Button>
						</div>
					) : null}
				</div>
			) : (
				<MarketGrid>
					{mode === 'discover'
						? shownCatalog.map((entry) => {
								const installed = installedNames.has(entry.id) || installedNames.has(entry.name);
								return (
									<MCPMarketCard
										key={entry.id}
										title={entry.name}
										author="platform"
										description={entry.description || entry.url || entry.command || '暂无描述'}
										tags={[entry.transport, ...(entry.requiredEnv?.length ? ['需密钥'] : [])]}
										installed={installed}
										library={false}
										busy={busyName === entry.id}
										onOpen={() =>
											setDetail({
												kind: 'catalog',
												title: entry.name,
												description: entry.description || '无描述',
												author: 'platform',
												tags: [entry.transport],
												entry,
											})
										}
										onPrimary={() => openInstall(entry)}
									/>
								);
							})
						: shownLibrary.map((server) => (
								<MCPMarketCard
									key={server.name}
									title={server.name}
									author="我"
									description={server.url || server.command || '已保存到个人库'}
									tags={[server.transport || server.type || 'mcp'].filter(Boolean)}
									installed
									library
									busy={busyName === server.name}
									onOpen={() =>
										setDetail({
											kind: 'library',
											title: server.name,
											description: server.url || server.command || '个人库配置',
											author: '我',
											tags: [server.transport || server.type || 'mcp'],
											server,
										})
									}
									onPrimary={() =>
										setDetail({
											kind: 'library',
											title: server.name,
											description: server.url || server.command || '个人库配置',
											author: '我',
											tags: [server.transport || server.type || 'mcp'],
											server,
										})
									}
									onDelete={() => void remove(server.name)}
								/>
							))}
				</MarketGrid>
			)}

			{/* Install from catalog (env secrets) */}
			<Dialog open={installEntry !== null} onOpenChange={(open) => !open && setInstallEntry(null)}>
				<DialogContent className="sm:max-w-lg">
					<DialogHeader>
						<DialogTitle>安装 {installEntry?.name}</DialogTitle>
						<DialogDescription>
							安装到个人 MCP 库（{libraryId ? `库 ${libraryId.slice(0, 8)}…` : '自动创建'}
							）。之后在专家编辑器中绑定。
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						{(installEntry?.requiredEnv ?? []).length === 0 ? (
							<p className="text-sm text-muted-foreground">无需额外密钥，确认即可安装。</p>
						) : (
							(installEntry?.requiredEnv ?? []).map((key) => (
								<div key={key} className="space-y-1.5">
									<Label htmlFor={`env-${key}`}>
										{key} <span className="text-destructive">*</span>
									</Label>
									<Input
										id={`env-${key}`}
										type="password"
										value={installEnv[key] ?? ''}
										onChange={(event) =>
											setInstallEnv((prev) => ({ ...prev, [key]: event.target.value }))
										}
										placeholder={key}
									/>
								</div>
							))
						)}
					</div>
					<DialogFooter>
						<Button variant="outline" onClick={() => setInstallEntry(null)}>
							取消
						</Button>
						<Button disabled={installing} onClick={() => void submitInstall()}>
							安装到个人库
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Manual add */}
			<Dialog open={addOpen} onOpenChange={setAddOpen}>
				<DialogContent className="sm:max-w-lg">
					<DialogHeader>
						<DialogTitle>添加 MCP</DialogTitle>
						<DialogDescription>手动配置并写入个人 MCP 库。</DialogDescription>
					</DialogHeader>
					<div className="space-y-3">
						<div className="space-y-1.5">
							<Label>
								名称 <span className="text-destructive">*</span>
							</Label>
							<Input value={addName} onChange={(e) => setAddName(e.target.value)} placeholder="my-mcp" />
						</div>
						<div className="space-y-1.5">
							<Label>传输</Label>
							<Select value={addTransport} onValueChange={setAddTransport}>
								<SelectTrigger>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="stdio">stdio</SelectItem>
									<SelectItem value="sse">sse</SelectItem>
									<SelectItem value="streamable-http">streamable-http</SelectItem>
								</SelectContent>
							</Select>
						</div>
						{addTransport === 'stdio' ? (
							<>
								<div className="space-y-1.5">
									<Label>
										Command <span className="text-destructive">*</span>
									</Label>
									<Input
										value={addCommand}
										onChange={(e) => setAddCommand(e.target.value)}
										placeholder="npx"
									/>
								</div>
								<div className="space-y-1.5">
									<Label>Args（空格分隔）</Label>
									<Textarea
										value={addArgs}
										onChange={(e) => setAddArgs(e.target.value)}
										placeholder="-y @modelcontextprotocol/server-filesystem /tmp"
										className="min-h-20 font-mono text-xs"
									/>
								</div>
							</>
						) : (
							<div className="space-y-1.5">
								<Label>
									URL <span className="text-destructive">*</span>
								</Label>
								<Input
									value={addUrl}
									onChange={(e) => setAddUrl(e.target.value)}
									placeholder="https://example.com/mcp"
								/>
							</div>
						)}
					</div>
					<DialogFooter>
						<Button variant="outline" onClick={() => setAddOpen(false)}>
							取消
						</Button>
						<Button disabled={adding} onClick={() => void submitAdd()}>
							添加
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<Sheet open={detail !== null} onOpenChange={(open) => !open && setDetail(null)}>
				<SheetContent className="sm:max-w-lg">
					<SheetHeader>
						<SheetTitle>{detail?.title}</SheetTitle>
						<SheetDescription>
							{detail?.author ? `@${detail.author}` : 'MCP'}
							{detail?.kind === 'library' ? ' · 个人库' : ' · 平台目录'}
						</SheetDescription>
					</SheetHeader>
					<div className="space-y-4 overflow-auto px-4 pb-4">
						{detail?.tags.length ? (
							<div className="flex flex-wrap gap-1.5">
								{detail.tags.map((tag) => (
									<MarketTag key={tag}>{tag}</MarketTag>
								))}
							</div>
						) : null}
						<p className="text-sm leading-6 text-muted-foreground">{detail?.description}</p>
						{detail?.entry?.docsUrl ? (
							<Button size="sm" variant="outline" asChild>
								<a href={detail.entry.docsUrl} target="_blank" rel="noreferrer">
									<ExternalLink />
									文档
								</a>
							</Button>
						) : null}
						{detail?.server ? (
							<pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">
								{JSON.stringify(
									{
										name: detail.server.name,
										type: detail.server.type,
										transport: detail.server.transport,
										url: detail.server.url,
										command: detail.server.command,
										args: detail.server.args,
										env: detail.server.env
											? Object.fromEntries(
													Object.keys(detail.server.env).map((k) => [k, '***']),
												)
											: undefined,
									},
									null,
									2,
								)}
							</pre>
						) : null}
						{detail?.kind === 'catalog' && detail.entry ? (
							<Button
								disabled={
									installedNames.has(detail.entry.id) ||
									installedNames.has(detail.entry.name)
								}
								onClick={() => {
									openInstall(detail.entry!);
									setDetail(null);
								}}
							>
								{installedNames.has(detail.entry.id) ||
								installedNames.has(detail.entry.name) ? (
									<>
										<Check />
										已安装
									</>
								) : (
									<>
										<Download />
										安装到个人库
									</>
								)}
							</Button>
						) : null}
					</div>
				</SheetContent>
			</Sheet>
		</MarketplaceShell>
	);
}
