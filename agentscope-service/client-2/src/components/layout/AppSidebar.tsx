import { Conversations } from '@ant-design/x';
import { Tooltip } from 'antd';
import { formatDistanceToNow } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import {
	Blocks,
	BookOpen,
	Box,
	Calendar,
	ChevronRight,
	History,
	KeyRound,
	MessageSquarePlus,
	Palette,
	PanelLeftClose,
	Search,
	Settings,
	Trash2,
	UsersRound,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { getUsername } from '@web/api';
import type { JavaSessionItem } from '@/domain/java';
import { DeleteDialog } from '@/components/dialog/DeleteDialog';
import { TaskSearchModal } from '@/components/layout/TaskSearchModal';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupContent,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	useSidebar,
} from '@/components/ui/sidebar';
import {
	applyTheme,
	isMockMode,
	loadSettings,
	resetMockData,
	saveSettings,
	type ThemeMode,
} from '@/config/client';
import { useAgents } from '@/hooks/useAgents';
import { useSessions } from '@/hooks/useSessions';
import { useTranslation } from '@/i18n/useI18n';
import { cn } from '@/lib/utils';
import { DRAFT_SESSION_SEGMENT } from '@/pages/chat/draft';
import { avatarTint } from '@/utils/common';

const mainItems = [
	{
		label: '专家',
		path: '/agents',
		icon: UsersRound,
		prefixes: ['/agents', '/skill', '/mcp', '/channel'],
	},
	{ label: '资料库', path: '/knowledge', icon: BookOpen, prefixes: ['/knowledge'] },
	{
		label: '历史',
		path: '/history',
		icon: History,
		prefixes: ['/history'],
		mockOnly: true,
	},
	{
		label: 'Environment',
		path: '/environment',
		icon: Box,
		prefixes: ['/environment'],
		mockOnly: true,
	},
	{
		label: '定时计划',
		path: '/schedule',
		icon: Calendar,
		prefixes: ['/schedule'],
		mockOnly: true,
	},
	{
		label: '对话样式',
		path: '/history/components',
		icon: Blocks,
		prefixes: ['/history/components', '/history/mock'],
		mockOnly: true,
	},
] as const;

const themes: Array<{ value: ThemeMode; label: string }> = [
	{ value: 'light', label: '浅色' },
	{ value: 'dark', label: '深色' },
	{ value: 'system', label: '系统' },
];

function parseChatPath(pathname: string) {
	const match = pathname.match(/^\/chat\/([^/]+)(?:\/([^/]+))?/);
	const rawSession = match?.[2];
	const isDraft = rawSession === DRAFT_SESSION_SEGMENT;
	return { agentId: match?.[1], sessionId: isDraft ? undefined : rawSession, isDraft };
}

function BrandMark() {
	return (
		<span className="relative flex h-11 w-full max-w-[248px] items-center overflow-hidden group-data-[collapsible=icon]:size-10 group-data-[collapsible=icon]:max-w-none">
			<img
				src="/brand/brand-lockup.png"
				alt="领元 GoodeepAgent"
				className="h-11 w-auto max-w-[248px] shrink-0 object-contain object-left transition-opacity duration-200 group-data-[collapsible=icon]:opacity-0 dark:brightness-[1.35]"
			/>
			<img
				src="/brand/brand-symbol.png"
				alt=""
				aria-hidden
				className="pointer-events-none absolute left-0 top-1/2 size-10 -translate-y-1/2 object-contain opacity-0 transition-opacity duration-200 group-data-[collapsible=icon]:opacity-100 dark:brightness-110"
			/>
		</span>
	);
}

