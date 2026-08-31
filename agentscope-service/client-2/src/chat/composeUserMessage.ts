import type { ContentBlock } from '@agentscope-ai/agentscope/message';

/** Marker prefix for workspace-relative paths carried on preview DataBlocks. */
export const WORKSPACE_PATH_SCHEME = 'workspace://';

export function workspacePathToPreviewUrl(relativePath: string): string {
	return `${WORKSPACE_PATH_SCHEME}${relativePath.replace(/^\/+/, '')}`;
}

export function previewUrlToWorkspacePath(url: string): string | null {
	if (!url.startsWith(WORKSPACE_PATH_SCHEME)) return null;
	return url.slice(WORKSPACE_PATH_SCHEME.length);
}

/** Extract workspace-relative paths from local preview attachment blocks. */
export function attachmentPathsFromBlocks(blocks: ContentBlock[]): string[] {
	const paths: string[] = [];
	for (const block of blocks) {
		if (block.type !== 'data') continue;
		const source = block.source as { type?: string; url?: string };
		if (source?.type === 'url' && typeof source.url === 'string') {
			const path = previewUrlToWorkspacePath(source.url);
			if (path) paths.push(path);
		}
	}
	return paths;
}

/**
 * Build the single `user.message` payload.text from composer state.
 * Skills and attachments become visible text lines — never Python request fields.
 */
export function composeUserMessageText(options: {
	userText: string;
	skillNames?: string[];
	attachmentPaths?: string[];
}): string {
	const parts: string[] = [];
	const skills = (options.skillNames ?? []).map((n) => n.trim()).filter(Boolean);
	if (skills.length === 1) {
		parts.push(`使用技能：${skills[0]}`);
	} else if (skills.length > 1) {
		parts.push(`使用技能：${skills.join('、')}`);
	}
	const body = options.userText.trim();
	if (body) parts.push(body);
	for (const path of options.attachmentPaths ?? []) {
		const p = path.trim();
		if (p) parts.push(`附件：${p}`);
	}
	return parts.join('\n\n');
}
