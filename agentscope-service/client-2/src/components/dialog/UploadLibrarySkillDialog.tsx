import { CircleAlert, FolderUp, Plus } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { javaWorkspaceApi } from '@web/api';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from '@/components/ui/dialog';
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from '@/components/ui/empty';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import { Spinner } from '@/components/ui/spinner';
import { formatApiErrorForAlert } from '@/lib/api-error';

interface Props {
	children: ReactNode;
	libraryId: string;
	onUploaded?: () => void;
}

export function UploadLibrarySkillDialog({ children, libraryId, onUploaded }: Props) {
	const [open, setOpen] = useState(false);
	const [files, setFiles] = useState<File[]>([]);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const input = useRef<HTMLInputElement>(null);
	const fileInput = useRef<HTMLInputElement>(null);
	const root = files[0]?.webkitRelativePath.split('/')[0] ?? '';

	const close = () => {
		setOpen(false);
		setFiles([]);
		setError('');
		if (input.current) input.current.value = '';
		if (fileInput.current) fileInput.current.value = '';
	};

	const handleUpload = async () => {
		if (!libraryId) {
			setError('技能库未就绪，请刷新后重试');
			return;
		}
		setBusy(true);
		setError('');
		try {
			await javaWorkspaceApi.importSkill(libraryId, files);
			toast.success(`已上传 ${root || '技能'}`);
			onUploaded?.();
			close();
		} catch (e) {
			setError(formatApiErrorForAlert(e));
		} finally {
			setBusy(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
			<DialogTrigger asChild>{children}</DialogTrigger>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>上传技能</DialogTitle>
					<DialogDescription>选择包含 SKILL.md 的本地文件夹，添加到你的技能库。</DialogDescription>
				</DialogHeader>
				<input
					ref={input}
					type="file"
					className="hidden"
					{...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
					onChange={(event) => {
						setFiles(Array.from(event.target.files ?? []));
						setError('');
					}}
				/>
				<input
					ref={fileInput}
					type="file"
					accept=".md,.zip,.skill"
					className="hidden"
					onChange={(event) => {
						setFiles(Array.from(event.target.files ?? []));
						setError('');
					}}
				/>
				<div className="h-72 overflow-y-auto">
					{files.length === 0 ? (
						<Empty className="border-none py-10">
							<EmptyHeader>
								<EmptyMedia variant="icon">
									<FolderUp />
								</EmptyMedia>
								<EmptyTitle>选择一个 Skill 文件夹</EmptyTitle>
								<EmptyDescription>文件夹根目录需要包含 SKILL.md。</EmptyDescription>
							</EmptyHeader>
							<div className="flex gap-2">
								<Button onClick={() => fileInput.current?.click()}>
									<Plus />
									选择 .md / .zip
								</Button>
								<Button variant="outline" onClick={() => input.current?.click()}>
									<FolderUp />
									选择文件夹
								</Button>
							</div>
						</Empty>
					) : (
						<ItemGroup className="gap-1">
							<Item variant="muted">
								<ItemMedia>
									<FolderUp />
								</ItemMedia>
								<ItemContent>
									<ItemTitle>
										<span className="font-medium">{root || files[0]?.name}</span>
									</ItemTitle>
									<ItemDescription>{files.length} 个文件</ItemDescription>
								</ItemContent>
								<Button
									variant="ghost"
									size="sm"
									disabled={busy}
									onClick={() => {
										if (files.length === 1 && !files[0]?.webkitRelativePath) {
											fileInput.current?.click();
										} else {
											input.current?.click();
										}
									}}
								>
									重新选择
								</Button>
							</Item>
							{files.slice(0, 12).map((file) => (
								<Item key={file.webkitRelativePath || file.name} size="sm">
									<ItemContent>
										<ItemTitle>
											<span className="truncate font-mono text-xs">
												{file.webkitRelativePath || file.name}
											</span>
										</ItemTitle>
									</ItemContent>
								</Item>
							))}
							{files.length > 12 ? (
								<p className="px-3 text-xs text-muted-foreground">
									还有 {files.length - 12} 个文件未展开显示。
								</p>
							) : null}
						</ItemGroup>
					)}
				</div>
				{error ? (
					<Alert variant="destructive">
						<CircleAlert />
						<AlertDescription>{error}</AlertDescription>
					</Alert>
				) : null}
				<DialogFooter>
					<Button variant="ghost" onClick={close} disabled={busy}>
						取消
					</Button>
					<Button onClick={() => void handleUpload()} disabled={files.length === 0 || busy || !libraryId}>
						{busy ? <Spinner /> : <Plus />}
						上传
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
