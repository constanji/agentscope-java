import type { ContentBlock, TextBlock } from '@agentscope-ai/agentscope/message';
import {
	Plus,
	Loader2,
	Square,
	type LucideIcon,
	XIcon,
	FileText,
	ArrowUp,
	ScrollText,
} from 'lucide-react';
import mime from 'mime';
import React, {
	useState,
	useRef,
	useMemo,
	useEffect,
	useLayoutEffect,
	useCallback,
	type ClipboardEvent,
	type DragEvent,
	type KeyboardEvent,
	useImperativeHandle,
	forwardRef,
} from 'react';
import { toast } from 'sonner';

import { Button } from '../ui/button';
import { Kbd } from '../ui/kbd';
import {
	attachmentPathsFromBlocks,
	composeUserMessageText,
} from '@/chat/composeUserMessage';
import {
	dataTransferHasFiles,
	fileMatchesAllowedTypes,
	filesFromDataTransfer,
	namedFile,
} from '@/chat/fileAttach';
import {
	Attachment,
	AttachmentAction,
	AttachmentActions,
	AttachmentContent,
	AttachmentDescription,
	AttachmentGroup,
	AttachmentMedia,
	AttachmentTitle,
} from '@/components/ui/attachment.tsx';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { ReplyPhase } from '@/hooks/useMessages';
import { useTranslation } from '@/i18n/useI18n.ts';
import { cn } from '@/lib/utils';

/**
 * Represents a file that has been selected and processed (or is being processed).
 */
interface ProcessedFile {
	/** Stable id so two clipboard shots named `image.png` do not collide. */
	id: string;
	/** Original file name for display */
	name: string;
	/** Processing status — `error` keeps the chip so the user can retry. */
	status: 'processing' | 'done' | 'error';
	/** The resulting ContentBlock after processing (available when status === 'done') */
	block: ContentBlock | null;
	/** Original File for retry after upload failure. */
	raw?: File;
	errorMessage?: string;
}

export type SkillSuggestion = {
	id: string;
	name: string;
	display_name?: string | null;
	description?: string;
};

interface TextInputProps {
	onSend: (blocks: ContentBlock[]) => void | Promise<void>;
	placeholder?: string;
	autoComplete?: (input: string) => string | null;
	disabled?: boolean;
	className?: string;
	/**
	 * Controls which file types the file picker accepts.
	 * Uses standard MIME types and file extensions, e.g.:
	 *   - Images:    "image/*" or "image/jpeg", "image/png"
	 *   - Audio:     "audio/*" or "audio/mpeg", "audio/wav"
	 *   - Video:     "video/*"
	 *   - Plain text:"text/plain"
	 *   - PDF:       "application/pdf"
	 *   - Word:      ".doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
	 *   - Excel:     ".xls,.xlsx,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
	 *
	 * When undefined → no restriction (all files allowed).
	 * When empty array [] → attachment button is disabled (model accepts no files).
	 */
	allowedInputTypes?: string[];
	/**
	 * Called immediately when a file is selected (at attach time, NOT at send time).
	 * Should resolve to a ContentBlock to include in the message, or null to skip the file.
	 * Runs concurrently for all selected files; the UI shows a loading state per file while processing.
	 */
	fileProcessor: (file: File) => Promise<ContentBlock | null>;
	/**
	 * The current reply lifecycle phase from ``useMessages``. Drives the
	 * send / stop button in one shot:
	 *   - ``idle`` — Send (enabled when there is content to send)
	 *   - ``streaming`` — Stop (click to interrupt)
	 *   - ``interrupting`` — Stop (disabled while the interrupt is in flight)
	 */
	phase?: ReplyPhase;
	onInterrupt?: () => void;
	/**
	 * Content rendered directly above the input pill, inside the outer
	 * wrapper that {@link className} styles (e.g. the working directory
	 * and git status).
	 *
	 * The pill keeps all four of its corners, so the two only read as one
	 * surface if the caller gives that wrapper a background and a radius
	 * concentric with the pill's — outer radius = 28px + the wrapper's
	 * padding. Anything less and the pill's top corners cut into the
	 * header's edges.
	 */
	headerSlot?: React.ReactNode;
	/**
	 * Bound, user-invocable skills for the LibreChat-style ``$`` picker.
	 */
	skillSuggestions?: SkillSuggestion[];
	/**
	 * When true, keep attach button but block upload (legacy degrade).
	 * P2 unlocks attachments via agentWorkspaceApi multipart upload.
	 */
	attachmentsLocked?: boolean;
	/**
	 * @deprecated P2: skill chips compose into visible `payload.text` only.
	 * Kept optional for prop compat; no longer shows stage-B copy.
	 */
	skillsDeferToPhaseB?: boolean;
	/**
	 * Controls rendered at the bottom of the composer (workspace,
	 * permission). Kept inside the same surface as the textarea.
	 */
	footerSlot?: React.ReactNode;
}

