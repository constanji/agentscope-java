import { CircleAlert, Loader2, PlusCircle } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { CredentialCreateRequest } from '@web/api';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select';
import { useTranslation } from '@/i18n/useI18n';
import { formatApiErrorForAlert } from '@/lib/api-error';

import { PROVIDERS, providerById, type ProviderPreset } from './providers';

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	defaultType?: string;
	onCreate: (body: CredentialCreateRequest) => Promise<{ id: string }>;
	onCreated?: (id: string) => void;
}

function fieldsFor(provider: ProviderPreset) {
	return {
		name: '',
		secret: '',
		baseUrl: provider.defaultBaseUrl ?? '',
	};
}

export function CreateCredentialDialog({
	open,
	onOpenChange,
	defaultType,
	onCreate,
	onCreated,
}: Props) {
	const { t } = useTranslation();
	const [providerId, setProviderId] = useState(PROVIDERS[0].id);
	const [values, setValues] = useState(fieldsFor(PROVIDERS[0]));
	const [submitting, setSubmitting] = useState(false);
	const [errorMsg, setErrorMsg] = useState('');

	useEffect(() => {
		if (!open) {
			setErrorMsg('');
			return;
		}
		const matched =
			providerById(defaultType ?? '') ??
			PROVIDERS.find((p) => p.typeConst === defaultType) ??
			PROVIDERS[0];
		setProviderId(matched.id);
		setValues(fieldsFor(matched));
		setErrorMsg('');
	}, [open, defaultType]);

	const provider = providerById(providerId) ?? PROVIDERS[0];

	const handleTypeChange = (id: string) => {
		const next = providerById(id) ?? PROVIDERS[0];
		setProviderId(next.id);
		setValues(fieldsFor(next));
		setErrorMsg('');
	};

	const handleSubmit = async () => {
		if (provider.requiresSecret && !values.secret.trim()) {
			setErrorMsg(t('dialog-credential-create.errors.required'));
			return;
		}
		if (provider.showBaseUrl && provider.apiType === 'openai_compatible' && !values.baseUrl.trim()) {
			setErrorMsg(t('dialog-credential-create.errors.required'));
			return;
		}
		setErrorMsg('');
		setSubmitting(true);
		try {
			const created = await onCreate({
				type: provider.apiType,
				label: values.name.trim() || provider.title,
				secret: values.secret.trim() || 'ollama',
				baseUrl:
					values.baseUrl.trim() ||
					provider.defaultBaseUrl ||
					undefined,
			});
			onOpenChange(false);
			onCreated?.(created.id);
		} catch (e) {
			setErrorMsg(formatApiErrorForAlert(e));
		} finally {
			setSubmitting(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="!w-[500px] !max-w-[500px]">
				<form
					className="contents"
					onSubmit={(e) => {
						e.preventDefault();
						void handleSubmit();
					}}
				>
					<DialogHeader>
						<DialogTitle>{t('dialog-credential-create.title')}</DialogTitle>
						<DialogDescription>
							{t('dialog-credential-create.description')}
						</DialogDescription>
					</DialogHeader>
					<FieldGroup>
						<Field>
							<FieldLabel>{t('dialog-credential-create.selectType')}</FieldLabel>
							<Select value={providerId} onValueChange={handleTypeChange}>
								<SelectTrigger>
									<SelectValue
										placeholder={t('dialog-credential-create.selectTypePlaceholder')}
									/>
								</SelectTrigger>
								<SelectContent>
									{PROVIDERS.map((p) => (
										<SelectItem key={p.id} value={p.id}>
											{p.title}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</Field>
						<Field>
							<FieldLabel htmlFor="cred-name">Name</FieldLabel>
							<Input
								id="cred-name"
								value={values.name}
								onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))}
								placeholder={provider.namePlaceholder}
							/>
						</Field>
						{provider.requiresSecret ? (
							<Field>
								<FieldLabel htmlFor="cred-secret">
									Api Key
									<span className="ml-0.5 text-destructive">*</span>
								</FieldLabel>
								<Input
									id="cred-secret"
									type="password"
									value={values.secret}
									onChange={(e) =>
										setValues((v) => ({ ...v, secret: e.target.value }))
									}
									placeholder={provider.secretPlaceholder}
								/>
							</Field>
						) : null}
						{provider.showBaseUrl ? (
							<Field>
								<FieldLabel htmlFor="cred-base">{provider.baseUrlTitle}</FieldLabel>
								<Input
									id="cred-base"
									value={values.baseUrl}
									onChange={(e) =>
										setValues((v) => ({ ...v, baseUrl: e.target.value }))
									}
									placeholder={provider.defaultBaseUrl}
								/>
							</Field>
						) : null}
					</FieldGroup>
					{errorMsg ? (
						<Alert variant="destructive">
							<CircleAlert />
							<AlertDescription className="whitespace-pre-wrap">
								{errorMsg}
							</AlertDescription>
						</Alert>
					) : null}
					<DialogFooter>
						<Button
							type="button"
							variant="ghost"
							onClick={() => onOpenChange(false)}
							disabled={submitting}
						>
							<CircleAlert className="size-3.5" />
							{t('common.cancel')}
						</Button>
						<Button type="submit" disabled={submitting}>
							{submitting ? (
								<Loader2 className="size-3.5 animate-spin" />
							) : (
								<PlusCircle className="size-3.5" />
							)}
							{submitting ? t('common.creating') : t('common.create')}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
