import type { ContentBlock } from '@agentscope-ai/agentscope/message';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { javaAgentApi, javaAgentSkillApi, agentWorkspaceApi, javaSessionApi } from '@web/api';
import { ChatContent } from '@/components/chat/ChatContent.tsx';
import { AgentSelect } from '@/components/select/AgentSelect';
import { workspacePathToPreviewUrl } from '@/chat/composeUserMessage';
import { useAgents } from '@/hooks/useAgents';
import { useMessages } from '@/hooks/useMessages';
import { useSessions } from '@/hooks/useSessions';
import { formatApiErrorForAlert } from '@/lib/api-error';
import { notifySessionsTouched } from '@/lib/sessionsSync';
import { DRAFT_SESSION_SEGMENT } from '@/pages/chat/draft';

interface ChatViewportProps {
	agentId: string | null;
	sessionId: string | null;
	/** Kept for route compat; Team UI not surfaced. */
	onTeamUpdated?: () => void;
}

/**
 * Chat shell: Agent switcher + timeline + composer.
 * Attachments upload via agentWorkspaceApi; `$` skills compose into visible text.
 */
export function ChatViewport({ agentId, sessionId }: ChatViewportProps) {
	const navigate = useNavigate();
	const { agents, javaAgents } = useAgents();
	const { sessions, refetch: refetchSessions, createJava } = useSessions(agentId);
	const agentName = useMemo(
		() => agents.find((item) => item.agent.id === agentId)?.displayName ?? null,
		[agentId, agents],
	);

	const pendingSendRef = useRef<{
		sessionId: string;
		content: ContentBlock[];
	} | null>(null);
	const creatingSessionRef = useRef(false);
	const [skillSuggestions, setSkillSuggestions] = useState<
		Array<{ id: string; name: string; display_name?: string; description?: string }>
	>([]);
	const [sessionArchived, setSessionArchived] = useState(false);

	const {
		msgs,
		loading: messagesLoading,
		phase,
		connectionState,
		reconnectCount,
		lastEventType,
		modelName,
		send: sendToSession,
		onUserConfirm,
		retry,
		interrupt,
	} = useMessages(agentId, sessionId);

	const view = sessions.find((v) => v.session.id === sessionId) ?? null;

	useEffect(() => {
		if (!sessionId) {
			setSessionArchived(false);
			return;
		}
		if (view) {
			setSessionArchived(
				Boolean(view.session.archivedAt) || view.session.status === 'archived',
			);
			return;
		}
		let cancelled = false;
		void javaSessionApi
			.get(sessionId)
			.then((s) => {
				if (!cancelled) {
					setSessionArchived(Boolean(s.archivedAt) || s.status === 'archived');
				}
			})
			.catch(() => {
				if (!cancelled) setSessionArchived(false);
			});
		return () => {
			cancelled = true;
		};
	}, [sessionId, view]);

	useEffect(() => {
		if (!sessionId) return;
		if (view) return;
		void refetchSessions();
	}, [sessionId, view, refetchSessions]);

	useEffect(() => {
		if (!agentId) {
			setSkillSuggestions([]);
			return;
		}
		let cancelled = false;
		void javaAgentSkillApi
			.list(agentId)
			.then((skills) => {
				if (cancelled) return;
				setSkillSuggestions(
					skills.map((s) => ({
						id: s.dirName || s.name,
						name: s.name,
						display_name: s.name,
						description: s.description ?? undefined,
					})),
				);
			})
			.catch(() => {
				if (!cancelled) setSkillSuggestions([]);
			});
		return () => {
			cancelled = true;
		};
	}, [agentId]);

	const fileProcessor = useCallback(
		async (file: File): Promise<ContentBlock | null> => {
			if (!agentId) {
				toast.error('请先选择 Agent 再上传附件');
				return null;
			}
			const safeName = (file.name || 'file').replace(/[/\\]/g, '_');
			const relativePath = `uploads/${Date.now()}-${safeName}`;
			await agentWorkspaceApi.upload(agentId, relativePath, file);
			const mediaType = file.type || 'application/octet-stream';
			return {
				id: crypto.randomUUID(),
				type: 'data',
				source: {
					type: 'url',
					url: workspacePathToPreviewUrl(relativePath),
					media_type: mediaType,
				},
				created_at: new Date().toISOString(),
			} as ContentBlock;
		},
		[agentId],
	);
	const send = useCallback(
		async (content: ContentBlock[]) => {
			if (agentId && sessionId) {
				await sendToSession(content);
				notifySessionsTouched(sessionId);
				return;
			}
			if (creatingSessionRef.current) return;
			creatingSessionRef.current = true;
			try {
				const currentAgentId = agentId ?? agents[0]?.agent.id ?? null;
				if (!currentAgentId) {
					toast.error('请先创建专家');
					creatingSessionRef.current = false;
					return;
				}
				const javaAgent =
					javaAgents.find((a) => a.id === currentAgentId) ??
					(await javaAgentApi.get(currentAgentId).catch(() => null));
				const created = await createJava({
					agent: currentAgentId,
					environmentId: javaAgent?.defaultEnvironmentId || undefined,
				});
				pendingSendRef.current = {
					sessionId: created.session_id,
					content,
				};
				navigate(`/chat/${currentAgentId}/${created.session_id}`, { replace: true });
			} catch (e) {
				pendingSendRef.current = null;
				creatingSessionRef.current = false;
				toast.error(formatApiErrorForAlert(e));
				throw e;
			}
		},
		[agentId, agents, createJava, javaAgents, navigate, sendToSession, sessionId],
	);

	useEffect(() => {
		if (!sessionId || messagesLoading) return;
		creatingSessionRef.current = false;
		const pending = pendingSendRef.current;
		if (!pending || pending.sessionId !== sessionId) return;
		pendingSendRef.current = null;
		void sendToSession(pending.content).then(() => {
			notifySessionsTouched(sessionId);
		});
	}, [messagesLoading, sendToSession, sessionId]);

	return (
		<>
			<main className="flex size-full bg-background">
				<div className="flex flex-1 bg-card">
					<div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden p-2">
						<div className="flex flex-row flex-wrap items-center justify-between gap-2 pl-10 md:pl-0">
							<AgentSelect
								agents={agents}
								value={agentId}
								onChange={(id) =>
									navigate(
										sessionId
											? `/chat/${id}`
											: `/chat/${id}/${DRAFT_SESSION_SEGMENT}`,
									)
								}
								variant="ghost"
								className="max-w-48 font-medium text-muted-foreground hover:text-foreground"
							/>
							{sessionArchived ? (
								<p className="text-xs text-amber-700 dark:text-amber-400">
									已归档（只读回放）。恢复后才能继续发送消息。
								</p>
							) : null}
						</div>
						<div className="relative flex min-h-0 flex-1 justify-center overflow-hidden">
							<ChatContent
								className="w-full"
								msgs={msgs}
								loading={messagesLoading}
								agentId={agentId}
								sessionId={sessionId}
								phase={phase}
								connectionState={connectionState}
								reconnectCount={reconnectCount}
								lastEventType={lastEventType}
								modelName={modelName}
								disabled={sessionArchived}
								onSend={send}
								onUserConfirm={onUserConfirm}
								onRetry={sessionArchived ? undefined : retry}
								onInterrupt={sessionArchived ? undefined : interrupt}
								agentName={agentName}
								showWorkspaceChrome={false}
								skillSuggestions={skillSuggestions}
								attachmentsLocked={sessionArchived}
								allowedInputTypes={[
									'image/*',
									'.pdf',
									'.txt',
									'.md',
									'.csv',
									'.json',
									'.docx',
									'.xlsx',
									'.png',
									'.jpg',
									'.jpeg',
									'.webp',
									'.gif',
								]}
								fileProcessor={fileProcessor}
							/>
						</div>
					</div>
				</div>
			</main>
		</>
	);
}
