import base from '@wikibonsai/soil-kit/eslint/svelte';
import tseslint from 'typescript-eslint';
import globals from 'globals';

// wrapper over the shared soil-kit svelte base. Adds the wiring a TypeScript
// Svelte app needs on top of it: the TS parser for <script lang="ts"> blocks,
// browser + node globals, the _-prefix unused-vars convention, and the app's
// local ignores (framework build output, the rust side, vendored/generated
// assets).
export default [
  ...base,
  {
    files: ['**/*.svelte', '**/*.svelte.ts', '**/*.svelte.js'],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
    // typescript-eslint turns no-undef off for *.ts (tsc owns undefined names) but
    // scopes that to ts extensions, so <script lang="ts"> blocks still ran it and
    // flagged ambient types (app.d.ts globals, generics="T"). svelte-check covers these.
    rules: { 'no-undef': 'off' },
  },
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
      }],
    },
  },
  {
    // app output goes through the logger, so the in-app console dock sees it too
    files: ['src/lib/**', 'src/routes/**'],
    // logger.ts is the console sink; .mjs files are node build scripts printing to stdout
    ignores: ['src/lib/system/logger.ts', '**/*.mjs'],
    rules: { 'no-console': 'error' },
  },
  {
    ignores: [
      '**/.svelte-kit/',
      'build/',
      'dist/',
      'coverage/',
      'node_modules/',
      'storybook-static/',
      'src-tauri/',
      'static/',
      'patches/',
      '**/*.cjs',
    ],
  },
];
