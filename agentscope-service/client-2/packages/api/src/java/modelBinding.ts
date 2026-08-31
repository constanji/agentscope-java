/**
 * Model selection persisted on the Agent body. `credentialId` points at an
 * endpoint (credential) rather than embedding a secret in the agent.
 */
export interface AgentModelBinding {
	credentialId?: string | null;
	provider?: string | null;
	/** Model id as reported by `/api/models`. */
	model?: string | null;
	baseUrl?: string | null;
	parameters?: Record<string, unknown>;
}
