import type { ContentBlock } from '@agentscope-ai/agentscope/message';
import type { Msg } from '@agentscope-ai/agentscope/message';
import type { ReactNode } from 'react';

import type { SkillSuggestion } from './TextInput';
import type { ReplyPhase, StreamConnectionState } from '@/chat/replyVisualState';

export type ChatContentComposerProps = {
	onSend: (content: ContentBlock[]) => void | Promise<void>;
	autoComplete?: (input: string) => string | null;
	disabled: boolean;
	phase: ReplyPhase;
	onInterrupt?: () => void;
	skillSuggestions?: SkillSuggestion[];
	attachmentsLocked?: boolean;
	skillsDeferToPhaseB?: boolean;
	allowedInputTypes: string[];
	fileProcessor: (file: File) => Promise<ContentBlock | null>;
	footerSlot?: ReactNode;
	connectionState?: StreamConnectionState;
	reconnectCount?: number;
	lastEventType?: string | null;
	modelName?: string | null;
	runningMessage?: Msg | null;
	statusVisible?: boolean;
	className?: string;
};
