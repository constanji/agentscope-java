const SESSIONS_TOUCHED = 'agentscope:sessions-touched';

export function notifySessionsTouched(sessionId?: string) {
	if (typeof window === 'undefined') return;
	window.dispatchEvent(
		new CustomEvent(SESSIONS_TOUCHED, { detail: { sessionId } }),
	);
}

export function subscribeSessionsTouched(
	handler: (sessionId?: string) => void,
): () => void {
	const onEvent = (event: Event) => {
		const sessionId = (event as CustomEvent<{ sessionId?: string }>).detail?.sessionId;
		handler(sessionId);
	};
	window.addEventListener(SESSIONS_TOUCHED, onEvent);
	return () => window.removeEventListener(SESSIONS_TOUCHED, onEvent);
}
