import type { ContentBlock, Msg, ToolCallBlock } from '@agentscope-ai/agentscope/message';
import { ArrowDownIcon } from 'lucide-react';
import React, { useEffect, useState } from 'react';

import { ChatComposer } from './ChatComposer';
import { ConversationOutline } from './ConversationOutline';
import { EmptySessionPrompts, MessageTimeline } from './MessageTimeline';
import type { TextInputRef, SkillSuggestion } from '@/components/chat/TextInput.tsx';
import {
	MessageScroller,
	MessageScrollerButton,
	MessageScrollerContent,
	MessageScrollerProvider,
	MessageScrollerViewport,
} from '@/components/ui/message-scroller.tsx';
import { Skeleton } from '@/components/ui/skeleton';
import { MessageActivity } from '@/components/chat/MessageActivity.tsx';
import { useClientSettings } from '@/hooks/useClientSettings';
import type { ReplyPhase, StreamConnectionState } from '@/hooks/useMessages';
import { useTranslation } from '@/i18n/useI18n';
import { cn } from '@/lib/utils';

/** How long a load may run before it is worth showing a spinner. */
const SPINNER_DELAY_MS = 150;

function NewOutputHint() {
	const { t } = useTranslation();
	return (
		<MessageScrollerButton
			direction="end"
			variant="secondary"
			size="sm"
			className="h-8 gap-1.5 rounded-full border px-3 shadow-md"
		>
			<ArrowDownIcon className="size-3.5" />
			{t('chat.newOutput')}
		</MessageScrollerButton>
	);
}

interface ChatContentProps {
	msgs: Msg[];
	loading?: boolean;
	phase: ReplyPhase;
	connectionState?: StreamConnectionState;
	reconnectCount?: number;
	lastEventType?: string | null;
	modelName?: string | null;
	disabled: boolean;
	onSend: (content: ContentBlock[]) => void | Promise<void>;
	onUserConfirm: (
		toolCall: ToolCallBlock,
		confirm: boolean,
		replyId: string,
		rules?: ToolCallBlock['suggested_rules'],
	) => Promise<void>;
	onRetry?: (message?: Msg) => void;
	agentName?: string | null;
	autoComplete?: (input: string) => string | null;
	className?: string;
	onInterrupt?: () => void;
	footerSlot?: React.ReactNode;
	allowedInputTypes?: string[];
	fileProcessor?: (file: File) => Promise<ContentBlock | null>;
	agentId: string | null;
	sessionId: string | null;
	/** Reserved for Phase B workspace chrome. */
	showWorkspaceChrome?: boolean;
	skillSuggestions?: SkillSuggestion[];
	attachmentsLocked?: boolean;
	skillsDeferToPhaseB?: boolean;
}

const ChatContentComponent: React.FC<ChatContentProps> = ({
	msgs,
	loading = false,
	phase,
	connectionState = 'connected',
	reconnectCount = 0,
	lastEventType,
	modelName,
	disabled,
	onSend,
	onUserConfirm,
	onRetry,
	agentName,
	autoComplete,
	className,
	onInterrupt,
	footerSlot,
	allowedInputTypes = [],
	fileProcessor = async () => null,
	skillSuggestions = [],
	attachmentsLocked = false,
	skillsDeferToPhaseB = false,
}) => {
	const { settings } = useClientSettings();
	const inputRef = React.useRef<TextInputRef>(null);
	const isEmpty = !loading && msgs.length === 0;
	const hasRunningAssistant = msgs.some(
		(message) => message.role === 'assistant' && !message.finished_at,
	);
	const runningMessage =
		msgs.find((message) => message.role === 'assistant' && !message.finished_at) ?? null;

	const [showSpinner, setShowSpinner] = useState(false);
	useEffect(() => {
		if (!loading) {
			setShowSpinner(false);
			return;
		}
		const timer = setTimeout(() => setShowSpinner(true), SPINNER_DELAY_MS);
		return () => clearTimeout(timer);
	}, [loading]);

	const composer = (
		<div className="relative w-full">
			{footerSlot ? <div className="mb-2 w-full">{footerSlot}</div> : null}
			<ChatComposer
				ref={inputRef}
				onSend={onSend}
				disabled={disabled}
				autoComplete={autoComplete}
				allowedInputTypes={allowedInputTypes}
				fileProcessor={fileProcessor}
				phase={phase}
				onInterrupt={onInterrupt}
				skillSuggestions={skillSuggestions}
				attachmentsLocked={attachmentsLocked}
				skillsDeferToPhaseB={skillsDeferToPhaseB}
				connectionState={connectionState}
				reconnectCount={reconnectCount}
				lastEventType={lastEventType}
				modelName={modelName}
				runningMessage={runningMessage}
				statusVisible={phase !== 'idle' && !hasRunningAssistant && !isEmpty}
			/>
		</div>
	);

	return (
		<div
			className={cn(
				'flex h-full w-full flex-col items-center transition-[max-width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]',
				isEmpty
					? 'max-w-[48rem] justify-start gap-6 overflow-y-auto overscroll-contain no-scrollbar pt-6 md:pt-8'
					: 'max-w-6xl gap-4 px-2',
				className,
			)}
		>
			{loading ? (
				<div className="flex min-h-0 w-full flex-1 flex-col justify-between gap-4">
					<div className="mx-auto flex w-full flex-1 flex-col justify-end px-2 pb-4">
						{showSpinner ? (
							<>
								<MessageActivity phase="streaming" loading />
								<div className="space-y-3 rounded-lg border border-border/60 bg-card/60 p-4">
									<Skeleton className="h-4 w-32" />
									<Skeleton className="h-3 w-full" />
									<Skeleton className="h-3 w-3/4" />
								</div>
							</>
						) : null}
					</div>
					<div className="w-full">{composer}</div>
				</div>
			) : isEmpty ? (
				<EmptySessionPrompts
					onPick={(prompt) => inputRef.current?.setValue(prompt)}
					composer={composer}
				/>
			) : (
				<>
					<div className="relative flex min-h-0 w-full flex-1 flex-col">
						<MessageScrollerProvider
							autoScroll={settings.autoScrollOnSend}
							defaultScrollPosition={'end'}
						>
							<MessageScroller>
								<MessageScrollerViewport className="pl-8 md:pl-12">
									<MessageScrollerContent>
										<MessageTimeline
											msgs={msgs}
											agentName={agentName}
											phase={phase}
											connectionState={connectionState}
											reconnectCount={reconnectCount}
											lastEventType={lastEventType}
											modelName={modelName}
											onUserConfirm={onUserConfirm}
											onInterrupt={onInterrupt}
											onRetry={onRetry}
											onSend={onSend}
										/>
									</MessageScrollerContent>
								</MessageScrollerViewport>
								<NewOutputHint />
							</MessageScroller>
							<ConversationOutline msgs={msgs} />
						</MessageScrollerProvider>
					</div>
					{composer}
				</>
			)}
		</div>
	);
};

export const ChatContent = React.memo(ChatContentComponent);
