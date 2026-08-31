import { PanelLeft, PanelLeftClose, Pen, Plus, RefreshCw, ShieldCheck, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import {
	ApiError,
	endpointsVaultApi,
	javaCredentialApi,
	javaModelApi,
	type CredentialCreateRequest,
	type CredentialPatchRequest,
	type CredentialSummary,
} from '@web/api';
import { DeleteDialog } from '@/components/dialog/DeleteDialog';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import {
	Sidebar,
	SidebarContent,
	SidebarGroup,
	SidebarGroupContent,
	SidebarGroupLabel,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
} from '@/components/ui/sidebar';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/i18n/useI18n';
import { formatApiErrorForAlert } from '@/lib/api-error';
import { cn } from '@/lib/utils';

import { CreateCredentialDialog } from './CreateCredentialDialog';
import { EditCredentialDialog } from './EditCredentialDialog';
import {
	PROVIDERS,
	catalogModelsFor,
	displayBaseUrl,
	inferProvider,
	type ProviderPreset,
} from './providers';

const MISSING_API_STATUSES = [404, 405, 501];

function isMissingApi(err: unknown): boolean {
	return err instanceof ApiError && MISSING_API_STATUSES.includes(err.status);
}

type Backend = 'credentials' | 'vault';

function MaskedValue({ value }: { value: string }) {
	return <span className="font-mono text-sm text-foreground">{value}</span>;
}

function mergeModelIds(existing: string[], incoming: string[]): string[] {
	const seen = new Set(existing);
	const out = [...existing];
	for (const id of incoming) {
		const next = id.trim();
		if (!next || seen.has(next)) continue;
		seen.add(next);
		out.push(next);
	}
	return out;
}

function ModelsEditor({
	models,
	busy,
	fetching,
	testing,
	fetchWarning,
	onAdd,
	onRemove,
	onFetch,
	onTest,
}: {
	models: string[];
	busy: boolean;
	fetching: boolean;
	testing: boolean;
	fetchWarning: string | null;
	onAdd: (name: string) => void;
	onRemove: (name: string) => void;
	onFetch: () => void;
	onTest: () => void;
}) {
	const { t } = useTranslation();
	const [draft, setDraft] = useState('');

	const commit = () => {
		const name = draft.trim();
		if (!name || busy) return;
		onAdd(name);
		setDraft('');
	};

	return (
		<div className="px-[18px] pb-6">
			<div className="mt-[30px] mb-4 flex items-center justify-between gap-3">
				<span className="flex items-center gap-x-2 text-base font-medium text-foreground">
					{t('credential.availableModels')}
					<span className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
						{models.length}
					</span>
				</span>
				<div className="flex shrink-0 items-center gap-2">
					<Button size="sm" variant="outline" disabled={testing} onClick={onTest}>
						<ShieldCheck className={testing ? 'animate-pulse' : undefined} />
						{t('credential.testConnection')}
					</Button>
					<Button size="sm" variant="outline" disabled={fetching} onClick={onFetch}>
						<RefreshCw className={fetching ? 'animate-spin' : undefined} />
						{t('credential.fetchModels')}
					</Button>
				</div>
			</div>
			<div className="mb-3 flex items-center gap-2">
				<Input
					value={draft}
					onChange={(e) => setDraft(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === 'Enter') {
							e.preventDefault();
							commit();
						}
					}}
					placeholder={t('credential.addModelPlaceholder')}
					disabled={busy}
				/>
				<Button size="sm" disabled={busy || !draft.trim()} onClick={commit}>
					<Plus />
					{t('credential.addModel')}
				</Button>
			</div>
			{fetchWarning ? (
				<p className="mb-3 text-xs text-muted-foreground">{fetchWarning}</p>
			) : null}
			{models.length > 0 ? (
				<div className="flex flex-wrap gap-2">
					{models.map((name) => (
						<div
							key={name}
							className="group inline-flex items-center gap-1 rounded-lg border bg-muted/40 px-2.5 py-1 text-xs font-medium"
						>
							<span className="max-w-[220px] truncate" title={name}>
								{name}
							</span>
							<button
								type="button"
								className="flex size-4 items-center justify-center rounded text-muted-foreground hover:text-destructive"
								onClick={() => onRemove(name)}
								aria-label={t('common.delete')}
							>
								<X className="size-3" />
							</button>
						</div>
					))}
				</div>
			) : null}
		</div>
	);
}

function ListToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
	const { t } = useTranslation();
	return (
		<Button
			variant="ghost"
			size="default"
			className="-ml-2 text-muted-foreground hover:text-foreground"
			onClick={onToggle}
		>
			{open ? <PanelLeftClose /> : <PanelLeft />}
			{open ? t('credential.collapseList') : t('credential.expandList')}
		</Button>
	);
}

