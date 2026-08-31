import type { ToolCallBlock } from '@agentscope-ai/agentscope/message';
import { Alert, Button, Card, Collapse } from 'antd';
import { useState, type ReactNode } from 'react';

import { getDisplayName } from './tool-renderers';
import { useTranslation } from '@/i18n/useI18n';

/**
 * Read-only wait card for tool_call `submitted` state.
 * Java Service has no external-continue protocol; actions are optional
 * (history gallery may omit them).
 */
export function ExternalExecutionCard({
	toolCalls,
	onContinue,
	onStop,
}: {
	toolCalls: ToolCallBlock[];
	onContinue?: (toolCalls: ToolCallBlock[]) => Promise<void>;
	onStop?: () => void;
}) {
	const { t } = useTranslation();
	const [busy, setBusy] = useState(false);
	if (toolCalls.length === 0) return null;
	const interactive = Boolean(onContinue);

	return (
		<Alert
			type="warning"
			showIcon
			className="w-full"
			message={t('reply.externalTitle')}
			description={
				<div className="flex flex-col gap-2">
					<p>{t('reply.externalHint')}</p>
					<Collapse
						size="small"
						items={toolCalls.map((call) => ({
							key: call.id,
							label: getDisplayName(call, t),
							children: (
								<pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all text-xs">
									{typeof call.input === 'string'
										? call.input
										: JSON.stringify(call.input, null, 2)}
								</pre>
							),
						}))}
					/>
					{interactive ? (
						<div className="flex flex-wrap gap-2">
							<Button
								type="primary"
								loading={busy}
								onClick={async () => {
									if (!onContinue) return;
									setBusy(true);
									try {
										await onContinue(toolCalls);
									} catch {
										setBusy(false);
									}
								}}
							>
								{t('reply.externalContinue')}
							</Button>
							<Button disabled={busy} onClick={() => onStop?.()}>
								{t('reply.externalStop')}
							</Button>
						</div>
					) : null}
				</div>
			}
		/>
	);
}

export function PermissionWaitCard({ children }: { children: ReactNode }) {
	return (
		<Card size="small" className="w-full" styles={{ body: { padding: 12 } }}>
			{children}
		</Card>
	);
}
