import { describe, expect, it } from 'vitest';

import {
	fileMatchesAllowedTypes,
	filesFromDataTransfer,
	inferredMediaType,
	namedFile,
} from './fileAttach';

function file(name: string, type: string, body = 'x'): File {
	return new File([body], name, { type });
}

describe('fileMatchesAllowedTypes', () => {
	it('allows everything when the list is undefined', () => {
		expect(fileMatchesAllowedTypes(file('a.png', 'image/png'), undefined)).toBe(true);
	});

	it('rejects everything when the list is empty', () => {
		expect(fileMatchesAllowedTypes(file('a.png', 'image/png'), [])).toBe(false);
	});

	it('matches image globs, exact MIME types, and extensions', () => {
		const png = file('shot.png', 'image/png');
		expect(fileMatchesAllowedTypes(png, ['image/*'])).toBe(true);
		expect(fileMatchesAllowedTypes(png, ['image/png'])).toBe(true);
		expect(fileMatchesAllowedTypes(png, ['.png'])).toBe(true);
		expect(fileMatchesAllowedTypes(png, ['image'])).toBe(true);
		expect(fileMatchesAllowedTypes(png, ['application/pdf'])).toBe(false);
	});

	it('infers type from the filename when the browser leaves type empty', () => {
		const pdf = file('notes.pdf', '');
		expect(inferredMediaType(pdf)).toBe('application/pdf');
		expect(fileMatchesAllowedTypes(pdf, ['application/pdf'])).toBe(true);
	});
});

describe('namedFile', () => {
	it('keeps a real filename', () => {
		const original = file('photo.jpg', 'image/jpeg');
		expect(namedFile(original).name).toBe('photo.jpg');
	});

	it('names an unnamed clipboard blob from its MIME type', () => {
		const blob = new File(['x'], '', { type: 'image/png' });
		expect(namedFile(blob).name).toBe('pasted.png');
	});
});

describe('filesFromDataTransfer', () => {
	it('prefers clipboard items so screenshot pastes are not missed', () => {
		const image = file('image.png', 'image/png');
		const data = {
			items: [{ kind: 'file', getAsFile: () => image }],
			files: [],
			types: ['Files'],
		} as unknown as DataTransfer;
		expect(filesFromDataTransfer(data)).toEqual([image]);
	});
});
