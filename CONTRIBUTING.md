# Contributing

## Development

### Prerequisites

- [Node.js](https://nodejs.org/) (v18+)
- [Rust](https://www.rust-lang.org/tools/install)
- [Tauri CLI](https://tauri.app/v1/guides/getting-started/prerequisites)

### Setup

```bash
yarn install
yarn tauri dev
```

If you edit a **hand-copied local dependency** (any dep with no registry `resolved` line in `yarn.lock`), a plain restart will **not** pick up the change (see [Hand-copied local dependencies](#hand-copied-local-dependencies) below). From the **project root**, run...:

```bash
node _scripts/sync-local-dep.mjs --all tendr-app   # auto-detects + redeploys the changed local deps
```

...then start `yarn tauri dev`.

#todo -- before deploy (upgrade to tauri 2 for `clearAllBrowsingData`)

### Known Issues

#### Hand-copied local dependencies

A few WikiBonsai deps aren't published to the registry yet — they're **hand-copied** into `node_modules/` (their `yarn.lock` entry has no `resolved "https://…"` line). Currently: **`treehouze`, `lezer-wikirefs`, `lezer-caml`**. (Published deps like `caudex`, `wikirefs`, `caml-mkdn`, `knowtree` are content-locked by the lockfile and need none of this.)

The catch: Vite tags optimized deps with a `?v=<browserHash>` URL, and that hash is keyed on the **lockfile** — which never moves for a hand-copied dep. So when you rebuild one of these deps, its content changes but `?v=` does **not**, and the WKWebView serves its immutable-cached *old* copy forever. No rebuild, plain restart, hard reload, or version bump dislodges it.

Use the sync script instead of a plain restart:

```bash
# from the PROJECT ROOT, with the dev server stopped:
node _scripts/sync-local-dep.mjs --all tendr-app             # build + redeploy every CHANGED local dep
node _scripts/sync-local-dep.mjs --all --dry-run tendr-app   # just report what's stale (touches nothing)
node _scripts/sync-local-dep.mjs --redeploy treehouze tendr-app   # one specific dep
```

`--all`/`--redeploy` do what a restart can't: copy the fresh dist, **bump a content-keyed marker in `yarn.lock`** (so `?v=` finally changes), full-clear `.vite` + `.svelte-kit`, and reap any stale dev processes.

Three rules that avoid the traps behind this:

1. **Full stop, not reload.** `⌘R` reloads the page but not Vite — and a Vite process serves the optimize it loaded into memory at startup, ignoring later disk changes. `Ctrl+C` the `yarn tauri dev` terminal (the script also reaps it). Before starting, `pgrep -f "tendr-app.*vite dev"` should be empty.
2. **Confirm the port.** The startup log must say `Local: http://localhost:5173`. `5174` means a stale server still holds 5173 and the webview is talking to the wrong one — kill everything and retry.
3. **When a change won't show, check the *running* code, not the disk cache.** `curl "localhost:5173/node_modules/.vite/deps/<dep>.js?v=<browserHash>"`, or inspect the live function — the disk cache being correct told us nothing while the webview served stale.

The permanent fix is to **publish** these deps; once they get `resolved` lines in the lockfile, this whole section stops applying to them.

#### Vite Dependency Cache and Tauri

**Do not delete the Vite dependency cache (`node_modules/.vite`) while developing with Tauri.**

Vite pre-bundles third-party dependencies on first load and writes them to `node_modules/.vite/deps/`. This optimization happens lazily — deps are built into a temporary directory (`deps_temp_*`) and promoted to `deps/` only after the page fully loads and all imports are resolved.

When running under `yarn tauri dev`, the Tauri process may terminate or restart the Vite dev server before optimization completes. This leaves a `deps_temp_*` directory that never gets finalized, causing runtime errors on subsequent loads:

- `ReferenceError: Can't find variable: global` (from UMD-style dependencies like treehouze)
- `Svelte error: effect_orphan` (from incorrectly bundled Svelte component libraries)
- `TypeError: undefined is not an object (evaluating 'first_child_getter.call')` (from Svelte 5 receiving malformed component output)

**If the cache becomes corrupted**, restore it by running the Vite dev server standalone (without Tauri) and loading the page in a browser:

```bash
# 1. Remove the broken cache
rm -rf node_modules/.vite

# 2. Start Vite without Tauri
yarn dev

# 3. Open http://localhost:5173 in a browser and wait for the page to fully load

# 4. Verify deps were finalized
ls node_modules/.vite/deps/_metadata.json

# 5. Stop the dev server, then start Tauri
yarn tauri dev
```

`node _scripts/sync-local-dep.mjs --redeploy <dep> tendr-app` (or `--all`) automates this recovery and also clears `.svelte-kit` — needed because a stale **compiled-component** cache against a freshly re-optimized Svelte runtime is another source of the `first_child_getter` crash (it clears on WKWebView but not always on Chromium). Reach for the script before doing the steps above by hand.

#### `first_child_getter` that survives a cache rebuild — duplicated Svelte runtime

If `TypeError: ... 'first_child_getter.call'` **persists after** the cache-recovery steps
above, it is not transient corruption — it is a **duplicated Svelte runtime** (one copy runs
`init_operations()`, the other does not, so the app crashes on mount). It can also render as
a half-styled shell (sidebar icons gone, panes stacked vertically, fallback green boxes on
tabs) rather than a clean error.

The fix is to force a single runtime with **dedupe** in `vite.config.ts` — **leave this in
place**:

```ts
resolve: { dedupe: ['svelte', /* ... */] },
```

> **Do NOT use `optimizeDeps.exclude: ['svelte']` for this.** It also stops the duplicate
> runtime, but in dev it externalizes `svelte/internal` — through which vite-plugin-svelte
> injects scoped component CSS — so **every** component renders unstyled (broken layout,
> missing icons, oversized/green buttons). `dedupe` fixes the crash without that side effect.
> (It is fine for `svelte` to appear in the optimized-deps list; deduped, it is still one
> runtime.)

#### Never run `vite dev --force`

`--force` re-bundles **all** deps on every start. Rapid restarts can interrupt the write
(corrupting `.vite/deps`, per the section above), and a forced re-optimize is also more
likely to pull the Svelte runtime into the bundle (the duplicated-runtime crash above).

To pick up a rebuilt **hand-copied local dep** (`treehouze`, `lezer-*`), a plain
restart is **not** enough — the `?v=` immutable cache means the webview keeps the old copy
(see [Hand-copied local dependencies](#hand-copied-local-dependencies)). Use
`node _scripts/sync-local-dep.mjs --all tendr-app`, never `--force`.
