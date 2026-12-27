/**
 * `global` for the scan worker. @iarna/toml reads it at module load, and app.html's
 * window shim never runs in a worker. Must stay the worker's first import
 */

const scope: { global?: unknown } = globalThis as unknown as { global?: unknown };
scope.global ??= globalThis;

// a module, not a script, so `scope` stays file local
export {};
