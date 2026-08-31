import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import { ChatViewport } from './ChatViewport';
import { DRAFT_SESSION_SEGMENT } from './draft';
import { AudioProvider } from '@/context/AudioContext';
import { useAgents } from '@/hooks/useAgents';
import { useSessions } from '@/hooks/useSessions';

function ChatPageInner() {
	const navigate = useNavigate();
	const { agentId, sessionId } = useParams<{
		agentId?: string;
		sessionId?: string;
		memberId?: string;
	}>();
	const isDraft = sessionId === DRAFT_SESSION_SEGMENT;
	const { agents } = useAgents();
	const { sessions, refetch } = useSessions(agentId ?? null);
	const effectiveAgentId = agentId ?? null;
	const effectiveSessionId = isDraft ? null : (sessionId ?? null);

	useEffect(() => {
		if (!agentId && agents.length > 0) {
			navigate(`/chat/${agents[0]!.agent.id}`, { replace: true });
		}
	}, [agentId, agents, navigate]);

	useEffect(() => {
		if (isDraft) return;
		if (!agentId || sessions.length === 0) return;
		if (sessionId) return;
		navigate(`/chat/${agentId}/${sessions[0]!.session.id}`, { replace: true });
	}, [agentId, isDraft, navigate, sessionId, sessions]);

	return (
		<div className="flex size-full min-w-0">
			<ChatViewport
				agentId={effectiveAgentId}
				sessionId={effectiveSessionId}
				onTeamUpdated={refetch}
			/>
		</div>
	);
}

export function ChatPage() {
	return (
		<AudioProvider>
			<ChatPageInner />
		</AudioProvider>
	);
}
