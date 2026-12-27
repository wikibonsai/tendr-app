/**
 * `ToolAdapter` — unified registration/runtime for all tools.
 *
 * Consumes the Tool contract (tool-contract.ts): each tool declares id, title,
 * tag (custom element name), icon, settings panel, and data persistence.
 *
 * The app framework uses ToolAdapter to build sidebar icons, settings tabs,
 * hotkey bindings, and the view menu.
 *
 * No framework or platform dependencies
 */

import type { Component } from 'svelte';
import type { Tool } from './tool-contract';

export type { Tool } from './tool-contract';

/**
 * minimal Svelte-store-compatible signal (a `{subscribe}` — no framework import, so
 * this file stays dependency-free, yet components can read it reactively via `$`)
 */
export interface Signal<T> {
  subscribe(run: (value: T) => void): () => void;
}

function createSignal(): { value: number; bump(): void; subscribe: Signal<number>['subscribe'] } {
  let value = 0;
  const subs = new Set<(v: number) => void>();
  return {
    get value() { return value; },
    bump(): void { value += 1; for (const fn of subs) fn(value); },
    subscribe(run: (v: number) => void): () => void {
      run(value);                       // store contract: fire current value on subscribe
      subs.add(run);
      return () => subs.delete(run);
    },
  };
}

export interface ToolAdapter {
  register(tool: Tool): void;
  unregister(id: string): void;
  get(id: string): Tool | undefined;
  getAll(): Tool[];
  getEnabled(): Tool[];
  setEnabled(id: string, enabled: boolean): void;
  /**
   * bumps whenever tool enabled-state changes — consumers (sidebar icons, view
   * resolution) read it to re-evaluate, since `tool.enabled` is a plain mutation
   */
  revision: Signal<number>;
  /**
   * sync: eager component, or a lazy one already
   * resolved+cached; null while a lazy load is pending
   */
  resolveComponent(id: string): Component<any> | null;
  /** async: resolve (and cache) a lazy `componentLoader`; returns the eager component if set */
  loadComponent(id: string): Promise<Component<any> | null>;
  getRegisteredTypes(): string[];
  /** enabled tools that contribute a settings panel — one settings tab each */
  getSettingsPanels(): Tool[];
}

export function createToolAdapter(): ToolAdapter {
  const tools = new Map<string, Tool>();
  const revision = createSignal();
  // resolved lazy components (componentLoader → default export), cached after first load;
  // lazyPending dedupes concurrent loads of the same tool so its module is imported once.
  const lazyCache = new Map<string, Component<any>>();
  const lazyPending = new Map<string, Promise<Component<any> | null>>();

  return {
    register(tool: Tool): void {
      // unregister previous version if re-registering
      if (tools.has(tool.id)) {
        this.unregister(tool.id);
      }

      tools.set(tool.id, tool);
    },

    unregister(id: string): void {
      if (!tools.has(id)) return;
      tools.delete(id);
      lazyCache.delete(id);
      lazyPending.delete(id);
    },

    get(id: string): Tool | undefined {
      return tools.get(id);
    },

    getAll(): Tool[] {
      return Array.from(tools.values());
    },

    getEnabled(): Tool[] {
      return Array.from(tools.values()).filter(t => t.enabled !== false);
    },

    setEnabled(id: string, enabled: boolean): void {
      const tool = tools.get(id);
      if (tool && tool.enabled !== enabled) {
        tool.enabled = enabled;
        revision.bump();   // signal consumers (sidebar/view) to re-evaluate
      }
    },

    revision: { subscribe: revision.subscribe },

    resolveComponent(id: string): Component<any> | null {
      // eager component, or a lazy one already resolved + cached (null while a lazy
      // component is still loading — the mount layer also drives loadComponent()).
      return tools.get(id)?.component ?? lazyCache.get(id) ?? null;
    },

    loadComponent(id: string): Promise<Component<any> | null> {
      const tool = tools.get(id);
      if (tool?.component) return Promise.resolve(tool.component);
      const cached = lazyCache.get(id);
      if (cached) return Promise.resolve(cached);
      const inflight = lazyPending.get(id);
      if (inflight) return inflight;
      if (!tool?.componentLoader) return Promise.resolve(null);
      const p = tool.componentLoader().then((mod) => {
        lazyCache.set(id, mod.default);
        lazyPending.delete(id);
        return mod.default;
      }).catch((e) => {
        // a failed load must not poison the cache: clear pending so the next
        // attempt re-imports (transient failures — a mid-session re-optimize,
        // a dropped chunk — become retryable instead of permanent)
        lazyPending.delete(id);
        throw e;
      });
      lazyPending.set(id, p);
      return p;
    },

    getRegisteredTypes(): string[] {
      return Array.from(tools.keys());
    },

    getSettingsPanels(): Tool[] {
      return this.getEnabled().filter(t => !!t.settingsComponent);
    },
  };
}
