import { javaRequest } from './auth';
import type { AgentToolset, JavaAgent, McpServerSpec } from './agents';

/** Platform-curated MCP server template. */
export interface McpCatalogEntry {
	id: string;
	name: string;
	description?: string;
	transport: string;
	url?: string;
	command?: string;
	args?: string[];
	env?: Record<string, string>;
	headers?: Record<string, string>;
	queryParams?: Record<string, string>;
	/** Env var names the user must supply before the server will start. */
	requiredEnv?: string[];
	docsUrl?: string;
}

export interface McpServerWriteRequest {
	name: string;
	type?: string;
	transport?: string;
	url?: string;
	command?: string;
	args?: string[];
	env?: Record<string, string>;
	headers?: Record<string, string>;
	queryParams?: Record<string, string>;
	enableTools?: string[];
	timeout?: string;
	/** Agent `version` the edit is based on (optimistic lock). */
	baseVersion?: number;
}

/** MCP config is stored on Agent `mcpServers` / `tools` — no Python Hub. */
export const javaAgentMcpApi = {
	getAgent: (agentId: string) =>
		javaRequest<JavaAgent>(`/api/agents/${encodeURIComponent(agentId)}`),

	/** Read-only listing of MCP servers attached to an agent. */
	listServers: async (agentId: string): Promise<McpServerSpec[]> => {
		const agent = await javaRequest<JavaAgent>(
			`/api/agents/${encodeURIComponent(agentId)}`,
		);
		return agent.mcpServers ?? [];
	},

	/** Read-only `mcp_toolset` entries from Agent `tools[]`. */
	listMcpToolsets: async (agentId: string): Promise<AgentToolset[]> => {
		const agent = await javaRequest<JavaAgent>(
			`/api/agents/${encodeURIComponent(agentId)}`,
		);
		return (agent.tools ?? []).filter((t) => t.type === 'mcp_toolset');
	},

	/** Platform-wide catalog, independent of any agent. */
	listPlatformCatalog: () =>
		javaRequest<McpCatalogEntry[]>('/api/toolsets/mcp-catalog'),

	/** Same catalog scoped to an agent; some deployments only expose this one. */
	listAgentCatalog: (agentId: string) =>
		javaRequest<McpCatalogEntry[]>(
			`/api/agents/${encodeURIComponent(agentId)}/tools/catalog/mcp-servers`,
		),

	addMcpServer: (agentId: string, body: McpServerWriteRequest) =>
		javaRequest<JavaAgent>(
			`/api/agents/${encodeURIComponent(agentId)}/mcp-servers`,
			{ method: 'POST', body },
		),

	updateMcpServer: (
		agentId: string,
		name: string,
		body: McpServerWriteRequest,
	) =>
		javaRequest<JavaAgent>(
			`/api/agents/${encodeURIComponent(agentId)}/mcp-servers/${encodeURIComponent(name)}`,
			{ method: 'PUT', body },
		),

	deleteMcpServer: (agentId: string, name: string, baseVersion?: number) =>
		javaRequest<void>(
			`/api/agents/${encodeURIComponent(agentId)}/mcp-servers/${encodeURIComponent(name)}`,
			{
				method: 'DELETE',
				params:
					baseVersion != null ? { baseVersion: String(baseVersion) } : undefined,
			},
		),
};
