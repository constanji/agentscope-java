import { Sender } from '@ant-design/x';
import { forwardRef } from 'react';

import { MessageActivity } from './MessageActivity';
import { TextInput, type TextInputRef } from './TextInput';
import type { ChatContentComposerProps } from './chatComposerTypes';
import { cn } from '@/lib/utils';

/**
 * Ant Design X `Sender` chrome around the existing `TextInput`, so `$`
 * skill picking, attachments, multiline Enter-to-send, and Stop stay
 * on the current composer implementation.
 */
export const ChatComposer = forwardRef<TextInputRef, ChatContentComposerProps>(
	function ChatComposer(
		{
			phase,
			connectionState,
			reconnectCount,
			lastEventType,
			modelName,
			runningMessage,
			statusVisible,
			onInterrupt,
			className,
			...inputProps
		},
		ref,
	) {
		return (
			<div className={cn('relative w-full', className)}>
				{statusVisible ? (
					<MessageActivity
						message={runningMessage}
						phase={phase}
						connectionState={connectionState}
						reconnectCount={reconnectCount}
						lastEventType={lastEventType}
						modelName={modelName}
					/>
				) : null}
				<Sender
					className="chat-sender w-full [&_.ant-sender]:rounded-lg"
					classNames={{ input: '!hidden', suffix: '!hidden' }}
					styles={{ content: { padding: 0, margin: 0 } }}
					loading={phase !== 'idle'}
					onCancel={onInterrupt}
					header={
						<TextInput
							ref={ref}
							className="w-full"
							phase={phase}
							onInterrupt={onInterrupt}
							{...inputProps}
						/>
					}
				/>
			</div>
		);
	},
);
