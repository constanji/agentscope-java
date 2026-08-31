import { useMemo, useState } from 'react';
import { PlusCircle, Search, Wrench, XCircle } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

export type PickerSkillItem = {
	id: string;
	name: string;
	description?: string | null;
};

export type PickerMcpItem = {
	id: string;
	name: string;
	description?: string | null;
};

type PickerTab = 'skill' | 'mcp';

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	skills: PickerSkillItem[];
	mcps: PickerMcpItem[];
	loading?: boolean;
	skillIds: string[];
	mcpIds: string[];
	onToggleSkill: (id: string, selected: boolean) => void;
	onToggleMcp: (id: string, selected: boolean) => void;
}

const PAGE_SIZE = 6;

function matches(query: string, ...fields: Array<string | null | undefined>) {
	if (!query) return true;
	const needle = query.toLowerCase();
	return fields.some((field) => (field ?? '').toLowerCase().includes(needle));
}

function PickerCard({
	title,
	description,
	selected,
	onToggle,
}: {
	title: string;
	description: string;
	selected: boolean;
	onToggle: () => void;
}) {
	return (
		<div className="flex flex-col gap-3 rounded-lg border p-4">
			<div className="flex gap-3">
				<div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted/40">
					<Wrench className="size-5 text-muted-foreground" />
				</div>
				<div className="min-w-0 flex-1">
					<p className="truncate text-sm font-medium">{title}</p>
					<Button
						type="button"
						size="sm"
						variant={selected ? 'outline' : 'default'}
						className="mt-2"
						onClick={onToggle}
					>
						{selected ? (
							<>
								移除
								<XCircle className="size-3.5" />
							</>
						) : (
							<>
								添加
								<PlusCircle className="size-3.5" />
							</>
						)}
					</Button>
				</div>
			</div>
			<p className="line-clamp-3 min-h-12 text-xs leading-5 text-muted-foreground">{description}</p>
		</div>
	);
}

export function AgentCapabilityPickerDialog({
	open,
	onOpenChange,
	skills,
	mcps,
	loading,
	skillIds,
	mcpIds,
	onToggleSkill,
	onToggleMcp,
}: Props) {
	const [query, setQuery] = useState('');
	const [tab, setTab] = useState<PickerTab>('skill');
	const [page, setPage] = useState(1);

	const filteredSkills = useMemo(
		() => skills.filter((item) => matches(query, item.name, item.description)),
		[query, skills],
	);
	const filteredMcps = useMemo(
		() => mcps.filter((item) => matches(query, item.name, item.description)),
		[mcps, query],
	);
	const items = tab === 'skill' ? filteredSkills : filteredMcps;
	const maxPage = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
	const pageItems = items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

	const reset = (nextOpen: boolean) => {
		if (!nextOpen) {
			setQuery('');
			setPage(1);
			setTab('skill');
		}
		onOpenChange(nextOpen);
	};

	return (
		<Dialog open={open} onOpenChange={reset}>
			<DialogContent
				overlayClassName="z-[70]"
				className="z-[80] !w-[min(960px,calc(100%-2rem))] !max-w-none max-h-[85vh] overflow-y-auto"
			>
				<DialogHeader>
					<DialogTitle>智能体工具</DialogTitle>
					<DialogDescription>
						从个人库添加技能或 MCP。保存专家后才会写入绑定。
					</DialogDescription>
				</DialogHeader>
				<div className="flex flex-col gap-4">
					<div className="relative mx-auto w-full max-w-sm">
						<Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
						<Input
							value={query}
							onChange={(event) => {
								setQuery(event.target.value);
								setPage(1);
							}}
							placeholder="搜索工具"
							className="pl-8"
						/>
					</div>
					<Tabs
						value={tab}
						onValueChange={(value) => {
							setTab(value as PickerTab);
							setPage(1);
						}}
					>
						<TabsList className="mx-auto">
							<TabsTrigger value="skill">技能</TabsTrigger>
							<TabsTrigger value="mcp">MCP</TabsTrigger>
						</TabsList>
					</Tabs>
					{loading ? (
						<p className="py-10 text-center text-sm text-muted-foreground">加载中...</p>
					) : pageItems.length === 0 ? (
						<p className="py-10 text-center text-sm text-muted-foreground">
							{query
								? '没有匹配项'
								: tab === 'skill'
									? '暂无可用技能，请先在技能中心上传或安装。'
									: '暂无可用 MCP，请先在 MCP 中心安装。'}
						</p>
					) : (
						<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
							{tab === 'skill'
								? (pageItems as PickerSkillItem[]).map((skill) => (
										<PickerCard
											key={skill.id}
											title={skill.name}
											description={skill.description || skill.name}
											selected={skillIds.includes(skill.id)}
											onToggle={() =>
												onToggleSkill(skill.id, !skillIds.includes(skill.id))
											}
										/>
									))
								: (pageItems as PickerMcpItem[]).map((mcp) => (
										<PickerCard
											key={mcp.id}
											title={mcp.name}
											description={mcp.description || mcp.name}
											selected={mcpIds.includes(mcp.id)}
											onToggle={() => onToggleMcp(mcp.id, !mcpIds.includes(mcp.id))}
										/>
									))}
						</div>
					)}
					<div className="flex items-center justify-between text-sm text-muted-foreground">
						<div className="flex items-center gap-2">
							<Button
								type="button"
								variant="ghost"
								size="sm"
								disabled={page <= 1}
								onClick={() => setPage((current) => Math.max(1, current - 1))}
							>
								上一页
							</Button>
							<span className={cn(items.length === 0 && 'opacity-0')}>{page}</span>
							<Button
								type="button"
								variant="ghost"
								size="sm"
								disabled={page >= maxPage || items.length === 0}
								onClick={() => setPage((current) => Math.min(maxPage, current + 1))}
							>
								下一页
							</Button>
						</div>
					</div>
				</div>
			</DialogContent>
		</Dialog>
	);
}
