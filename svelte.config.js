import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

const DEDUPED = [
	'@codemirror/language',
	'@codemirror/state',
	'@codemirror/view',
	'@lezer/highlight',
	'@lezer/markdown',
	'@lezer/common',
	'@lezer/lr',
];

/** @type {import('@sveltejs/kit').Config} */
const config = {
	// Consult https://kit.svelte.dev/docs/integrations#preprocessors
	// for more information about preprocessors
	preprocess: vitePreprocess(),

	kit: {
		// adapter-auto only supports some environments, see https://kit.svelte.dev/docs/adapter-auto for a list.
		// If your environment is not supported or you settled on a specific environment, switch out the adapter.
		// See https://kit.svelte.dev/docs/adapters for more information about adapters.
		adapter: adapter(),
		// svelte-check reads these packages from the app's node_modules, as resolve.dedupe in
		// vite.config.ts does at runtime. The portals carry their own copies, and a type from
		// one copy does not match the same type from the other.
		typescript: {
			config: (tsconfig) => {
				for (const pkg of DEDUPED) {
					tsconfig.compilerOptions.paths[pkg] = [`../node_modules/${pkg}`];
				}
			},
		},
	}
};

export default config;