export interface TextInputRef {
	focus: () => void;
	setValue: (value: string) => void;
}

const LINE_HEIGHT_PX = 23;
const TEXTAREA_PADDING_Y_PX = 12;
const MIN_HEIGHT_PX = LINE_HEIGHT_PX * 2 + TEXTAREA_PADDING_Y_PX * 2;
const MAX_HEIGHT_PX = LINE_HEIGHT_PX * 8 + TEXTAREA_PADDING_Y_PX * 2;

/**
 * A text input component with file attachment support and autocomplete functionality.
 *
 * @param root0 - The component props.
 * @param root0.onSend - Callback function to handle sending content blocks.
 * @param root0.placeholder - Placeholder text for the input field.
 * @param root0.autoComplete - Function to provide autocomplete suggestions.
 * @param root0.disabled - Whether the input is disabled.
 * @param root0.className - Additional CSS classes for styling.
 * @returns A TextInput component.
 */
export const TextInput = forwardRef<TextInputRef, TextInputProps>(
	(
		{
			onSend,
			placeholder,
			autoComplete,
			disabled = false,
			className,
			allowedInputTypes,
			fileProcessor,
			phase = 'idle',
			onInterrupt,
			headerSlot,
			footerSlot,
			skillSuggestions = [],
			attachmentsLocked = false,
			skillsDeferToPhaseB: _skillsDeferToPhaseB = false,
		},
		ref,
	) => {
		const { t } = useTranslation();
		const defaultPlaceholder = placeholder || t('chat.inputPlaceholder');
		const [value, setValue] = useState('');
		const [files, setFiles] = useState<ProcessedFile[]>([]);
		const [isFocused, setIsFocused] = useState(false);
		const [pickedSkills, setPickedSkills] = useState<SkillSuggestion[]>([]);
		const [skillHighlight, setSkillHighlight] = useState(0);
		const [dragOver, setDragOver] = useState(false);
		const textareaRef = useRef<HTMLTextAreaElement>(null);
		const fileInputRef = useRef<HTMLInputElement>(null);
		void _skillsDeferToPhaseB;

		// Derive the accept attribute for the hidden file input
		const acceptAttr =
			allowedInputTypes && allowedInputTypes.length > 0
				? allowedInputTypes.join(',')
				: undefined;

		const attachDisabled =
			disabled ||
			(!attachmentsLocked &&
				allowedInputTypes !== undefined &&
				allowedInputTypes.length === 0);

		// Whether any file is still being processed (block send until all done)
		const hasProcessing = files.some((f) => f.status === 'processing');
		const hasFailedUpload = files.some((f) => f.status === 'error');
		const hasSendableFiles = files.some((f) => f.status === 'done' && f.block);
		const hasContent =
			Boolean(value.trim()) || pickedSkills.length > 0 || hasSendableFiles;

		const processFile = useCallback(
			(id: string, file: File) => {
				setFiles((prev) =>
					prev.map((item) =>
						item.id === id
							? {
									...item,
									status: 'processing' as const,
									block: null,
									errorMessage: undefined,
									raw: file,
								}
							: item,
					),
				);
				fileProcessor(file)
					.then((block) => {
						setFiles((prev) =>
							prev.map((item) =>
								item.id === id
									? block
										? { ...item, status: 'done' as const, block, raw: file }
										: {
												...item,
												status: 'error' as const,
												block: null,
												raw: file,
												errorMessage: '上传失败',
											}
									: item,
							),
						);
						if (!block) toast.error('附件上传失败，可重试');
					})
					.catch((err: unknown) => {
						const message =
							err instanceof Error ? err.message : '附件上传失败，可重试';
						toast.error(message);
						setFiles((prev) =>
							prev.map((item) =>
								item.id === id
									? {
											...item,
											status: 'error' as const,
											block: null,
											raw: file,
											errorMessage: message,
										}
									: item,
							),
						);
					});
			},
			[fileProcessor],
		);

		useImperativeHandle(ref, () => ({
			focus: () => textareaRef.current?.focus(),
			setValue: (nextValue: string) => {
				setValue(nextValue);
				requestAnimationFrame(() => textareaRef.current?.focus());
			},
		}));

		// Grow the textarea with its content. The ``auto`` reset is what lets it
		// shrink again — ``scrollHeight`` never reports less than the current height.
		useLayoutEffect(() => {
			const textarea = textareaRef.current;
			if (!textarea) return;
			textarea.style.height = 'auto';
			textarea.style.height = `${Math.min(textarea.scrollHeight, MAX_HEIGHT_PX)}px`;
		}, [value]);

		// Calculate autocomplete suggestion using useMemo
		const suggestion = useMemo(() => {
			if (autoComplete && value && isFocused) {
				const result = autoComplete(value);
				// Only return the part after the cursor
				if (result && result.startsWith(value)) {
					return result.substring(value.length);
				}
				return result || '';
			}
			return '';
		}, [value, autoComplete, isFocused]);

		const dollarQuery = useMemo(() => {
			const match = value.match(/(^|\s)\$([a-zA-Z0-9-]*)$/);
			return match ? match[2].toLowerCase() : null;
		}, [value]);

		const skillMatches = useMemo(() => {
			if (dollarQuery === null || skillSuggestions.length === 0) return [];
			const picked = new Set(pickedSkills.map((skill) => skill.id));
			return skillSuggestions
				.filter((skill) => !picked.has(skill.id))
				.filter((skill) => {
					if (!dollarQuery) return true;
					const hay = `${skill.name} ${skill.display_name ?? ''} ${skill.description ?? ''}`.toLowerCase();
					return hay.includes(dollarQuery);
				})
				.slice(0, 8);
		}, [dollarQuery, pickedSkills, skillSuggestions]);

		useEffect(() => {
			setSkillHighlight(0);
		}, [dollarQuery]);

		const pickSkill = (skill: SkillSuggestion) => {
			setPickedSkills((prev) => (prev.some((item) => item.id === skill.id) ? prev : [...prev, skill]));
			setValue(value.replace(/(^|\s)\$[a-zA-Z0-9-]*$/, '$1').replace(/\s+$/, ' '));
			setSkillHighlight(0);
			requestAnimationFrame(() => textareaRef.current?.focus());
		};

		const enqueueFiles = useCallback(
			(incoming: File[]) => {
				if (attachmentsLocked) {
					toast.message('附件功能暂不可用');
					return;
				}
				if (incoming.length === 0) return;
				if (attachDisabled) {
					toast.error(t('textInput.attachNotSupported'));
					return;
				}

				const accepted: File[] = [];
				let rejected = 0;
				for (const raw of incoming) {
					const file = namedFile(raw);
					if (fileMatchesAllowedTypes(file, allowedInputTypes)) {
						accepted.push(file);
					} else {
						rejected += 1;
					}
				}
				if (rejected > 0) {
					toast.error(t('textInput.fileTypeNotAllowed'));
				}

				accepted.forEach((file) => {
					const id = crypto.randomUUID();
					setFiles((prev) => [
						...prev,
						{
							id,
							name: file.name || 'file',
							status: 'processing',
							block: null,
							raw: file,
						},
					]);
					processFile(id, file);
				});
			},
			[allowedInputTypes, attachDisabled, attachmentsLocked, processFile, t],
		);

		const handleSend = () => {
			if (!hasContent || disabled || hasProcessing || hasFailedUpload) return;

			const doneBlocks = files
				.filter((f) => f.status === 'done' && f.block)
				.map((f) => f.block as ContentBlock);
			const text = composeUserMessageText({
				userText: value,
				skillNames: pickedSkills.map((skill) => skill.name),
				attachmentPaths: attachmentPathsFromBlocks(doneBlocks),
			});
			if (!text.trim()) return;

			const textBlock: TextBlock = {
				id: crypto.randomUUID(),
				type: 'text',
				text,
				created_at: new Date().toISOString(),
				finished_at: new Date().toISOString(),
			};
			const blocks: ContentBlock[] = [textBlock];

			const previousValue = value;
			const previousFiles = files;
			const previousSkills = pickedSkills;
			setValue('');
			setFiles([]);
			setPickedSkills([]);
			void Promise.resolve(onSend?.(blocks)).catch(() => {
				setValue(previousValue);
				setFiles(previousFiles);
				setPickedSkills(previousSkills);
			});
		};

		const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
			if (skillMatches.length > 0) {
				if (e.key === 'ArrowDown') {
					e.preventDefault();
					setSkillHighlight((index) => (index + 1) % skillMatches.length);
					return;
				}
				if (e.key === 'ArrowUp') {
					e.preventDefault();
					setSkillHighlight((index) => (index - 1 + skillMatches.length) % skillMatches.length);
					return;
				}
				if (e.key === 'Enter' && !e.shiftKey) {
					e.preventDefault();
					pickSkill(skillMatches[skillHighlight] ?? skillMatches[0]);
					return;
				}
				if (e.key === 'Escape') {
					e.preventDefault();
					setValue(value.replace(/(^|\s)\$[a-zA-Z0-9-]*$/, '$1'));
					return;
				}
			}

			// Tab key to select autocomplete
			if (e.key === 'Tab' && suggestion) {
				e.preventDefault();
				setValue(value + suggestion);
				return;
			}

			// Enter to send message, Shift+Enter for new line
			if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
				e.preventDefault();
				handleSend();
			}
		};

		/**
		 * Send / stop button configuration derived from the current reply
		 * phase. One struct = one branch of rendering, so the JSX stays flat.
		 */
		const sendButton: {
			icon: LucideIcon;
			tooltip: string;
			disabled: boolean;
			onClick: (() => void) | undefined;
		} = (() => {
			if (phase === 'streaming') {
				return {
					icon: Square,
					tooltip: t('textInput.stop'),
					disabled: false,
					onClick: onInterrupt,
				};
			}
			if (phase === 'interrupting') {
				return {
					icon: Square,
					tooltip: t('textInput.stopping'),
					disabled: true,
					onClick: onInterrupt,
				};
			}
			return {
				icon: ArrowUp,
				tooltip: hasFailedUpload
					? '请先重试失败的附件上传'
					: t('textInput.send'),
				disabled: disabled || !hasContent || hasProcessing || hasFailedUpload,
				onClick: handleSend,
			};
		})();

		const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
			if (!e.target.files) return;
			enqueueFiles(Array.from(e.target.files));
			e.target.value = '';
		};

		const handlePaste = (e: ClipboardEvent<HTMLDivElement>) => {
			const pasted = filesFromDataTransfer(e.clipboardData);
			if (pasted.length === 0) return;
			e.preventDefault();
			enqueueFiles(pasted);
		};

		const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
			if (!dataTransferHasFiles(e.dataTransfer)) return;
			e.preventDefault();
			if (!attachDisabled) setDragOver(true);
		};

		const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
			if (!dataTransferHasFiles(e.dataTransfer)) return;
			e.preventDefault();
			e.dataTransfer.dropEffect = attachDisabled ? 'none' : 'copy';
		};

		const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
			if (!dataTransferHasFiles(e.dataTransfer)) return;
			const next = e.relatedTarget as Node | null;
			if (next && e.currentTarget.contains(next)) return;
			setDragOver(false);
		};

		const handleDrop = (e: DragEvent<HTMLDivElement>) => {
			if (!dataTransferHasFiles(e.dataTransfer)) return;
			e.preventDefault();
			setDragOver(false);
			enqueueFiles(filesFromDataTransfer(e.dataTransfer));
		};

		return (
			<div className={cn('flex w-full flex-col', className)}>
				{headerSlot}
				<div
					id="tour-chat-input"
					className={cn(
						'relative flex w-full flex-col rounded-lg bg-muted px-3 pb-2 pt-2 transition-colors focus-within:bg-muted/80',
						dragOver && 'bg-primary/10',
					)}
					data-tour="chat-input"
					onPasteCapture={handlePaste}
					onDragEnter={handleDragEnter}
					onDragOver={handleDragOver}
					onDragLeave={handleDragLeave}
					onDrop={handleDrop}
				>
					{dragOver ? (
						<div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-lg border-2 border-dashed border-primary text-sm font-medium text-primary">
							{t('textInput.dropToAttach')}
						</div>
					) : null}
					{pickedSkills.length > 0 && (
						<div className="mb-1 flex flex-wrap items-center gap-1 px-1 pt-1">
							{pickedSkills.map((skill) => (
								<span
									key={skill.id}
									className="inline-flex items-center gap-1 rounded-full bg-background px-2 py-0.5 text-xs"
								>
									<ScrollText className="size-3" />
									{skill.display_name || skill.name}
									<button
										type="button"
										className="text-muted-foreground hover:text-foreground"
										onClick={() =>
											setPickedSkills((prev) => prev.filter((item) => item.id !== skill.id))
										}
									>
										<XIcon className="size-3" />
									</button>
								</span>
							))}
						</div>
					)}
					{files.length > 0 && (
						<AttachmentGroup className="mt-1 w-full max-w-full px-1">
							{files.map((file) => {
								const source =
									file.block && file.block.type === 'data'
										? file.block.source
										: null;
								const isImage =
									source?.type === 'base64' &&
									source.media_type.startsWith('image/');
								const data =
									source?.type === 'base64'
										? `data:${source.media_type};base64,${source.data}`
										: undefined;

								return (
									<Attachment key={file.id}>
										<AttachmentMedia variant={isImage ? 'image' : 'icon'}>
											{file.status === 'processing' ? (
												<Loader2 className="size-3 shrink-0 animate-spin" />
											) : isImage && data ? (
												<img src={data} alt={file.name} />
											) : (
												<FileText className="size-3" />
											)}
										</AttachmentMedia>
										<AttachmentContent>
											<AttachmentTitle>{file.name}</AttachmentTitle>
											<AttachmentDescription>
												{file.status === 'processing'
													? t('common.uploading')
													: file.status === 'error'
														? file.errorMessage || '上传失败'
														: (
																mime.getExtension(
																	mime.getType(file.name) || 'bin',
																) || 'bin'
															).toUpperCase()}
											</AttachmentDescription>
										</AttachmentContent>
										<AttachmentActions>
											{file.status === 'error' && file.raw ? (
												<AttachmentAction
													onClick={() => processFile(file.id, file.raw!)}
													title="重试上传"
												>
													<ArrowUp className="rotate-0" />
												</AttachmentAction>
											) : null}
											<AttachmentAction
												onClick={() =>
													setFiles((prev) => prev.filter((item) => item.id !== file.id))
												}
											>
												<XIcon />
											</AttachmentAction>
										</AttachmentActions>
									</Attachment>
								);
							})}
						</AttachmentGroup>
					)}

					<div className="relative min-w-0">
						<textarea
							ref={textareaRef}
							value={value}
							onChange={(e) => setValue(e.target.value)}
							onKeyDown={handleKeyDown}
							onFocus={() => setIsFocused(true)}
							onBlur={() => setIsFocused(false)}
							placeholder={
								skillSuggestions.length
									? `${defaultPlaceholder} 输入 $ 选择技能`
									: defaultPlaceholder
							}
							disabled={disabled}
							rows={2}
							className="block w-full resize-none border-0 bg-transparent px-1 text-[15px] outline-none placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
							style={{
								minHeight: `${MIN_HEIGHT_PX}px`,
								maxHeight: `${MAX_HEIGHT_PX}px`,
								lineHeight: `${LINE_HEIGHT_PX}px`,
								paddingTop: `${TEXTAREA_PADDING_Y_PX}px`,
								paddingBottom: `${TEXTAREA_PADDING_Y_PX}px`,
								overflowY: 'auto',
							}}
							autoFocus={true}
						/>
						{suggestion && isFocused && (
							<div
								className="pointer-events-none absolute left-0 top-0 px-1 text-[15px]"
								style={{
									lineHeight: `${LINE_HEIGHT_PX}px`,
									paddingTop: `${TEXTAREA_PADDING_Y_PX}px`,
									paddingBottom: `${TEXTAREA_PADDING_Y_PX}px`,
									whiteSpace: 'pre-wrap',
									wordWrap: 'break-word',
								}}
							>
								<span className="invisible">{value}</span>
								<span className="text-muted-foreground">{suggestion}</span>
								<span className="ml-2 text-xs text-muted-foreground/60">
									<Kbd>Tab</Kbd> {t('textInput.toComplete')}
								</span>
							</div>
						)}
						{skillMatches.length > 0 ? (
							<div className="absolute bottom-full left-0 z-50 mb-1 w-full max-w-md overflow-hidden rounded-lg border bg-popover py-1 text-popover-foreground">
								{skillMatches.map((skill, index) => (
									<button
										key={skill.id}
										type="button"
										className={cn(
											'flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left text-sm',
											index === skillHighlight ? 'bg-muted' : '',
										)}
										onMouseDown={(event) => {
											event.preventDefault();
											pickSkill(skill);
										}}
									>
										<span className="font-medium">{skill.display_name || skill.name}</span>
										{skill.description ? (
											<span className="line-clamp-1 text-xs text-muted-foreground">
												{skill.description}
											</span>
										) : null}
									</button>
								))}
							</div>
						) : null}
					</div>

					<div className="flex items-center justify-between px-0.5">
						<Tooltip>
							<TooltipTrigger asChild>
								<Button
									type="button"
									variant="ghost"
									size="icon"
									onClick={() => {
										if (attachmentsLocked) {
											toast.message('附件功能暂不可用');
											return;
										}
										fileInputRef.current?.click();
									}}
									disabled={attachmentsLocked ? disabled : attachDisabled}
									className="size-8 shrink-0 rounded-full text-muted-foreground"
									aria-label={t('textInput.attach')}
								>
									<Plus className="size-4" />
								</Button>
							</TooltipTrigger>
							<TooltipContent>
								{attachmentsLocked
									? '附件功能暂不可用'
									: attachDisabled && allowedInputTypes?.length === 0
										? t('textInput.attachNotSupported')
										: t('textInput.attach')}
							</TooltipContent>
						</Tooltip>

						<Tooltip>
							<TooltipTrigger asChild>
								<Button
									type="button"
									onClick={sendButton.onClick}
									disabled={sendButton.disabled}
									size="icon"
									className={cn(
										'size-8 shrink-0 rounded-full',
										sendButton.disabled
											? 'bg-foreground/15 text-muted-foreground'
											: 'bg-foreground text-background hover:bg-foreground/90',
									)}
									aria-label={sendButton.tooltip}
								>
									<sendButton.icon className="size-4" />
								</Button>
							</TooltipTrigger>
							<TooltipContent>{sendButton.tooltip}</TooltipContent>
						</Tooltip>
						<input
							ref={fileInputRef}
							type="file"
							multiple
							accept={acceptAttr}
							onChange={handleFileSelect}
							className="hidden"
						/>
					</div>

					{footerSlot ? (
						<div className="mt-1 flex items-center justify-between gap-2 border-t border-border/50 px-0.5 pt-2">
							{footerSlot}
						</div>
					) : null}
				</div>
			</div>
		);
	},
);

TextInput.displayName = 'TextInput';
