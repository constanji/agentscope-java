import { CircleAlert, Loader2, Save } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { CredentialPatchRequest, CredentialSummary } from '@web/api';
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
import { useTranslation } from '@/i18n/useI18n';
import { formatApiErrorForAlert } from '@/lib/api-error';

import { displayBaseUrl, inferProvider } from './providers';

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	credential: CredentialSummary;
	onSave: (id: string, body: CredentialPatchRequest) => Promise<void>;
	onUpdated?: () => void;
}

export function EditCredentialDialog({
	open,
	onOpenChange,
	credential,
	onSave,
	onUpdated,
}: Props) {
	const { t } = useTranslation();
	const provider = inferProvider(credential.type, credential.baseUrl);
	const [name, setName] = useState(credential.label);
	const [baseUrl, setBaseUrl] = useState(displayBaseUrl(provider, credential.baseUrl));
	const [secret, setSecret] = useState('');
	const [submitting, setSubmitting] = useState(false);
	const [errorMsg, setErrorMsg] = useState('');

	useEffect(() => {
		if (!open) return;
		setName(credential.label);
		setBaseUrl(displayBaseUrl(provider, credential.baseUrl));
		setSecret('');
		setErrorMsg('');
	}, [open, credential, provider]);

	const handleSubmit = async () => {
		if (!name.trim()) {
			setErrorMsg(t('dialog-credential-create.errors.required'));
			return;
		}
		setErrorMsg('');
		setSubmitting(true);
		try {
			await onSave(credential.id, {
				label: name.trim(),
				baseUrl: provider.showBaseUrl ? baseUrl.trim() || null : undefined,
				...(secret.trim() ? { secret: secret.trim() } : {}),
			});
			onOpenChange(false);
			onUpdated?.();
		} catch (e) {
			setErrorMsg(formatApiErrorForAlert(e));
		} finally {
			setSubmitting(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="!w-[500px] !max-w-[500px]">
				<DialogHeader>
					<DialogTitle>{t('dialog-credential-edit.title')}</DialogTitle>
					<DialogDescription>{t('dialog-credential-edit.description')}</DialogDescription>
				</DialogHeader>
				<FieldGroup>
					<Field>
						<FieldLabel htmlFor="edit-cred-name">Name</FieldLabel>
						<Input
							id="edit-cred-name"
							value={name}
							onChange={(e) => setName(e.target.value)}
							placeholder={provider.namePlaceholder}
						/>
					</Field>
					{provider.requiresSecret ? (
						<Field>
							<FieldLabel htmlFor="edit-cred-secret">Api Key</FieldLabel>
							<Input
								id="edit-cred-secret"
								type="password"
								value={secret}
								onChange={(e) => setSecret(e.target.value)}
								placeholder={provider.secretPlaceholder}
							/>
						</Field>
					) : null}
					{provider.showBaseUrl ? (
						<Field>
							<FieldLabel htmlFor="edit-cred-base">{provider.baseUrlTitle}</FieldLabel>
							<Input
								id="edit-cred-base"
								value={baseUrl}
								onChange={(e) => setBaseUrl(e.target.value)}
								placeholder={provider.defaultBaseUrl}
							/>
						</Field>
					) : null}
				</FieldGroup>
				{errorMsg ? (
					<Alert variant="destructive">
						<CircleAlert />
						<AlertDescription className="whitespace-pre-wrap">{errorMsg}</AlertDescription>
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
					<Button onClick={() => void handleSubmit()} disabled={submitting}>
						{submitting ? (
							<Loader2 className="size-3.5 animate-spin" />
						) : (
							<Save className="size-3.5" />
						)}
						{submitting ? t('common.saving') : t('common.save')}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
