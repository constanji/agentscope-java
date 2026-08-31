import { Bot, Cable, Network, RefreshCw, Search, Sparkles, UserRound } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const sections = [
	{ label: '专家', path: '/agents', icon: Bot },
	{ label: '技能', path: '/skill', icon: Sparkles },
	{ label: 'MCP', path: '/mcp', icon: Cable },
	{ label: '频道', path: '/channel', icon: Network },
] as const;

export function MarketplaceNav() {
	const navigate = useNavigate();
	const location = useLocation();
	return (
		<nav className="flex w-fit items-center gap-1" aria-label="专家分区">
			{sections.map(({ label, path, icon: Icon }) => {
				const active = location.pathname.startsWith(path);
				return (
					<Button
						key={path}
						variant="ghost"
						size="sm"
						className={cn(
							'h-9 rounded-full px-3.5 text-muted-foreground',
							active && 'bg-muted text-foreground hover:bg-muted',
						)}
						onClick={() => navigate(path)}
					>
						<Icon className="size-4" />
						{label}
					</Button>
				);
			})}
		</nav>
	);
}

interface MarketplaceShellProps {
	title: string;
	kicker?: string;
	description?: string;
	/** When true, description is visible under the title. */
	showDescription?: boolean;
	query: string;
	onQueryChange: (value: string) => void;
	searchPlaceholder: string;
	action?: ReactNode;
	mode: 'discover' | 'mine';
	onModeChange: (mode: 'discover' | 'mine') => void;
	/** Unused: Python uses a single mine-label toggle. Kept so callers can omit it. */
	discoverLabel?: string;
	mineLabel: string;
	sorts?: ReactNode;
	filters?: ReactNode;
	meta?: ReactNode;
	onRefresh?: () => void;
	refreshing?: boolean;
	children: ReactNode;
}

export function MarketplaceShell({
	title,
	kicker = '专家',
	description,
	showDescription = false,
	query,
	onQueryChange,
	searchPlaceholder,
	action,
	mode,
	onModeChange,
	mineLabel,
	sorts,
	filters,
	onRefresh,
	refreshing,
	children,
}: MarketplaceShellProps) {
	return (
		<main className="size-full overflow-y-auto bg-background">
			<div className="mx-auto flex min-h-full w-full max-w-[1440px] flex-col px-4 pb-10 pt-14 md:px-6 md:pt-5">
				<header className="flex flex-col gap-3 lg:flex-row lg:items-center">
					<MarketplaceNav />
					<div className="relative min-w-0 flex-1 lg:mx-6">
						<Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
						<Input
							value={query}
							onChange={(event) => onQueryChange(event.target.value)}
							placeholder={searchPlaceholder}
							className="h-10 rounded-full bg-muted/70 pl-10"
						/>
					</div>
					<div className="flex items-center gap-2">
						{onRefresh ? (
							<Button
								variant="ghost"
								size="sm"
								className="h-9 rounded-full px-3.5"
								onClick={onRefresh}
								disabled={refreshing}
								aria-label="刷新列表"
							>
								<RefreshCw className={cn('size-4', refreshing && 'animate-spin')} />
								刷新
							</Button>
						) : null}
						<Button
							variant={mode === 'mine' ? 'secondary' : 'ghost'}
							size="sm"
							className="h-9 rounded-full px-3.5"
							onClick={() => onModeChange(mode === 'mine' ? 'discover' : 'mine')}
						>
							<UserRound className="size-4" />
							{mineLabel}
						</Button>
						{action}
					</div>
				</header>

				<section className="flex flex-1 flex-col pt-8">
					<div className="flex flex-wrap items-end justify-between gap-3">
						<div className="min-w-0">
							<h1 className="text-[32px] font-semibold leading-none tracking-tight">
								{title}
								{kicker ? (
									<span className="ml-3 align-middle text-base font-normal text-muted-foreground">
										{kicker}
									</span>
								) : null}
							</h1>
							{showDescription && description ? (
								<p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
									{description}
								</p>
							) : null}
						</div>
						{sorts ? (
							<div className="flex items-center rounded-lg bg-muted p-0.5">{sorts}</div>
						) : null}
					</div>
					{!showDescription && description ? (
						<p className="sr-only">{description}</p>
					) : null}
					{filters ? (
						<div className="-mx-1 mt-5 overflow-x-auto px-1 pb-1">{filters}</div>
					) : null}
					<div className="mt-5 flex-1">{children}</div>
				</section>
			</div>
		</main>
	);
}

interface FilterChipProps {
	active?: boolean;
	children: ReactNode;
	onClick: () => void;
}

export function FilterChip({ active, children, onClick }: FilterChipProps) {
	return (
		<button
			className={cn(
				'h-8 shrink-0 rounded-full px-3.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
				active && 'bg-muted font-medium text-foreground',
			)}
			onClick={onClick}
		>
			{children}
		</button>
	);
}

export function SortChip({ active, children, onClick }: FilterChipProps) {
	return (
		<button
			className={cn(
				'h-7 shrink-0 rounded-md px-3 text-sm text-muted-foreground transition-colors',
				active && 'bg-background font-medium text-foreground shadow-sm',
			)}
			onClick={onClick}
		>
			{children}
		</button>
	);
}

export function MarketGrid({ children }: { children: ReactNode }) {
	return <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{children}</div>;
}

export function MarketCard({
	className,
	children,
	...props
}: ComponentProps<'article'>) {
	return (
		<article
			className={cn(
				'group relative flex cursor-pointer flex-col rounded-2xl bg-muted/50 p-4 transition-colors hover:bg-muted',
				className,
			)}
			{...props}
		>
			{children}
		</article>
	);
}

export function MarketTag({ children }: { children: ReactNode }) {
	return (
		<span className="rounded-full bg-background/70 px-2 py-0.5 text-xs text-muted-foreground">
			{children}
		</span>
	);
}