function DetailPanel({
	credential,
	onEdit,
	onDelete,
	listOpen,
	onToggleList,
	canEdit,
	onSaveModels,
}: {
	credential: CredentialSummary;
	onEdit: () => void;
	onDelete: () => void;
	listOpen: boolean;
	onToggleList: () => void;
	canEdit: boolean;
	onSaveModels: (models: string[]) => Promise<void>;
}) {
	const { t } = useTranslation();
	const provider = inferProvider(credential.type, credential.baseUrl);
	const models = credential.models ?? [];
	const [busy, setBusy] = useState(false);
	const [fetching, setFetching] = useState(false);
	const [testing, setTesting] = useState(false);
	const [fetchWarning, setFetchWarning] = useState<string | null>(null);

	const persist = async (next: string[]) => {
		setBusy(true);
		try {
			await onSaveModels(next);
		} finally {
			setBusy(false);
		}
	};

	const handleAdd = (name: string) => {
		if (models.includes(name)) {
			toast.error(t('credential.modelExists'));
			return;
		}
		void persist([...models, name]).catch((e) => toast.error(formatApiErrorForAlert(e)));
	};

	const handleRemove = (name: string) => {
		void persist(models.filter((m) => m !== name)).catch((e) =>
			toast.error(formatApiErrorForAlert(e)),
		);
	};

	const handleFetch = async () => {
		setFetching(true);
		setFetchWarning(null);
		const apply = async (ids: string[], warning?: string | null) => {
			if (ids.length === 0) {
				toast.error('该提供商未返回任何模型');
				return;
			}
			await persist(mergeModelIds(models, ids));
			if (warning) setFetchWarning(warning);
			toast.success(`已填入 ${ids.length} 个模型`);
		};
		try {
			const res = await javaModelApi.list(credential.id);
			const ids = res.models.map((m) => m.id).filter(Boolean);
			if (ids.length > 0) {
				await apply(ids, res.warning);
				return;
			}
			await apply(catalogModelsFor(provider), '已使用 Python SDK 内置目录');
		} catch (e) {
			const fallback = catalogModelsFor(provider);
			if (fallback.length > 0) {
				try {
					await apply(fallback);
				} catch (persistErr) {
					toast.error(formatApiErrorForAlert(persistErr));
				}
			} else {
				const msg = formatApiErrorForAlert(e);
				setFetchWarning(msg);
				toast.error(msg);
			}
		} finally {
			setFetching(false);
		}
	};

	const handleTest = async () => {
		setTesting(true);
		try {
			const res = await javaCredentialApi.validate(credential.id);
			const endpoint = res.checks?.endpoint;
			const endpointText = typeof endpoint === 'string' ? endpoint : '';
			const authFailed = endpointText.startsWith('unauthorized');
			const detail =
				endpointText && endpointText !== 'ok' ? `：${endpointText.replace(/^unauthorized: |^unreachable: /, '')}` : '';
			if (res.ok) {
				toast.success(
					res.message ||
						`${t('credential.testOk')}${
							typeof res.checks?.modelCount === 'number'
								? `，目录 ${res.checks.modelCount} 个模型`
								: ''
						}`,
				);
			} else if (authFailed) {
				toast.error(`${t('credential.testAuth')}${detail}`);
			} else {
				toast.error((res.message || t('credential.testFail')) + detail);
			}
		} catch (e) {
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setTesting(false);
		}
	};

	const baseUrl = displayBaseUrl(provider, credential.baseUrl);
	const secretDisplay = credential.maskedSecret || (credential.hasSecret ? '••••••••' : '');

	return (
		<div className="flex h-full flex-col">
			<div className="shrink-0 px-[18px] pt-3">
				<div className="flex items-center justify-between gap-3">
					<ListToggle open={listOpen} onToggle={onToggleList} />
					<div className="flex shrink-0 items-center gap-x-1">
						<Button
							size="icon-sm"
							variant="ghost"
							className="text-muted-foreground hover:text-foreground"
							onClick={onEdit}
							disabled={!canEdit}
						>
							<Pen />
						</Button>
						<Button
							size="icon-sm"
							variant="ghost"
							className="text-muted-foreground hover:bg-destructive/8 hover:text-destructive"
							onClick={onDelete}
						>
							<Trash2 />
						</Button>
					</div>
				</div>
				<div className="flex items-start justify-between gap-x-4 pb-4 pt-3">
					<div className="flex min-w-0 flex-col gap-y-1">
						<span className="text-xl font-semibold tracking-[-0.015em] text-foreground">
							{credential.label}
						</span>
						<span className="font-mono text-sm text-muted-foreground">
							{provider.typeConst}
						</span>
					</div>
				</div>
			</div>

			<Separator className="shrink-0" />

			<div className="min-h-0 flex-1 overflow-y-auto">
				<div className="flex flex-col gap-y-3 p-[20px_18px_0]">
					<div className="grid grid-cols-[120px_1fr] items-baseline gap-x-4">
						<span className="text-sm text-muted-foreground">Name</span>
						<span className="break-all text-sm text-foreground">{credential.label}</span>
					</div>
					{secretDisplay ? (
						<div className="grid grid-cols-[120px_1fr] items-baseline gap-x-4">
							<span className="text-sm text-muted-foreground">Api Key</span>
							<MaskedValue value={secretDisplay} />
						</div>
					) : null}
					{baseUrl ? (
						<div className="grid grid-cols-[120px_1fr] items-baseline gap-x-4">
							<span className="text-sm text-muted-foreground">{provider.baseUrlTitle}</span>
							<span className="break-all text-sm text-foreground">{baseUrl}</span>
						</div>
					) : null}
				</div>

				<ModelsEditor
					models={models}
					busy={busy}
					fetching={fetching}
					testing={testing}
					fetchWarning={fetchWarning}
					onAdd={handleAdd}
					onRemove={handleRemove}
					onFetch={() => void handleFetch()}
					onTest={() => void handleTest()}
				/>
			</div>
		</div>
	);
}

