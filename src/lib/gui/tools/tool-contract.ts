/**
 * tool contract — the shape every registered tool must satisfy.
 *
 * A tool declares what it is (id, title, tag, icon), what it renders (component,
 * settings panel), and its runtime state shape (defaultState — the live instances
 * of which live in tool-state.ts).
 *
 * The ToolAdapter (tool-adapter.ts) is the registry/runtime that consumes this
 * contract to build sidebar icons, settings tabs, hotkeys, and the view menu.
 */

import type { Component } from 'svelte';

export interface Tool {
  id: string;
  title: string;
  tag: string;               // custom element name (future web component)
  icon: string;              // SVG string
  component?: Component<any>;  // Svelte component to render (current)
  /**
   * lazy alternative to `component`: `() => import('./X.svelte')`. Use for tools whose
   * module pulls heavy deps (e.g. graph → treehouze/A-Frame/THREE, ~7.6MB) so that module
   * stays OUT of the startup bundle and loads on first open. The mount layer (View.svelte
   * via ToolAdapter.resolveComponent/loadComponent) resolves + caches it. Mutually
   * exclusive with `component` — set one or the other
   */
  componentLoader?: () => Promise<{ default: Component<any> }>;
  defaultState?: () => Record<string, unknown>;
  settingsTag?: string;                  // custom element name (future web component)
  settingsComponent?: Component<any>;    // Svelte settings panel (gets { draft, apply })
  settingsTitle?: string;                // settings-tab label (defaults to `title`)
  descr?: string;                        // one-line tldr shown at the top of the tool's settings pane
  data?: boolean;
  enabled?: boolean;         // default true; false hides from sidebar/commands
  viewHotkey?: boolean;      // gets a `global.view<id>` hotkey that opens the view in main
  hover?: 'on' | 'off';      // per-view hover-preview toggle and its default; absent = no toggle
  zen?: boolean;             // can be hosted fullscreen in the zen route
}