function SettingsPopover() {
	const navigate = useNavigate();
	const [settings, setSettings] = useState(loadSettings);
	const mock = isMockMode();
	const userName = mock ? 'mock-user' : getUsername() || '未登录';
	const selectTheme = (theme: ThemeMode) => {
		const next = { ...settings, theme };
		setSettings(next);
		saveSettings(next);
		applyTheme(theme);
	};
	return (
		<Popover>
			<PopoverTrigger asChild>
				<button
					className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left transition-colors hover:bg-sidebar-accent group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-2"
					aria-label="用户与设置"
				>
					<Avatar className="size-8 shrink-0">
						<AvatarFallback className="text-xs font-semibold" style={avatarTint(userName)}>
							{userName.slice(0, 1).toUpperCase()}
						</AvatarFallback>
					</Avatar>
					<span className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
						<span className="block truncate text-[15px] font-medium">{userName}</span>
					</span>
					<ChevronRight className="size-3 text-muted-foreground group-data-[collapsible=icon]:hidden" />
				</button>
			</PopoverTrigger>
			<PopoverContent side="top" align="start" sideOffset={10} className="w-80 p-2">
				<div className="px-2 pb-2 pt-1">
					<div className="flex items-center gap-2 text-sm font-medium">
						<span
							className={cn(
								'size-2 shrink-0 rounded-full',
								mock ? 'bg-amber-500' : 'bg-emerald-500',
							)}
						/>
						{mock ? 'Mock 演示' : 'API 已连接'}
					</div>
					<p className="mt-1 truncate text-xs text-muted-foreground">
						{mock ? userName : settings.serverUrl}
					</p>
				</div>
				<div className="border-y py-1">
					<Button
						variant="ghost"
						className="w-full justify-start"
						onClick={() => navigate('/settings')}
					>
						<Settings />
						设置
					</Button>
					<Button
						variant="ghost"
						className="w-full justify-start"
						onClick={() => navigate('/credential')}
					>
						<KeyRound />
						端点
					</Button>
					<div className="flex h-9 items-center justify-between gap-2 rounded-md px-3 text-sm">
						<span className="flex shrink-0 items-center gap-2">
							<Palette className="size-4" />
							外观
						</span>
						<div className="grid grid-cols-3 rounded-md bg-muted p-0.5">
							{themes.map(({ value, label }) => (
								<button
									key={value}
									type="button"
									onClick={() => selectTheme(value)}
									className={cn(
										'h-6 rounded-sm px-2 text-xs transition-colors',
										settings.theme === value
											? 'bg-background font-medium text-foreground shadow-sm'
											: 'text-muted-foreground hover:text-foreground',
									)}
								>
									{label}
								</button>
							))}
						</div>
					</div>
				</div>
				{mock && (
					<Button
						variant="ghost"
						className="w-full justify-start text-destructive hover:text-destructive"
						onClick={() => {
							resetMockData();
							window.location.reload();
						}}
					>
						<Trash2 />
						重置演示数据
					</Button>
				)}
			</PopoverContent>
		</Popover>
	);
}

