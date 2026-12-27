import { fileURLToPath } from 'node:url';
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { sveltekit } from '@sveltejs/kit/vite';
import { playwright } from '@vitest/browser-playwright';
import { configDefaults, defineConfig } from 'vitest/config';
import pkg from './package.json';

export default defineConfig({
	plugins: [sveltekit()],
	define: {
		// package.json is the single version source — const.ts APP_VERSION reads
		// this (declared in src/app.d.ts). NB src-tauri/tauri.conf.json carries
		// its own copy for the bundle; keep the two in sync at release.
		__APP_VERSION__: JSON.stringify(pkg.version),
	},
	server: {
		// tauri.conf.json devPath points here; strictPort so a port collision fails
		// loudly instead of vite hopping ports while the tauri webview still loads
		// the old one (and renders whatever app is squatting there).
		port: 1420,
		strictPort: true,
	},
	resolve: {
		// 'three' dedupe: treehouze's 3d/bloom path and 3d-force-graph must resolve to
		// ONE three instance, or the UnrealBloomPass renders into a target the graph's
		// renderer doesn't recognize (silent no-op / conflict). treehouze lazy-loads the
		// vr/ar builds (aframe's separate three fork) so they no longer pollute this path.
		// '@lezer/*' dedupe: highlight TAGS match by OBJECT IDENTITY — a second @lezer
		// instance (the lezer-wikirefs/lezer-caml portals carry nested ones) kills
		// syntax highlighting silently. Only effective because those packages are
		// EXCLUDED from optimizeDeps below — esbuild's prebundler ignores dedupe.
		// '@codemirror/*' dedupe: the codemirror-wikirefs/codemirror-caml portals resolve
		// their own @codemirror copies from the parser repos. An EditorState, facet or
		// extension from one copy is foreign to the other, so state, view and language
		// always load from the app.
		dedupe: [
			'svelte',
			'@codemirror/language',
			'@codemirror/state',
			'@codemirror/view',
			'@lezer/highlight',
			'@lezer/markdown',
			'@lezer/common',
			'@lezer/lr',
			'three',
		],
		// under vitest, svelte resolves to its SERVER entry by default — mount()
		// and lifecycle are client-only, so component specs (jsdom) need the
		// browser build. Scoped to test runs; dev/build resolution untouched.
		...(process.env.VITEST ? { conditions: ['browser'] } : {}),
	},
	optimizeDeps: {
		// Pre-bundle deps that Vite's startup dep-scan doesn't reach. This is a
		// client-only SPA (adapter-static, ssr=false) and we import these statically,
		// BUT they're reached only through SvelteKit's route-loaded chunks (Graph view,
		// $lib/system platform layer) — a dynamic boundary the scanner doesn't pre-crawl.
		// So Vite discovers them at RUNTIME and re-optimizes/reloads mid-mount, which
		// crashes as `first_child_getter.call`. Listing them makes the first optimize
		// complete, so cold starts and `.vite` clears are safe.
		//   - treehouze          → graph lib, used only in the route-loaded Graph view
		//   - @tauri-apps/api/*   → every subpath $lib/system/tauri.ts imports; the
		//                           platform layer is reached via the route-loaded layout
		//                           (window was covered; shell/dialog/event/fs/path/tauri
		//                           were not → cold-start crash).
		//   - WB libs             → reached via route-loaded chunks too (+page → wizard/
		//                           daily → almanac; editor → wikirefs/lezer-wikirefs;
		//                           core state → caudex). All were runtime-discovered —
		//                           an HMR that pulls a new import path through them can
		//                           trigger the mid-mount re-optimize crash above.
		// WKWebView compat: esbuild's default dep target (esnext) emits class
		// features the SYSTEM WebKit's JSC chokes on inside the pre-bundled
		// aframe (the a-scene camera entity fails doConnectedCallback -> black
		// VR scene) while newer WebKit builds run it fine. Downlevel the DEP
		// bundle to the webview floor; app source is compiled separately.
		esbuildOptions: {
			target: 'safari15',
		},
		include: [
			'@wikibonsai/treehouze-viz',
			// pre-optimize the LAZY-imported deps too — the Graph loader's
			// import('three') and the preview's lazy mermaid are otherwise
			// discovered mid-session, forcing a re-optimize that rotates chunk
			// hashes under the loaded page (404s + double A-Frame eval, 2026-09-02)
			'three',
			'mermaid',
			'@tauri-apps/api/dialog',
			'@tauri-apps/api/event',
			'@tauri-apps/api/fs',
			'@tauri-apps/api/path',
			'@tauri-apps/api/shell',
			'@tauri-apps/api/tauri',
			'@tauri-apps/api/window',
			'@wikibonsai/almanac-types',
			'@wikibonsai/caudex-index',
			'@wikibonsai/wikirefs',
			// 2026-09-17: the list above was NOT complete — a vault-open first load still
			// discovered the clusters below at runtime, re-optimized mid-session, and
			// rewrote the deps dir under the mounting page. The torn page then held TWO
			// optimize generations at once (two svelte runtime chunk copies interleaved in
			// one stack; the second one uninitialized → `first_child_getter.call` crash +
			// blank window). Pin EVERYTHING the optimizer ends up owning (entries taken
			// from a settled _metadata.json `optimized` set), so the first pass is truly
			// complete. svelte/* is deliberately absent — vite-plugin-svelte manages it.
			// multiplex + trees (+layout/+page route chunks)
			'svelte-splitpanes',
			'@tanstack/svelte-virtual',
			// editor cluster (route-loaded Editor view)
			'@atomic-editor/editor/inline-preview',
			'@atomic-editor/editor/table-widget',
			'@codemirror/autocomplete',
			'@codemirror/commands',
			'@codemirror/lang-markdown',
			'@codemirror/lang-yaml',
			'@codemirror/language',
			'@codemirror/language-data',
			'@codemirror/search',
			'@codemirror/state',
			'@codemirror/view',
			'@lezer/highlight',
			'@lezer/markdown',
			'@replit/codemirror-minimap',
			// markdown preview cluster
			'@vscode/markdown-it-katex',
			'katex',
			'markdown-it',
			'markdown-it-caml',
			'markdown-it-front-matter',
			'markdown-it-github-alerts',
			'markdown-it-mark',
			'markdown-it-task-lists',
			'markdown-it-wikirefs',
			// WB / core state
			'@wikibonsai/kernel-contract',
			'@wikibonsai/trug-config',
			'@wikibonsai/knowtree',
			'@wikibonsai/synth-core',
			'@wikibonsai/treehouze-viz/data',
			// misc runtime-discovered
			'@iarna/toml',
			'devalue',
			'escape-mkdn',
			'esm-env',
			'minisearch',
			'uuid',
			'yaml',
		],
		// NEVER prebundle the lezer parser packages: their portals carry nested
		// node_modules with their OWN @lezer/* — esbuild's walk-up resolution inlines
		// those into the prebundle, splitting highlight-tag identity from the app's
		// @lezer (tags match by object identity → highlighting silently dies; broke
		// 2026-08-29 when a lockfile change forced the first full re-optimize in
		// months). Excluded, they're served as source where resolve.dedupe applies.
		// (lezer-wikirefs was previously in `include` for the mid-mount re-optimize
		// crash — exclusion also prevents that: never optimized → never re-optimized.)
		exclude: [
			'@wikibonsai/lezer-wikirefs',
			'@wikibonsai/lezer-caml',
		],
	},
	build: {
		// treehouze-viz's browser condition is its self-contained CJS bundle (it carries its own
		// three), and the portal places that file outside node_modules, where the commonjs
		// transform does not reach by default. Dev prebundles it through optimizeDeps.include.
		commonjsOptions: {
			include: [/node_modules/, /\/treehouze-viz\/dist\//],
		},
	},
	test: {
		// `yarn test` runs two projects: `unit` (the specs, under jsdom) and `stories` (every
		// story in .storybook/main.ts rendered in headless Chromium through addon-vitest, with
		// the preview.ts decorators and parameters applied). Both extend the shared settings
		// below; per-project settings live on the project.
		projects: [
			{
				extends: true,
				test: {
					name: 'unit',
					include: ['src/**/*.spec.ts'],
					// e2e specs live under src/test/e2e but belong to playwright, not vitest
					exclude: [...configDefaults.exclude, '**/*.stories.*', 'src/test/e2e/**'],
					environment: 'jsdom',
					// logs the suite preamble once, before any spec file runs
					globalSetup: ['src/test/before.ts'],
					setupFiles: ['src/test/vitest-setup.ts'],
				},
			},
			{
				extends: true,
				// the plugin sets `include` from the stories glob and loads the preview annotations
				plugins: [storybookTest({ configDir: fileURLToPath(new URL('.storybook', import.meta.url)) })],
				test: {
					name: 'stories',
					browser: {
						enabled: true,
						headless: true,
						provider: playwright({}),
						instances: [{ browser: 'chromium' }],
					},
				},
			},
		],
		// tagged logger lines are asserted through the log buffer (src/test/unit/fixtures/logged.ts),
		// so their console copy is noise
		onConsoleLog: (line: string): boolean => !/^\[[\w:.-]+\] /.test(line),
		// coverage of the app's lib surface. Emitted by the `coverage` script (not every
		// `test` run — the suite is large). With no `include` glob, vitest reports the
		// files the tests actually EXERCISE, not every file on disk, as the base packages'
		// nyc default does. (To audit untested files, add `include:
		// ['src/lib/**/*.{ts,svelte}']`, which pulls in the whole untested component tree
		// and drops the number accordingly.) Text table mirrors base's nyc output;
		// json-summary feeds delta checks, html is for browsing.
		coverage: {
			provider: 'v8',
			reporter: ['text', 'json-summary', 'html'],
			reportsDirectory: './coverage',
		},
		// vitest resolves a package's `main` entry, and the codemirror-* portals' CJS main
		// requires @codemirror/* through node from the parser repos, past resolve.dedupe.
		// Their ESM entry, inlined below, resolves through vite and gets the app's copy.
		alias: [
			{
				find: /^@wikibonsai\/(codemirror-wikirefs|codemirror-caml)$/,
				replacement: '@wikibonsai/$1/dist/index.mjs',
			},
		],
		server: {
			deps: {
				// atomic-editor's dist uses extensionless internal ESM imports —
				// node's loader (vitest external deps) rejects them; vite's
				// resolver (inline) handles them. Needed by the table-cell
				// wikilink tokenizer spec.
				inline: [
					'@atomic-editor/editor',
					/\/codemirror-(wikirefs|caml)\/dist\/index\.mjs$/,
				],
			},
		},
	}
});
