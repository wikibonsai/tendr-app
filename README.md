# 🪴 tendr-app 🎍

[![A WikiBonsai Project](https://img.shields.io/badge/%F0%9F%8E%8B-A%20WikiBonsai%20Project-brightgreen)](https://github.com/wikibonsai/wikibonsai)
[![underhood: no magic](https://underhood-badge.netlify.app/badges/code-only.svg)](https://underhood-badge.netlify.app)

<p align="center">
  <img src="./static/tendr.svg" width="25%" height="25%"/>
</p>

A desktop app to manage markdown-based knowledge layers (or PKMs), with support for [`[[wikirefs]]`](https://github.com/wikibonsai/wikirefs), [caml](https://github.com/wikibonsai/caml), and [semantic trees](https://github.com/wikibonsai/semtree). Built with [Tauri](https://tauri.app/) + [Svelte](https://svelte.dev/).

🧑‍🌾 🚰 ✂️ Tend your [🎋 WikiBonsai](https://github.com/wikibonsai/wikibonsai) knowledge layer from an app with a native GUI.

## Install

```bash
git clone https://github.com/wikibonsai/tendr-app.git
cd tendr-app
yarn install
```

## Develop

```bash
# svelte frontend only (vite dev server)
yarn dev

# full tauri app
yarn tauri dev

# type-check (svelte-check) / lint
yarn check
yarn lint

# component sandbox
yarn storybook
```

## Test

```bash
# unit tests (vitest)
yarn test

# watch mode
yarn test:watch

# story + e2e tests
yarn test:stories
yarn test:e2e
```

## Build

```bash
# full native bundle
yarn tauri:build

# frontend only
yarn build
```

## System

The app is organized into layers that depend **inward**: the portable knowledge layer declares the I/O it expects as a set of ports (`synth-core/src/lib/platform.ts`), composed with the app-only dialog, shell, vault registry and watch surfaces in `system/types.ts`; the platform (`host/`) implements those ports; the Svelte UI (`gui/`) wires everything together at a single composition root. That inversion is what lets the domain ship as a standalone package, `@wikibonsai/synth-core`: file-ops, the caudex index and the ports are imported directly where used, alongside the sibling packages the gui uses on its own (hue-styles, treehouze-viz, and the codemirror, lezer and markdown-it parsers). A consumer (cli, vscode, mobile) brings its own adapter and the domain stays put. Disk access splits two ways: the webview's plugin-fs reads reach only the vaults Rust grants it (`src-tauri/src/vault/grants.rs`), while stat, the vault walk, and every write, new folder, delete and move invoke a guarded Rust command (`src-tauri/src/fs_ops/`) that checks each path against the listed vaults (`src-tauri/src/vault/bounds.rs`).

```mermaid
%% wb:diagram
%% wb:pkg fileops = synth-core
%% wb:pkg caudexidx = synth-core
%% wb:pkg glue = synth-core
%% wb:unbound domainpkgs
%% wb:unbound guipkgs
%% wb:unbound applist
%% wb:role purple = owns state
%% wb:role amber  = writes state
%% wb:role blue   = stateless compute
flowchart TB
    vault[("Vault on disk<br/>.md · config.toml · media ·<br/>.tendr/ (marker · app state)")]
    applist[("<b>.vaults.json</b><br/>the vault list")]

    subgraph guards["src-tauri/src/vault/ · where disk access is checked"]
        direction TB
        vaultreg["<b>vault registry</b><br/>the vaults the app lists<br/>owns: the vault list<hr/><i>src-tauri/src/vault/registry.rs</i>"]
        bounds["<b>vault bounds</b><br/>every command path stays<br/>inside a listed vault<br/>owns: nothing<hr/><i>src-tauri/src/vault/bounds.rs</i>"]
        grants["<b>vault grants</b><br/>plugin-fs reads reach<br/>the listed vaults only<br/>owns: nothing<hr/><i>src-tauri/src/vault/grants.rs</i>"]
    end

    rust["src-tauri/src/ · Rust backend<br/>fs_ops/: stat · walk · read · write ·<br/>new folder · trash · delete · move<br/>watcher.rs: debounced notify watcher<br/>nav_guard.rs · app_menu.rs"]

    subgraph pkgs["@wikibonsai packages · grouped by who imports them"]
        direction TB
        domainpkgs["<b>composed by synth-core</b><br/>myco-io (read · write) · ripple-sync (write) ·<br/>caudex · knowtree · almanac · trug · forage-search (query) ·<br/>twine-utils · wikirefs · caml ·<br/>kernel-contract (vocabulary · zero-dep)"]
        guipkgs["<b>used by gui directly</b><br/>hue-styles (styling) · treehouze-viz (graph) ·<br/>codemirror · lezer · markdown-it (caml · wikirefs) ·<br/>trug-config (config)"]
    end

    subgraph plat["system/ + host/ + watch/ · the platform"]
        direction TB
        system["system/types.ts<br/>PlatformAdapter composite<br/>+ worker/ (off-thread parse)"]
        host["host/tauri-env.ts<br/>concrete adapter<br/>plugin-fs: read · exists · readDir<br/>invoke: stat · walk · write · delete · move · vaults"]
        watch["watch/tauri-watch.ts<br/>fs event intake"]
    end

    subgraph core["@wikibonsai/synth-core · the portable domain, imported"]
        direction TB
        caudexidx["compose/caudex-index/<br/><b>the index</b>"]
        fileops["file-ops/<br/><b>mutation coordinator</b>"]
        glue["synth.ts compose · cmds/ · dispatch.ts ·<br/>init.ts · compose/trug-config.ts ·<br/>platform.ts (ports)"]
    end

    subgraph gui["gui/ · Svelte app"]
        direction TB
        state["state/<br/>caudex · documents ·<br/>settings · config · vaults · session"]
        tools["tools/<br/>editor · graph · tree ·<br/>context · outline · search ·<br/>tags · daily · jot · file-viewer<br/>(tool-contract.ts seam)"]
        wiring["interact/ · multiplex/ ·<br/>workspace/ · wizard/<br/>hotkeys · dnd · nav · layout"]
    end

    user(["🧑‍🌾 <b>user</b><br/>clicks · edits · drags"])

    vault -->|"read · write files"| rust
    applist -->|"read · write the list"| vaultreg
    vaultreg -->|"listed vaults"| bounds
    vaultreg -->|"listed vaults"| grants
    bounds -. "path checks" .-> rust
    vaultreg -->|"vault list commands"| host
    rust -. "IPC commands in, results out" .-> host
    rust -->|"WatchEvent batches"| watch
    system -. "ports host implements" .-> host
    system -->|"off-thread parse"| caudexidx
    watch -->|"external changes"| fileops
    domainpkgs -. imported by .-> caudexidx
    guipkgs -. imported by .-> tools
    caudexidx -. "onIndex callback in, CaudexState out" .-> state
    state -->|read| tools
    fileops -. "edits in, results out" .-> tools
    user -->|interacts| gui

    style gui      stroke:#9b7fc7,stroke-width:2px,fill:none
    style core     stroke:#9b7fc7,stroke-width:2px,fill:none
    style fileops  stroke:#c99a2e,stroke-width:2px,fill:none
    style plat     stroke:#c99a2e,stroke-width:2px,fill:none
    style rust     stroke:#c99a2e,stroke-width:2px,fill:none
    style pkgs     stroke-dasharray:6 4,fill:none
    style user     stroke-dasharray:6 4,fill:none
    style vault    stroke-dasharray:6 4,fill:none
    style guards   stroke:#9b7fc7,stroke-width:2px,fill:none
    style bounds   stroke:#5a8fd6,stroke-width:2px,fill:none
    style grants   stroke:#c99a2e,stroke-width:2px,fill:none
    style applist  stroke-dasharray:6 4,fill:none
```

> Solid arrows are data in motion: the label names the payload, and the head points
> where the data goes. Dotted arrows are dependencies: the head points at the part
> that uses the other, and the label names what passes between them (the packages
> a part imports, the ports `host/` implements, the path checks the Rust commands
> run).

## Features

See the [docs](https://tend.wikibonsai.io/help).
