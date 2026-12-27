// the shared @stylistic formatting config, imported from soil-kit;
// customize-on-top happens here if this repo ever needs to.
import stylistic from '@wikibonsai/soil-kit/eslint/stylistic';

export default [
  ...stylistic,
  // generated output is not hand-formatted: svelte-kit's ambient types and the
  // settings filter text (filter/gen.mjs writes *.gen.ts)
  { ignores: ['**/.svelte-kit/', '**/*.gen.ts'] },
];
