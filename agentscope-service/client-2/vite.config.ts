/// <reference types="vitest/config" />
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import svgr from 'vite-plugin-svgr';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
	plugins: [react(), tailwindcss(), svgr()],
	server: {
		port: 5177,
		proxy: {
			'/api': {
				target: 'http://localhost:8080',
				changeOrigin: true,
			},
		},
	},
	resolve: {
		alias: {
			'@': path.resolve(root, './src'),
			'@web/api': path.resolve(root, './packages/api/src/index.ts'),
			'next/navigation': path.resolve(root, './src/lib/next-navigation-shim.ts'),
		},
	},
	test: {
		environment: 'node',
		include: ['src/**/*.test.ts', 'packages/api/src/**/*.test.ts'],
	},
	optimizeDeps: {
		include: ['mime-types'],
	},
});