export function CredentialPage() {
	const { t } = useTranslation();
	const [backend, setBackend] = useState<Backend>('credentials');
	const [credentials, setCredentials] = useState<CredentialSummary[]>([]);
	const [loading, setLoading] = useState(false);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [createOpen, setCreateOpen] = useState(false);
	const [createDefaultType, setCreateDefaultType] = useState<string | undefined>();
	const [editOpen, setEditOpen] = useState(false);
	const [deleteOpen, setDeleteOpen] = useState(false);
	const [listOpen, setListOpen] = useState(true);

	const load = useCallback(async () => {
		setLoading(true);
		try {
			let list: CredentialSummary[];
			try {
				list = await javaCredentialApi.list();
				setBackend('credentials');
			} catch (e) {
				if (!isMissingApi(e)) throw e;
				list = await endpointsVaultApi.list();
				setBackend('vault');
			}
			setCredentials(list);
			setSelectedId((cur) =>
				cur && list.some((c) => c.id === cur) ? cur : (list[0]?.id ?? null),
			);
		} catch (e) {
			setCredentials([]);
			toast.error(formatApiErrorForAlert(e));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void load();
	}, [load]);

	const selectedCredential = credentials.find((c) => c.id === selectedId) ?? null;

	const groupedByType: Array<{
		provider: ProviderPreset;
		records: CredentialSummary[];
	}> = PROVIDERS.map((provider) => ({
		provider,
		records: credentials.filter(
			(c) => inferProvider(c.type, c.baseUrl).id === provider.id,
		),
	}));
	const configuredGroups = groupedByType.filter((g) => g.records.length > 0);
	const totalConfigured = configuredGroups.reduce((n, g) => n + g.records.length, 0);

	const handleOpenCreate = useCallback((type?: string) => {
		setCreateDefaultType(type);
		setCreateOpen(true);
	}, []);

	const handleCreate = async (body: CredentialCreateRequest) => {
		return backend === 'credentials'
			? javaCredentialApi.create(body)
			: endpointsVaultApi.add(body);
	};

	const handlePatch = async (id: string, body: CredentialPatchRequest) => {
		if (backend !== 'credentials') {
			throw new Error('当前服务走 Vault 回退，不支持编辑；请升级端点 API');
		}
		await javaCredentialApi.patch(id, body);
	};

	const persistModels = async (id: string, models: string[]) => {
		const previous = credentials;
		setCredentials((list) => list.map((c) => (c.id === id ? { ...c, models } : c)));
		if (backend !== 'credentials') return;
		try {
			await javaCredentialApi.patch(id, { models });
		} catch (e) {
			setCredentials(previous);
			throw e;
		}
	};

	const handleDelete = async () => {
		if (!selectedCredential) return;
		if (backend === 'credentials') await javaCredentialApi.delete(selectedCredential.id);
		else await endpointsVaultApi.remove(selectedCredential.id);
		setSelectedId(null);
		await load();
	};

	return (
		<div className="flex h-full w-full gap-2 p-2">
			<div
				className={cn(
					'h-full shrink-0 overflow-hidden transition-[width,opacity,margin] duration-200 ease-out',
					listOpen
						? 'w-[280px] opacity-100'
						: 'pointer-events-none mr-[-0.5rem] w-0 opacity-0',
				)}
			>
				<Sidebar collapsible="none" className="h-full min-w-[280px] rounded-md">
					<SidebarHeader className="flex flex-col gap-y-1 p-[20px_18px_14px]">
						<div className="text-xl font-semibold tracking-[-0.02em] text-foreground">
							{t('common.credential')}
						</div>
						<div className="text-sm text-muted-foreground">{t('credential.subtitle')}</div>
					</SidebarHeader>
					<SidebarContent>
						{loading ? (
							<div className="flex flex-col gap-y-2 p-4">
								{Array.from({ length: 3 }).map((_, i) => (
									<Skeleton key={i} className="h-8 rounded" />
								))}
							</div>
						) : (
							<>
								{configuredGroups.length > 0 ? (
									<SidebarGroup className="mt-6 px-2 py-0">
										<SidebarGroupLabel className="justify-between text-xs font-medium text-muted-foreground">
											{t('credential.configured')}
											<span className="text-xs font-medium tabular-nums text-muted-foreground">
												{totalConfigured}
											</span>
										</SidebarGroupLabel>
										<SidebarGroupContent>
											{configuredGroups.map(({ provider, records }) => (
												<SidebarGroup key={provider.id} className="mt-3 px-0 py-0">
													<SidebarGroupLabel>{provider.title}</SidebarGroupLabel>
													<SidebarGroupContent>
														<SidebarMenu>
															{records.map((rec) => (
																<SidebarMenuItem key={rec.id}>
																	<SidebarMenuButton
																		isActive={selectedId === rec.id}
																		onClick={() => setSelectedId(rec.id)}
																	>
																		<span className="min-w-0 flex-1 truncate">
																			{rec.label}
																		</span>
																	</SidebarMenuButton>
																</SidebarMenuItem>
															))}
														</SidebarMenu>
													</SidebarGroupContent>
												</SidebarGroup>
											))}
										</SidebarGroupContent>
									</SidebarGroup>
								) : null}

								<SidebarGroup className="mt-5 px-2 py-0">
									<SidebarGroupLabel>{t('credential.addProvider')}</SidebarGroupLabel>
									<SidebarGroupContent>
										<SidebarMenu>
											{PROVIDERS.map((provider) => (
												<SidebarMenuItem key={provider.id}>
													<SidebarMenuButton
														onClick={() => handleOpenCreate(provider.id)}
													>
														<Plus />
														<span className="min-w-0 flex-1 truncate">
															{provider.title}
														</span>
													</SidebarMenuButton>
												</SidebarMenuItem>
											))}
										</SidebarMenu>
									</SidebarGroupContent>
								</SidebarGroup>
							</>
						)}
					</SidebarContent>
				</Sidebar>
			</div>

			<main className="min-h-0 min-w-0 flex-1 overflow-hidden rounded-md bg-card shadow-panel">
				{selectedCredential ? (
					<DetailPanel
						credential={selectedCredential}
						onEdit={() => setEditOpen(true)}
						onDelete={() => setDeleteOpen(true)}
						listOpen={listOpen}
						onToggleList={() => setListOpen((open) => !open)}
						canEdit={backend === 'credentials'}
						onSaveModels={(models) => persistModels(selectedCredential.id, models)}
					/>
				) : (
					<div className="flex h-full flex-col">
						<div className="shrink-0 px-[18px] pt-3">
							<ListToggle
								open={listOpen}
								onToggle={() => setListOpen((open) => !open)}
							/>
						</div>
						<div className="flex flex-1 items-center justify-center">
							<Empty className="border-none">
								<EmptyHeader>
									<EmptyTitle>{t('credential.selectHint')}</EmptyTitle>
									<EmptyDescription>
										{t('credential.selectHintDescription')}
									</EmptyDescription>
								</EmptyHeader>
							</Empty>
						</div>
					</div>
				)}
			</main>

			<CreateCredentialDialog
				open={createOpen}
				onOpenChange={setCreateOpen}
				defaultType={createDefaultType}
				onCreate={handleCreate}
				onCreated={(id) => {
					void load().then(() => setSelectedId(id));
				}}
			/>
			{selectedCredential ? (
				<>
					<EditCredentialDialog
						open={editOpen}
						onOpenChange={setEditOpen}
						credential={selectedCredential}
						onSave={handlePatch}
						onUpdated={() => void load()}
					/>
					<DeleteDialog
						open={deleteOpen}
						onOpenChange={setDeleteOpen}
						title={t('common.deleteTitle', {
							entity: t('credential.deleteEntity'),
							name: selectedCredential.label,
						})}
						description={t('common.deleteDescription')}
						onConfirm={handleDelete}
					/>
				</>
			) : null}
		</div>
	);
}
