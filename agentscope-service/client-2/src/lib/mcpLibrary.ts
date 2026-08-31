import {
	javaWorkspaceApi,
	type McpServerSpec,
	type WorkspaceSummary,
} from '@web/api';

/** Personal MCP library workspace (Python `/mcp` analogue). */
export const MCP_LIBRARY_NAME = '__mcp_library__';

export async function getOrCreateMcpLibrary(): Promise<WorkspaceSummary> {
	const list = await javaWorkspaceApi.list().catch(() => [] as WorkspaceSummary[]);
	const existing =
		list.find((ws) => ws.name === MCP_LIBRARY_NAME) ??
		list.find((ws) => ws.name === '我的 MCP 库') ??
		null;
	if (existing) {
		return javaWorkspaceApi.get(existing.id);
	}
	return javaWorkspaceApi.create({
		name: MCP_LIBRARY_NAME,
		description: 'Personal MCP library (catalog installs & manual configs)',
	});
}

export async function listLibraryMcps(): Promise<{
	libraryId: string;
	servers: McpServerSpec[];
}> {
	const library = await getOrCreateMcpLibrary();
	const full = await javaWorkspaceApi.get(library.id);
	return { libraryId: full.id, servers: full.mcpServers ?? [] };
}

export async function upsertLibraryMcp(server: McpServerSpec): Promise<McpServerSpec[]> {
	const { libraryId, servers } = await listLibraryMcps();
	const next = [...servers.filter((s) => s.name !== server.name), server];
	const updated = await javaWorkspaceApi.updateMcpServers(libraryId, next);
	return updated.mcpServers ?? next;
}

export async function removeLibraryMcp(name: string): Promise<McpServerSpec[]> {
	const { libraryId, servers } = await listLibraryMcps();
	const next = servers.filter((s) => s.name !== name);
	const updated = await javaWorkspaceApi.updateMcpServers(libraryId, next);
	return updated.mcpServers ?? next;
}

export function catalogEntryToLibrarySpec(
	entry: {
		id: string;
		name: string;
		transport: string;
		url?: string;
		command?: string;
		args?: string[];
		env?: Record<string, string>;
		headers?: Record<string, string>;
		queryParams?: Record<string, string>;
	},
	envOverrides?: Record<string, string>,
): McpServerSpec {
	return {
		name: entry.id || entry.name,
		type: entry.url ? 'url' : 'stdio',
		transport: entry.transport,
		url: entry.url,
		command: entry.command,
		args: entry.args,
		env: { ...(entry.env ?? {}), ...(envOverrides ?? {}) },
		headers: entry.headers,
		queryParams: entry.queryParams,
	};
}
