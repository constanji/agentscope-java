import type { ToolCallBlock } from '@agentscope-ai/agentscope/message';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import { getDisplayName, renderConfirmBody } from './tool-renderers';
import { Spinner } from '@/components/ui/spinner.tsx';
import { useTranslation } from '@/i18n/useI18n';
import { cn } from '@/lib/utils';

type SelectOption = 'yes' | 'yes_with_rule' | 'no';

const OPTIONS_WITH_SUGGESTED_RULES: SelectOption[] = ['yes', 'yes_with_rule', 'no'];
const OPTIONS_WITHOUT_SUGGESTED_RULES: SelectOption[] = ['yes', 'no'];

function TermHint({ children }: { children: ReactNode }) {
	return <span className="text-amber-400/90">[{children}]</span>;
}

function TermOption({
	index,
	active,
	busy,
	disabled,
	onHover,
	onClick,
	children,
}: {
	index: number;
	active: boolean;
	busy: boolean;
	disabled: boolean;
	onHover: () => void;
	onClick: () => void;
	children: ReactNode;
}) {
	return (
		<button
			type="button"
			disabled={disabled}
			onMouseEnter={onHover}
			onClick={(event) => {
				event.preventDefault();
				event.stopPropagation();
				onClick();
			}}
			className={cn(
				'flex w-full items-start gap-1.5 rounded-sm px-1.5 py-0.5 text-left transition-colors',
				active ? 'bg-white/6 text-emerald-300' : 'text-zinc-400 hover:text-zinc-200',
			)}
		>
			<span className="w-3 shrink-0 text-emerald-400">
				{busy && active ? <Spinner className="mt-0.5 size-3" /> : active ? '>' : ' '}
			</span>
			<span className="min-w-0 flex-1 whitespace-normal break-words">
				<span className="text-zinc-500">{index}.</span> {children}
			</span>
		</button>
	);
}

export function ConfirmCard({
	toolCall,
	onUserConfirm,
}: {
	toolCall: ToolCallBlock;
	onUserConfirm: (confirm: boolean, rules?: ToolCallBlock['suggested_rules']) => Promise<void>;
}) {
	const { t } = useTranslation();
	const hasSuggestedRules = !!toolCall.suggested_rules?.length;
	const options = hasSuggestedRules
		? OPTIONS_WITH_SUGGESTED_RULES
		: OPTIONS_WITHOUT_SUGGESTED_RULES;
	const [selected, setSelected] = useState<SelectOption>('yes');
	const [hasConfirmed, setHasConfirmed] = useState(false);
	const submittingRef = useRef(false);
	const toolName = getDisplayName(toolCall, t);

	const handleConfirm = useCallback(
		async (confirm: boolean, rules?: ToolCallBlock['suggested_rules']) => {
			if (submittingRef.current) return;
			submittingRef.current = true;
			setHasConfirmed(true);
			try {
				await onUserConfirm(confirm, rules);
			} catch {
				submittingRef.current = false;
				setHasConfirmed(false);
			}
		},
		[onUserConfirm],
	);

	const submitSelected = useCallback(async () => {
		if (selected === 'yes_with_rule') {
			await handleConfirm(true, [toolCall.suggested_rules![0]]);
			return;
		}
		await handleConfirm(selected === 'yes');
	}, [handleConfirm, selected, toolCall.suggested_rules]);

	useEffect(() => {
		const handleKeyDown = async (event: KeyboardEvent) => {
			const currentIndex = options.indexOf(selected);
			if (event.key === 'ArrowUp') {
				event.preventDefault();
				setSelected(options[(currentIndex - 1 + options.length) % options.length]);
				return;
			}
			if (event.key === 'ArrowDown') {
				event.preventDefault();
				setSelected(options[(currentIndex + 1) % options.length]);
				return;
			}
			if (event.key === 'Enter') {
				event.preventDefault();
				await submitSelected();
				return;
			}
			if (event.key === 'Escape') {
				event.preventDefault();
				await handleConfirm(false);
				return;
			}
			const numeric = Number(event.key);
			if (numeric >= 1 && numeric <= options.length) {
				event.preventDefault();
				const next = options[numeric - 1];
				setSelected(next);
				if (next === 'yes_with_rule') {
					await handleConfirm(true, [toolCall.suggested_rules![0]]);
				} else {
					await handleConfirm(next === 'yes');
				}
			}
		};

		window.addEventListener('keydown', handleKeyDown);
		return () => window.removeEventListener('keydown', handleKeyDown);
	}, [handleConfirm, options, selected, submitSelected, toolCall.suggested_rules]);

	return (
		<div className="w-full overflow-hidden rounded-md border border-white/10 bg-[#0c0e12] font-mono text-[13px] leading-5 text-zinc-200 shadow-[0_8px_24px_rgba(0,0,0,0.28)]">
			<div className="flex items-center gap-2 border-b border-white/10 px-3 py-1.5 text-[11px] tracking-wide text-zinc-500">
				<span className="flex items-center gap-1" aria-hidden>
					<span className="size-2 rounded-full bg-white/20" />
					<span className="size-2 rounded-full bg-white/12" />
					<span className="size-2 rounded-full bg-white/12" />
				</span>
				<span className="min-w-0 flex-1 truncate">{t('chat.confirmToolCall')}</span>
				<span className="shrink-0 text-emerald-400/90">{toolName}</span>
			</div>

			<div className="space-y-2 px-3 py-2.5">
				<div className="max-h-40 overflow-auto rounded-sm bg-black/40 px-2.5 py-2 text-zinc-200 scrollbar-thin [&_.text-muted-foreground]:text-zinc-500 [&_.text-secondary-foreground]:text-zinc-200">
					{renderConfirmBody(toolCall, t)}
				</div>

				<div>
					<div className="mb-1 text-zinc-500">
						<span className="text-emerald-500">?</span> {t('chat.confirmToolCall')}
					</div>
					<div className="flex flex-col gap-px">
						<TermOption
							index={1}
							active={selected === 'yes'}
							busy={hasConfirmed}
							disabled={hasConfirmed}
							onHover={() => setSelected('yes')}
							onClick={() => void handleConfirm(true)}
						>
							{t('common.yes')}
							{selected === 'yes' ? (
								<>
									{' '}
									<TermHint>enter</TermHint>
								</>
							) : null}
						</TermOption>
						{hasSuggestedRules ? (
							<TermOption
								index={2}
								active={selected === 'yes_with_rule'}
								busy={hasConfirmed}
								disabled={hasConfirmed}
								onHover={() => setSelected('yes_with_rule')}
								onClick={() => void handleConfirm(true, [toolCall.suggested_rules![0]])}
							>
								{t('confirmCard.yesWithRule', {
									toolName: toolCall.suggested_rules![0].tool_name,
									ruleContent: toolCall.suggested_rules![0].rule_content,
								})}
								{selected === 'yes_with_rule' ? (
									<>
										{' '}
										<TermHint>enter</TermHint>
									</>
								) : null}
							</TermOption>
						) : null}
						<TermOption
							index={hasSuggestedRules ? 3 : 2}
							active={selected === 'no'}
							busy={hasConfirmed}
							disabled={hasConfirmed}
							onHover={() => setSelected('no')}
							onClick={() => void handleConfirm(false)}
						>
							{t('common.no')}
							{selected === 'no' ? (
								<>
									{' '}
									<TermHint>esc</TermHint>
								</>
							) : null}
						</TermOption>
					</div>
				</div>
			</div>
		</div>
	);
}
