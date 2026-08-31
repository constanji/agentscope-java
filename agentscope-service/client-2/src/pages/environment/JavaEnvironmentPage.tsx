import { Archive, KeyRound, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import {
	javaEnvironmentApi,
	type JavaEnvironment,
} from '@web/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select';
import { formatApiErrorForAlert } from '@/lib/api-error';

function showOnceKey(title: string, apiKey: string | undefined) {
	if (!apiKey) {
		toast.error(`${title}：未返回 apiKey，请检查服务契约`);
		return;
	}
	toast.success(`${title}：${apiKey}`, { duration: 20_000 });
}

export function EnvironmentPage() {
	const [items, setItems] = useState<JavaEnvironment[]>([]);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState('');
	const [showCreate, setShowCreate] = useState(false);
	const [name, setName] = useState('');
	const [type, setType] = useState('local');
	const [busyId, setBusyId] = useState('');
	const [editId, setEditId] = useState('');
	const [editName, setEditName] = useState('');

	const load = useCallback(async () => {
		setLoading(true);
		setError('');
		try {
			const list = await javaEnvironmentApi.list();
			setItems(list.filter((e) => !e.archivedAt));
		} catch (e) {
			setError(formatApiErrorForAlert(e));
			setItems([]);
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void load();
	}, [load]);

	const create = async () => {
		if (!name.trim()) {
			toast.error('请填写名称');
			return;
		}
		if (type !== 'local') {
			toast.error('当前仅支持创建 local 类型（docker/remote 需完整 config，请用 Console）');
			return;
		}
		try {
			const created = await javaEnvironmentApi.create({
				name: name.trim(),
				type: 'local',
				config: {},
			});
			setName('');
			setShowCreate(false);
			showOnceKey('Environment 已创建，请立即保存 Key', created.apiKey);
			await load();
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		}
	};

	const saveEdit = async () => {
		if (!editId || !editName.trim()) {
			toast.error('名称不能为空');
			return;
		}
		setBusyId(editId);
		try {
			await javaEnvironmentApi.update(editId, { name: editName.trim() });
			toast.success('已更新');
			setEditId('');
			await load();
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setBusyId('');
		}
	};

	const archive = async (id: string) => {
		if (!window.confirm('确定归档该 Environment？')) return;
		setBusyId(id);
		try {
			await javaEnvironmentApi.archive(id);
			toast.success('已归档');
			await load();
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setBusyId('');
		}
	};

	const remove = async (id: string) => {
		if (!window.confirm('确定删除该 Environment？此操作不可恢复。')) return;
		setBusyId(id);
		try {
			await javaEnvironmentApi.delete(id);
			toast.success('已删除');
			await load();
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setBusyId('');
		}
	};

	const rotate = async (id: string) => {
		if (!window.confirm('轮换后旧 Key 立即失效。确定继续？')) return;
		setBusyId(id);
		try {
			const res = await javaEnvironmentApi.rotateKey(id);
			showOnceKey('新 Key（仅此一次）', res.apiKey);
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setBusyId('');
		}
	};

	return (
		<main className="flex h-full flex-col gap-4 overflow-auto p-6">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 className="text-xl font-semibold">Environment</h1>
					<p className="mt-1 text-sm text-muted-foreground">
						管理会话运行环境。创建时返回的 apiKey 只显示一次，请立即保存。
					</p>
				</div>
				<div className="flex gap-2">
					<Button
						variant="outline"
						size="sm"
						onClick={() => setShowCreate((v) => !v)}
					>
						<Plus />
						创建
					</Button>
					<Button
						variant="outline"
						size="sm"
						onClick={() => void load()}
						disabled={loading}
					>
						<RefreshCw className={loading ? 'animate-spin' : undefined} />
						刷新
					</Button>
				</div>
			</div>

			{showCreate ? (
				<div className="grid gap-2 rounded-xl border bg-card p-4 sm:grid-cols-3">
					<Input
						placeholder="名称"
						value={name}
						onChange={(e) => setName(e.target.value)}
					/>
					<Select value={type} onValueChange={setType}>
						<SelectTrigger>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="local">local</SelectItem>
							<SelectItem value="docker" disabled>
								docker（需 Console）
							</SelectItem>
							<SelectItem value="remote" disabled>
								remote（需 Console）
							</SelectItem>
						</SelectContent>
					</Select>
					<Button size="sm" onClick={() => void create()}>
						提交
					</Button>
				</div>
			) : null}

			{loading ? <p className="text-sm text-muted-foreground">加载中…</p> : null}
			{error ? <p className="text-sm text-destructive">{error}</p> : null}

			<div className="grid gap-3">
				{items.map((env) => (
					<div
						key={env.id}
						className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4"
					>
						<div className="min-w-0 flex-1">
							<div className="flex flex-wrap items-center gap-2">
								<h2 className="font-medium">{env.name}</h2>
								<Badge variant="outline">{env.type}</Badge>
							</div>
							<p className="mt-1 text-sm text-muted-foreground">{env.id}</p>
							{editId === env.id ? (
								<div className="mt-2 flex flex-wrap gap-2">
									<Input
										className="max-w-xs"
										value={editName}
										onChange={(e) => setEditName(e.target.value)}
										placeholder="新名称"
									/>
									<Button
										size="sm"
										disabled={busyId === env.id}
										onClick={() => void saveEdit()}
									>
										保存
									</Button>
									<Button
										size="sm"
										variant="ghost"
										onClick={() => setEditId('')}
									>
										取消
									</Button>
								</div>
							) : null}
						</div>
						<div className="flex flex-wrap gap-2">
							<Button
								size="sm"
								variant="outline"
								disabled={busyId === env.id}
								onClick={() => {
									setEditId(env.id);
									setEditName(env.name);
								}}
							>
								<Pencil />
								编辑
							</Button>
							<Button
								size="sm"
								variant="outline"
								disabled={busyId === env.id}
								onClick={() => void rotate(env.id)}
							>
								<KeyRound />
								轮换 Key
							</Button>
							<Button
								size="sm"
								variant="outline"
								disabled={busyId === env.id}
								onClick={() => void archive(env.id)}
							>
								<Archive />
								归档
							</Button>
							<Button
								size="sm"
								variant="ghost"
								disabled={busyId === env.id}
								onClick={() => void remove(env.id)}
							>
								<Trash2 />
								删除
							</Button>
						</div>
					</div>
				))}
				{!loading && !error && items.length === 0 ? (
					<div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
						暂无 Environment。点击「创建」添加 local 类型。
					</div>
				) : null}
			</div>
		</main>
	);
}
