import { cjk } from '@streamdown/cjk';
import type { Msg } from '@agentscope-ai/agentscope/message';
import { useMemo, useRef, useState } from 'react';

import {
	activeTurnId,
	buildConversationTurns,
	flattenOutlineMarkdown,
	tickOpacity,
	tickWidthPx,
	turnTickTop,
} from '@/chat/conversationTurns';
import { Markdown } from '@/components/markdown';
import { useMessageScroller, useMessageScrollerVisibility } from '@/components/ui/message-scroller';
import { useTranslation } from '@/i18n/useI18n';
import { cn } from '@/lib/utils';

const PREVIEW_MARKDOWN_PLUGINS = { cjk };
const TICK_SIZE = 10;
const TICK_GAP = 2;

export function ConversationOutline({ msgs }: { msgs: Msg[] }) {
	const { t } = useTranslation();
	const { scrollToMessage } = useMessageScroller();
	const { visibleMessageIds, currentAnchorId } = useMessageScrollerVisibility();
	const [hoverId, setHoverId] = useState<string | null>(null);
	const hideTimer = useRef(0);
	const turns = useMemo(() => buildConversationTurns(msgs), [msgs]);
	const currentId = activeTurnId(turns, visibleMessageIds, currentAnchorId);
	const focusId = hoverId ?? currentId;
	const focusIndex = Math.max(
		0,
		turns.findIndex((turn) => turn.id === focusId),
	);
	const previewTurn = hoverId ? turns.find((turn) => turn.id === hoverId) ?? null : null;
	const previewIndex = previewTurn
		? turns.findIndex((turn) => turn.id === previewTurn.id)
		: -1;

	if (turns.length === 0) return null;

	const showPreview = (id: string) => {
		window.clearTimeout(hideTimer.current);
		setHoverId(id);
	};
	const hidePreview = () => {
		window.clearTimeout(hideTimer.current);
		hideTimer.current = window.setTimeout(() => setHoverId(null), 120);
	};

	const jumpTo = (id: string) => {
		scrollToMessage(id, { align: 'start', behavior: 'smooth' });
		setHoverId(null);
	};

	return (
		<nav
			aria-label={t('chat.outline.title')}
			className="pointer-events-none absolute inset-y-0 left-0 z-20 hidden w-96 flex-col justify-center md:flex"
		>
			<div className="relative max-h-full w-full py-6">
				<div
					className="relative flex w-full flex-col items-start px-2"
					style={{ gap: TICK_GAP }}
				>
					{turns.map((turn, index) => {
						const distance = Math.abs(index - focusIndex);
						const active = turn.id === currentId;
						const hovered = turn.id === hoverId;
						return (
							<div
								key={turn.id}
								className="relative flex h-2.5 w-8 items-center justify-start"
							>
								<button
									type="button"
									title={turn.title}
									aria-label={t('chat.outline.jump', { index: index + 1, title: turn.title })}
									aria-current={active ? 'true' : undefined}
									onMouseEnter={() => showPreview(turn.id)}
									onMouseLeave={hidePreview}
									onFocus={() => showPreview(turn.id)}
									onBlur={hidePreview}
									onClick={() => jumpTo(turn.id)}
									className="pointer-events-auto relative z-10 flex h-2.5 w-8 items-center justify-start"
								>
									<span
										className={cn(
											'block rounded-full bg-gradient-to-r from-foreground via-foreground to-foreground/40 transition-[width,height,opacity] duration-300 ease-out',
											!hovered && !active && 'from-muted-foreground via-muted-foreground/80 to-muted-foreground/50',
										)}
										style={{
											width: tickWidthPx(distance),
											height: hovered || active ? 2 : 1,
											opacity: tickOpacity(distance),
										}}
									/>
								</button>
							</div>
						);
					})}
					{previewTurn ? (
						<div
							role="button"
							tabIndex={0}
							onMouseEnter={() => showPreview(previewTurn.id)}
							onMouseLeave={hidePreview}
							onClick={() => jumpTo(previewTurn.id)}
							onKeyDown={(event) => {
								if (event.key === 'Enter' || event.key === ' ') {
									event.preventDefault();
									jumpTo(previewTurn.id);
								}
							}}
							style={{ top: turnTickTop(previewIndex, TICK_SIZE, TICK_GAP) }}
							className="pointer-events-auto absolute top-0 left-8 z-30 w-72 -translate-y-1/2 cursor-pointer rounded-xl border border-border/60 bg-popover/90 p-3 text-left shadow-lg backdrop-blur-md"
						>
							<p className="text-[11px] font-medium tracking-wide text-muted-foreground">
								{t('chat.outline.title')}
							</p>
							<p className="mt-1 line-clamp-1 text-sm font-medium text-foreground">
								{previewTurn.title}
							</p>
							{previewTurn.overview ? (
								<Markdown
									plugins={PREVIEW_MARKDOWN_PLUGINS}
									className="outline-preview mt-1 text-xs leading-5 text-muted-foreground"
								>
									{flattenOutlineMarkdown(previewTurn.overview)}
								</Markdown>
							) : (
								<p className="mt-1 line-clamp-3 text-xs leading-5 text-muted-foreground">
									{t('chat.outline.emptyReply')}
								</p>
							)}
						</div>
					) : null}
				</div>
			</div>
		</nav>
	);
}
