import { useEffect, useState } from 'react';
import { javaEnvironmentApi, type JavaEnvironment } from '@web/api';
import { Button } from '@/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';

/**
 * When the Agent has no defaultEnvironmentId the chat path auto-provisions a
 * local Environment instead of opening this dialog.
 */
export function EnvironmentPickerDialog({
	open,
	defaultId,
	onCancel,
	onConfirm,
}: {
	open: boolean;
	defaultId?: string | null;
	onCancel: () => void;
	onConfirm: (environmentId: string) => void;
}) {
	const [envs, setEnvs] = useState<JavaEnvironment[]>([]);
	const [selected, setSelected] = useState(defaultId ?? '');
	const [error, setError] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);

	useEffect(() => {
		if (!open) return;
		setLoading(true);
		setError(null);
		void javaEnvironmentApi
			.list()
			.then((list) => {
				const active = list.filter((e) => !e.archivedAt);
				setEnvs(active);
				setSelected((prev) => prev || defaultId || active[0]?.id || '');
			})
			.catch((e: unknown) => {
				setError(e instanceof Error ? e.message : String(e));
				setEnvs([]);
			})
			.finally(() => setLoading(false));
	}, [open, defaultId]);

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (!next) onCancel();
			}}
		>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>选择 Environment</DialogTitle>
					<DialogDescription>
						创建 Session 需要 environmentId。请选择已有环境（不会自动创建）。
					</DialogDescription>
				</DialogHeader>
				{loading && <p className="text-sm text-muted-foreground">加载中…</p>}
				{error && <p className="text-sm text-destructive">{error}</p>}
				{!loading && envs.length === 0 && (
					<p className="text-sm text-muted-foreground">
						暂无可用 Environment。请先在官方 Console 创建。
					</p>
				)}
				{envs.length > 0 && (
					<select
						className="w-full rounded-md border bg-background px-3 py-2 text-sm"
						value={selected}
						onChange={(e) => setSelected(e.target.value)}
					>
						{envs.map((env) => (
							<option key={env.id} value={env.id}>
								{env.name} ({env.type}) — {env.id}
							</option>
						))}
					</select>
				)}
				<DialogFooter>
					<Button variant="outline" onClick={onCancel}>
						取消
					</Button>
					<Button
						disabled={!selected}
						onClick={() => {
							if (selected) onConfirm(selected);
						}}
					>
						创建会话
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
