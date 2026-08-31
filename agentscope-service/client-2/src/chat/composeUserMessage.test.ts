import { describe, expect, it } from 'vitest';

import {
	attachmentPathsFromBlocks,
	composeUserMessageText,
	workspacePathToPreviewUrl,
} from './composeUserMessage';

describe('composeUserMessageText', () => {
	it('combines skill line and body', () => {
		expect(
			composeUserMessageText({
				userText: '请整理当前项目拓扑。',
				skillNames: ['topology-template'],
			}),
		).toBe('使用技能：topology-template\n\n请整理当前项目拓扑。');
	});

	it('appends attachment paths only as visible text', () => {
		expect(
			composeUserMessageText({
				userText: '看下这个文件',
				attachmentPaths: ['uploads/report.pdf'],
			}),
		).toBe('看下这个文件\n\n附件：uploads/report.pdf');
	});

	it('extracts workspace paths from preview blocks', () => {
		const path = 'uploads/a.txt';
		const blocks = [
			{
				id: '1',
				type: 'data' as const,
				source: {
					type: 'url' as const,
					url: workspacePathToPreviewUrl(path),
					media_type: 'text/plain',
				},
				created_at: new Date().toISOString(),
			},
		];
		expect(attachmentPathsFromBlocks(blocks)).toEqual([path]);
	});
});
