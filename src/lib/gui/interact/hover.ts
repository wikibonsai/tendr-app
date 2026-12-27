/**
 * shared link-hover service — ONE hover mechanism for every wikilink surface
 * (editor content, editor banners, DocItem, Knowtree, …). A surface calls
 * show(filename, x, y) / hide() on its link elements; a single HoverHost renders
 * the rich preview for resolved targets and the ZombieHint for creatable ones.
 *
 * Resolution (`describeRef`) lives on the caudex-index; this owns the shared *state*,
 * the timing and the gates; HoverHost owns the *render*. The gates are read from the
 * settings store: the Wikilinks master and each view's own toggle
 */

import { get, writable } from 'svelte/store';
import type { Readable, Unsubscriber, Writable } from 'svelte/store';

import type { kernel } from '@wikibonsai/synth-core';
import type * as synthesis from '@wikibonsai/synth-core';

import type { Tool } from '../tools/tool-contract';

/**
 * the Svelte context key that is truthy inside a HoverPreview subtree. Wikilinks read it to
 * suppress their own hover previews so a preview can't spawn previews recursively
 */
export const IN_HOVER_PREVIEW = Symbol('in-hover-preview');

/**
 * a view's per-view hover gate: the saved toggle, else the tool's own default.
 * Only tools that declare `hover` have a toggle
 */
export function hoverViewGate(s: Settings, tool: Tool): boolean {
  return s.views?.hover?.[tool.id] ?? tool.hover === 'on';
}

/** minimal caudex surface the hover service needs */
export interface HoverCaudex {
  describeRef(name: string): synthesis.ResolvedNode;
  fileContents(): Record<string, string>;
}

export interface HoverDeps {
  /** resolves a link target and serves its file content */
  caudex: HoverCaudex;
  /**
   * the Wikilinks master and the per-view gates. While anything reads the hover state, a
   * change that closes the gate of the view showing a preview retracts it
   */
  settings: Readable<Settings>;
  /** the registered tool with this id: a tool that declares `hover` has a per-view gate */
  tool: (id: string) => Tool | undefined;
}

export interface HoverState {
  visible: boolean;
  filename: string;
  x: number;
  y: number;
  nodeState: kernel.NodeState;   // live | zombie | void
  content: string;        // raw file content for resolved targets ('' otherwise)
  header: string | null;  // a #header fragment to scroll the preview to (null = top)
}

export interface HoverService extends Readable<HoverState> {
  /**
   * begin showing the hover for a link target at cursor (x,y); debounced.
   * Pass the caller's view tool id so the service can honor that view's per-view
   * toggle; omit for surfaces with no view
   */
  show(filename: string, x: number, y: number, toolId?: string, header?: string | null): void;
  /** begin hiding (debounced, so the cursor can travel onto the card) */
  hide(): void;
  /** cursor entered the card itself — keep it alive */
  keepAlive(): void;
  /** cursor left the card — resume hiding */
  releaseAlive(): void;
}

const EMPTY: HoverState = { visible: false, filename: '', x: 0, y: 0, nodeState: 'void', content: '', header: null };
const SHOW_DELAY = 300;
const HIDE_DELAY = 250;

export function createHoverService(deps: HoverDeps): HoverService {
  const { caudex } = deps;
  let showTimer: ReturnType<typeof setTimeout> | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let onCard = false;
  // the view currently showing a preview, so a later gate can retract it.
  let activeView: string | undefined;

  const clearShow = () => { if (showTimer) { clearTimeout(showTimer); showTimer = null; } };
  const clearHide = () => { if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; } };

  // while the hover state is read (HoverHost), follow the settings: a closed gate retracts the preview
  const store: Writable<HoverState> = writable<HoverState>({ ...EMPTY }, (): Unsubscriber =>
    deps.settings.subscribe((s: Settings): void => { if (!opens(s, activeView)) retract(); }));

  // the Wikilinks master (default on), then the view's own gate when its tool declares `hover`
  function opens(s: Settings, toolId: string | undefined): boolean {
    if (s.wikilinks?.hoverPreview === false) return false;
    const tool: Tool | undefined = toolId ? deps.tool(toolId) : undefined;
    return !tool?.hover || hoverViewGate(s, tool);
  }

  function retract(): void {
    clearShow();
    clearHide();
    store.set({ ...EMPTY });
  }

  function show(filename: string, x: number, y: number, toolId?: string, header?: string | null): void {
    if (!filename || !opens(get(deps.settings), toolId)) return;
    activeView = toolId;
    clearHide();
    clearShow();
    showTimer = setTimeout(() => {
      const link = caudex.describeRef(filename);
      const content = link.uri ? (caudex.fileContents()[link.uri] ?? '') : '';
      store.set({ visible: true, filename, x, y, nodeState: link.state, content, header: header ?? null });
    }, SHOW_DELAY);
  }

  function hide(): void {
    clearShow();
    clearHide();
    hideTimer = setTimeout(() => {
      if (!onCard) store.update(s => ({ ...s, visible: false }));
    }, HIDE_DELAY);
  }

  function keepAlive(): void { onCard = true; clearHide(); }
  function releaseAlive(): void { onCard = false; hide(); }

  return { subscribe: store.subscribe, show, hide, keepAlive, releaseAlive };
}
