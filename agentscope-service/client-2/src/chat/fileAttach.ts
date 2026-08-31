import mime from 'mime';

/**
 * MIME type for a dropped / pasted file, falling back to the filename
 * when the browser leaves `file.type` empty.
 */
export function inferredMediaType(file: File): string {
	return file.type || mime.getType(file.name) || '';
}

/**
 * Whether `file` is accepted by the current model's `allowedInputTypes`.
 *
 * `undefined` means no restriction. An empty list means the model takes
 * no files. Tokens may be MIME types (`image/png`), globs (`image/*`),
 * extensions (`.pdf`), or a main type (`image`).
 */
export function fileMatchesAllowedTypes(
	file: File,
	allowed: string[] | undefined,
): boolean {
	if (allowed === undefined) return true;
	if (allowed.length === 0) return false;

	const type = inferredMediaType(file).toLowerCase();
	const name = file.name.toLowerCase();
	const extIndex = name.lastIndexOf('.');
	const ext = extIndex >= 0 ? name.slice(extIndex) : '';

	return allowed.some((raw) => {
		const token = raw.trim().toLowerCase();
		if (!token) return false;
		if (token.startsWith('.')) return ext === token;
		if (token.endsWith('/*')) return type.startsWith(token.slice(0, -1));
		if (type === token) return true;
		if (!token.includes('/') && type.startsWith(`${token}/`)) return true;
		return false;
	});
}

/** True when a drag payload contains files (not text / links). */
export function dataTransferHasFiles(data: DataTransfer | null | undefined): boolean {
	if (!data) return false;
	return Array.from(data.types).includes('Files');
}

/**
 * Collect `File`s from a paste or drop. Prefers `items` so clipboard
 * screenshots (often missing from `files`) are not dropped.
 */
export function filesFromDataTransfer(data: DataTransfer | null | undefined): File[] {
	if (!data) return [];

	const seen = new Set<string>();
	const out: File[] = [];
	const push = (file: File | null) => {
		if (!file) return;
		const key = `${file.name}:${file.size}:${file.type}:${file.lastModified}`;
		if (seen.has(key)) return;
		seen.add(key);
		out.push(file);
	};

	for (const item of Array.from(data.items ?? [])) {
		if (item.kind === 'file') push(item.getAsFile());
	}
	if (out.length === 0) {
		for (const file of Array.from(data.files ?? [])) push(file);
	}
	return out;
}

/** Give clipboard blobs a usable filename when the browser leaves it empty. */
export function namedFile(file: File): File {
	if (file.name && file.name !== 'blob') return file;
	const ext = mime.getExtension(inferredMediaType(file)) || 'bin';
	return new File([file], `pasted.${ext}`, {
		type: file.type,
		lastModified: file.lastModified,
	});
}
