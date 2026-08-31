export function markdownBody(markdown: string): string {
	return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
}

export type SkillFrontmatterPreview = {
	name?: string;
	description?: string;
	version?: string;
	alwaysApply: boolean;
	userInvocable: boolean;
	disableModelInvocation: boolean;
	allowedTools: string[];
};

function asBool(value: string | undefined, fallback = false): boolean {
	if (value == null) return fallback;
	return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

export function parseSkillFrontmatter(markdown: string): SkillFrontmatterPreview {
	const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
	const fields: Record<string, string> = {};
	if (match) {
		for (const rawLine of match[1].split('\n')) {
			const line = rawLine.trim();
			if (!line || line.startsWith('#')) continue;
			const idx = line.indexOf(':');
			if (idx <= 0) continue;
			const key = line.slice(0, idx).trim();
			let value = line.slice(idx + 1).trim();
			if (
				(value.startsWith('"') && value.endsWith('"')) ||
				(value.startsWith("'") && value.endsWith("'"))
			) {
				value = value.slice(1, -1);
			}
			fields[key] = value;
		}
	}
	const allowed = fields['allowed-tools'] ?? fields.allowed_tools ?? '';
	return {
		name: fields.name,
		description: fields.description,
		version: fields.version,
		alwaysApply: asBool(fields['always-apply'] ?? fields.always_apply),
		userInvocable: asBool(fields['user-invocable'] ?? fields.user_invocable, true),
		disableModelInvocation: asBool(
			fields['disable-model-invocation'] ?? fields.disable_model_invocation,
		),
		allowedTools: allowed
			.replace(/^\[/, '')
			.replace(/\]$/, '')
			.split(',')
			.map((part) => part.trim())
			.filter(Boolean),
	};
}