export function AppSidebar() {
	const { t } = useTranslation();
	const navigate = useNavigate();
	const location = useLocation();
	const { isMobile, setOpenMobile, state, toggleSidebar } = useSidebar();
	const { agentId: routeAgentId, sessionId, isDraft } = parseChatPath(location.pathname);
	const { agents } = useAgents();
	useEffect(() => {
		if (routeAgentId) sessionStorage.setItem('web.client-2.last_agent', routeAgentId);
	}, [routeAgentId]);
	const activeAgentId =
		routeAgentId ??
		sessionStorage.getItem('web.client-2.last_agent') ??
		agents.find((item) => item.editable)?.agent.id ??
		agents[0]?.agent.id ??
		null;
	const { sessions, remove, refetch } = useSessions(activeAgentId);
	const [deleteTarget, setDeleteTarget] = useState<JavaSessionItem | null>(null);
	const [tasksOpen, setTasksOpen] = useState(true);
	const [searchOpen, setSearchOpen] = useState(false);
	const collapsed = state === 'collapsed';
	const recent = useMemo(() => sessions.slice(0, 12), [sessions]);

	useEffect(() => {
		if (!sessionId) return;
		if (sessions.some((item) => item.session.id === sessionId)) return;
		void refetch();
	}, [refetch, sessionId, sessions]);

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
				event.preventDefault();
				setSearchOpen(true);
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, []);

	const go = (path: string) => {
		navigate(path);
		if (isMobile) setOpenMobile(false);
	};

	const openDraft = () => {
		if (!activeAgentId) {
			go('/agents');
			return;
		}
		go(`/chat/${activeAgentId}/${DRAFT_SESSION_SEGMENT}`);
	};

	return (
		<Sidebar collapsible="icon" className="border-r border-sidebar-border">
			<SidebarHeader className="gap-1 border-b border-sidebar-border p-2.5 group-data-[collapsible=icon]:p-2">
				<div className="flex h-14 items-center gap-1 overflow-hidden px-1 group-data-[collapsible=icon]:h-10 group-data-[collapsible=icon]:px-0">
					<button
						onClick={() => {
							if (collapsed && !isMobile) {
								toggleSidebar();
								return;
							}
							go('/agents');
						}}
						className="flex min-w-0 flex-1 items-center overflow-hidden rounded-md px-1 py-1 text-left hover:bg-sidebar-accent group-data-[collapsible=icon]:size-10 group-data-[collapsible=icon]:flex-none group-data-[collapsible=icon]:p-0"
						aria-label={collapsed && !isMobile ? '展开导航' : '领元 GoodeepAgent 首页'}
						title={collapsed && !isMobile ? '展开导航' : undefined}
					>
						<BrandMark />
					</button>
					<Button
						variant="ghost"
						size="icon"
						onClick={toggleSidebar}
						className="size-9 shrink-0 rounded-lg group-data-[collapsible=icon]:hidden"
						title="收起导航"
					>
						<PanelLeftClose />
					</Button>
					<Tooltip title={t('chat.session.search')}>
						<span className="inline-flex">
							<Button
								variant="ghost"
								size="icon"
								className="size-9 shrink-0 rounded-lg"
								aria-label={t('chat.session.search')}
								onClick={() => setSearchOpen(true)}
							>
								<Search className="size-4" />
							</Button>
						</span>
					</Tooltip>
				</div>
			</SidebarHeader>
			<SidebarContent className="overflow-hidden px-1 py-2">
				<SidebarGroup className="shrink-0 px-1 py-0">
					<SidebarGroupContent>
						<SidebarMenu>
							<SidebarMenuItem>
								<SidebarMenuButton isActive={isDraft} onClick={openDraft} tooltip="新建任务">
									<MessageSquarePlus />
									<span>新建任务</span>
								</SidebarMenuButton>
							</SidebarMenuItem>
							{mainItems
								.filter(
									(item) =>
										!('mockOnly' in item) || !item.mockOnly || isMockMode(),
								)
								.map(({ label, path, icon: Icon, prefixes }) => {
									const active =
										path === '/history'
											? location.pathname === '/history'
											: prefixes.some((prefix) =>
													location.pathname.startsWith(prefix),
												);
									return (
										<SidebarMenuItem key={path}>
											<SidebarMenuButton
												isActive={active}
												onClick={() => go(path)}
												tooltip={label}
											>
												<Icon />
												<span>{label}</span>
											</SidebarMenuButton>
										</SidebarMenuItem>
									);
								})}
						</SidebarMenu>
					</SidebarGroupContent>
				</SidebarGroup>

				<SidebarGroup className="mt-3 min-h-0 flex-1 border-t border-sidebar-border px-1 pt-3 group-data-[collapsible=icon]:hidden">
					<button
						type="button"
						onClick={() => setTasksOpen((open) => !open)}
						aria-expanded={tasksOpen}
						className="flex h-11 w-full shrink-0 items-center justify-between rounded-md px-2.5 text-left text-base font-medium text-sidebar-foreground hover:bg-sidebar-accent"
					>
						<span>任务 ({sessions.length})</span>
						<ChevronRight
							className={cn(
								'size-4 text-muted-foreground transition-transform',
								tasksOpen && 'rotate-90',
							)}
						/>
					</button>
					{tasksOpen && (
						<div className="min-h-0 flex-1 overflow-y-auto px-0.5">
							<Conversations
								className="bg-transparent text-base"
								classNames={{ item: '!text-base' }}
								styles={{ item: { fontSize: 16 } }}
								activeKey={sessionId}
								items={recent.map((item) => ({
									key: item.session.id,
									label: (
										<span className="flex min-w-0 w-full items-center justify-between gap-2">
											<span className="min-w-0 truncate">
												{item.title || '未命名任务'}
											</span>
											<span className="shrink-0 text-xs font-normal text-muted-foreground">
												{formatDistanceToNow(new Date(item.updatedAt), {
													addSuffix: true,
													locale: zhCN,
												}).replace(/^大约\s*/, '')}
											</span>
										</span>
									),
								}))}
								onActiveChange={(key) => {
									const view = sessions.find((item) => item.session.id === key);
									if (view) {
										go(`/chat/${view.session.agentId}/${view.session.id}`);
									}
								}}
								menu={(item) => ({
									items: [{ key: 'delete', label: '删除', danger: true }],
									onClick: ({ key }) => {
										const view = sessions.find(
											(entry) => entry.session.id === item.key,
										);
										if (!view) return;
										if (key === 'delete') setDeleteTarget(view);
									},
								})}
							/>
							{recent.length === 0 && (
								<p className="px-3 py-4 text-center text-sm text-muted-foreground">
									还没有任务
								</p>
							)}
						</div>
					)}
				</SidebarGroup>
			</SidebarContent>
			<SidebarFooter className="border-t border-sidebar-border p-2">
				<SettingsPopover />
			</SidebarFooter>
			<TaskSearchModal
				open={searchOpen}
				sessions={sessions}
				onClose={() => setSearchOpen(false)}
				onSelect={(item) => go(`/chat/${item.session.agentId}/${item.session.id}`)}
			/>
			<DeleteDialog
				open={!!deleteTarget}
				onOpenChange={(open) => !open && setDeleteTarget(null)}
				title="删除任务"
				description={`确定删除“${deleteTarget?.title || '未命名任务'}”？此操作无法撤销。`}
				confirmLabel="删除"
				onConfirm={async () => {
					if (!deleteTarget) return;
					await remove(deleteTarget.session.id);
					if (deleteTarget.session.id === sessionId) {
						navigate('/agents', { replace: true });
					}
					setDeleteTarget(null);
				}}
			/>
		</Sidebar>
	);
}
