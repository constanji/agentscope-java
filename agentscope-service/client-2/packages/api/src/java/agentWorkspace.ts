import {
	getToken,
	javaRequest,
	readJavaApiError,
	resolveJavaUrl,
} from './auth';

/** Agent-scoped workspace filesystem (distinct from `/api/workspaces` summary API). */
export interface AgentWorkspaceFileNode {
	name: string;
	path: string;
	type: 'file' | 'dir';
	size?: number;
	children?: AgentWorkspaceFileNode[];
}

export interface AgentWorkspaceSummary {
	agentId: string;
	workspacePath: string;
	exists: boolean;
	agentsMdExists: boolean;
	memoryMdExists: boolean;
	skillCount: number;
	subagentCount: number;
	dailyMemoryCount: number;
}

function base(agentId: string): string {
	return `/api/agents/${encodeURIComponent(agentId)}/workspace`;
}

/**
 * Multipart upload — do NOT use javaRequest JSON body.
 * Leaves Content-Type unset so the browser sets multipart boundary.
 */
async function uploadMultipart(
	agentId: string,
	path: string,
	file: File,
): Promise<void> {
	const url = resolveJavaUrl(`${base(agentId)}/upload`, { path });
	const headers: Record<string, string> = {};
	const token = getToken();
	if (token) headers.Authorization = `Bearer ${token}`;

	const fd = new FormData();
	fd.append('file', file);

	const res = await fetch(url, {
		method: 'POST',
		headers,
		body: fd,
	});
	if (!res.ok) {
		throw await readJavaApiError(res, 'Failed to upload workspace file');
	}
}

export const agentWorkspaceApi = {
	summary: (agentId: string) =>
		javaRequest<AgentWorkspaceSummary>(base(agentId)),

	tree: (agentId: string, recursive = true) =>
		javaRequest<AgentWorkspaceFileNode[]>(`${base(agentId)}/files`, {
			params: { recursive: String(recursive) },
		}),

	readFile: async (agentId: string, path: string): Promise<string> => {
		const headers: Record<string, string> = {};
		const token = getToken();
		if (token) headers.Authorization = `Bearer ${token}`;
		const res = await fetch(
			resolveJavaUrl(`${base(agentId)}/file`, { path }),
			{ headers },
		);
		if (!res.ok) {
			throw await readJavaApiError(res, 'Failed to read workspace file');
		}
		return res.text();
	},

	writeFile: (agentId: string, path: string, content: string) =>
		javaRequest<void>(`${base(agentId)}/file`, {
			method: 'PUT',
			params: { path },
			body: { content },
		}),

	/** Upload `file` to relative `path` under the agent workspace. */
	upload: (agentId: string, path: string, file: File) =>
		uploadMultipart(agentId, path, file),
};
