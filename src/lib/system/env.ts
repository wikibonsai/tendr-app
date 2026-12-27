/**
 * env.ts — the core-assembly ENVIRONMENT the app injects into synth-core's compose.
 * The shapes are synth-core's
 * ports (ParseBackend, IoPlatform, CoreEnv) — synth-core consumes them, so it owns them;
 * re-exported here so app imports keep their `$lib/system` home. The app's PlatformAdapter
 * structurally satisfies IoPlatform, so callers pass it as-is
 */
export type { ParseBackend, IoPlatform, CoreEnv } from '@wikibonsai/synth-core';
