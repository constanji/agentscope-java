import { Download, Loader2, Save, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { javaWorkspaceApi } from '@web/api';
import { formatApiErrorForAlert } from '@/lib/api-error';
import { markdownBody, parseSkillFrontmatter } from '@/lib/skillMarkdown';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
	Drawer,
	DrawerContent,
	DrawerDescription,
	DrawerFooter,
	DrawerHeader,
	DrawerTitle,
} from '@/components/ui/drawer';
import { Separator } from '@/components/ui/separator';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Markdown } from '@/components/markdown';
import { avatarTint } from '@/utils/common';

interface Props {
	libraryId: string;
	dirName: string | null;
	boundAgents?: string[];
	onOpenChange: (open: boolean) => void;
	onSaved?: () => void;
	onDelete?: () => void;
}

function Flag({ on, label }: { on: boolean; label: string }) {
	return (
		<Badge variant={on ? 'secondary' : 'outline'} className="px-1.5 py-0 text-[10px]">
			{label}
		</Badge>
	);
}

export function LibrarySkillDrawer({
	libraryId,
	dirName,
	boundAgents = [],
	onOpenChange,
	onSaved,
	onDelete,
}: Props) {
	const [title, setTitle] = useState('');
	const [markdown, setMarkdown] = useState('');
	const [savedMarkdown, setSavedMarkdown] = useState('');
	const [resources, setResources] = useState<Record<string, string>>({});
	const [loading, setLoading] = useState(false);
	const [saving, setSaving] = useState(false);
	const [downloading, setDownloading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const dirty = markdown !== savedMarkdown;
	const preview = useMemo(() => parseSkillFrontmatter(markdown), [markdown]);
	const displayTitle = preview.name || title || dirName || '技能';

	useEffect(() => {
		if (!dirName || !libraryId) {
			setTitle('');
			setMarkdown('');
			setSavedMarkdown('');
			setResources({});
			setError(null);
			return;
		}
		let cancelled = false;
		setLoading(true);
		setError(null);
		javaWorkspaceApi
			.getSkill(libraryId, dirName)
			.then((full) => {
				if (cancelled) return;
				setTitle(full.name || dirName);
				setMarkdown(full.markdown ?? '');
				setSavedMarkdown(full.markdown ?? '');
				setResources(full.resources ?? {});
			})
			.catch((e) => {
				if (!cancelled) setError(formatApiErrorForAlert(e));
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [dirName, libraryId]);

	const close = (open: boolean) => {
		if (open) return;
		if (dirty && !window.confirm('有未保存的修改，确定关闭？')) return;
		onOpenChange(false);
	};

	const save = async () => {
		if (!dirName || !libraryId) return;
		if (preview.name && preview.name !== dirName) {
			setError('不能修改技能 name，请保持与库中名称一致。');
			return;
		}
		setSaving(true);
		setError(null);
		try {
			await javaWorkspaceApi.putSkill(libraryId, dirName, { markdown, resources });
			setSavedMarkdown(markdown);
			onSaved?.();
			toast.success('技能已保存');
		} catch (e) {
			setError(formatApiErrorForAlert(e));
		} finally {
			setSaving(false);
		}
	};

	const download = async () => {
		if (!dirName || !libraryId) return;
		setDownloading(true);
		try {
			const { blob, filename } = await javaWorkspaceApi.downloadSkill(libraryId, dirName);
			const url = URL.createObjectURL(blob);
			const link = document.createElement('a');
			link.href = url;
			link.download = filename;
			document.body.appendChild(link);
			link.click();
			link.remove();
			URL.revokeObjectURL(url);
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setDownloading(false);
		}
	};

	return (
		<Drawer direction="right" open={dirName !== null} onOpenChange={close}>
			<DrawerContent className="data-[vaul-drawer-direction=right]:sm:max-w-3xl">
				<DrawerHeader className="shrink-0 gap-2">
					<div className="flex min-w-0 items-center gap-x-3">
						<Avatar className="size-10 rounded-md">
							<AvatarFallback className="rounded-md text-sm font-semibold" style={avatarTint(displayTitle)}>
								{displayTitle.slice(0, 1).toUpperCase()}
							</AvatarFallback>
						</Avatar>
						<div className="flex min-w-0 flex-col">
							<DrawerTitle className="truncate">{displayTitle}</DrawerTitle>
							<span className="truncate text-xs text-muted-foreground">
								{dirName}
								{preview.version ? ` · v${preview.version}` : ''}
							</span>
						</div>
					</div>
					<DrawerDescription>{preview.description || '暂无描述'}</DrawerDescription>
					{boundAgents.length > 0 ? (
						<p className="text-xs text-muted-foreground">已绑定专家：{boundAgents.join('、')}</p>
					) : (
						<p className="text-xs text-muted-foreground">尚未绑定到任何专家</p>
					)}
					{preview.alwaysApply ||
					preview.disableModelInvocation ||
					!preview.userInvocable ||
					preview.allowedTools.length > 0 ? (
						<div className="flex flex-wrap gap-1.5">
							{preview.alwaysApply ? <Flag on label="每轮自动加载" /> : null}
							{preview.disableModelInvocation ? <Flag on={false} label="不向模型公开" /> : null}
							{preview.userInvocable ? null : <Flag on={false} label="不可手动调用" />}
							{preview.allowedTools.length > 0 ? (
								<Badge variant="outline" className="px-1.5 py-0 text-[10px]">
									allowed-tools: {preview.allowedTools.join(', ')}
								</Badge>
							) : null}
						</div>
					) : null}
				</DrawerHeader>
				<Separator />
				<div className="flex min-h-0 flex-1 flex-col overflow-hidden px-4 py-3">
					{loading ? (
						<div className="flex justify-center py-10">
							<Spinner />
						</div>
					) : (
						<Tabs defaultValue="source" className="flex min-h-0 flex-1 flex-col gap-y-3">
							<TabsList className="w-fit">
								<TabsTrigger value="source">Markdown 源码</TabsTrigger>
								<TabsTrigger value="preview">预览</TabsTrigger>
							</TabsList>
							{error ? <p className="text-sm text-destructive">{error}</p> : null}
							<TabsContent value="source" className="min-h-0 flex-1">
								<Textarea
									value={markdown}
									onChange={(event) => setMarkdown(event.target.value)}
									spellCheck={false}
									className="h-full min-h-[280px] resize-none font-mono text-[13px] leading-5"
								/>
							</TabsContent>
							<TabsContent value="preview" className="min-h-0 flex-1 overflow-y-auto">
								{markdownBody(markdown).trim() ? (
									<Markdown>{markdownBody(markdown)}</Markdown>
								) : (
									<p className="text-sm text-muted-foreground">暂无 SKILL.md</p>
								)}
							</TabsContent>
						</Tabs>
					)}
				</div>
				<DrawerFooter className="flex-row flex-wrap justify-between gap-2">
					<div className="flex gap-2">
						<Button variant="outline" onClick={() => void download()} disabled={!dirName || downloading}>
							{downloading ? <Loader2 className="animate-spin" /> : <Download />}
							下载 .tar
						</Button>
						{onDelete ? (
							<Button variant="destructive" onClick={onDelete}>
								<Trash2 />
								删除
							</Button>
						) : null}
					</div>
					<Button onClick={() => void save()} disabled={!dirty || saving || loading}>
						{saving ? <Loader2 className="animate-spin" /> : <Save />}
						保存
					</Button>
				</DrawerFooter>
			</DrawerContent>
		</Drawer>
	);
}
