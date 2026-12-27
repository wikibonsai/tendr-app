/**
 * public entry for the multiplex store — re-exports createMultiplexStore and the close
 * options a tab closes with, so consumers import `$lib/gui/multiplex/store` without reaching
 * for the file inside. The model lives in store.ts; its layout (de)serialization + migrations
 * are siblings (serialize.ts, migrations.ts)
 */
export { createMultiplexStore } from './store';
export type { CloseItemOpts } from './store';
