/**
 * the sidebars beside the main column: the [left, main, right] pane widths and each side's
 * visibility. Built per app in initApp and read from context: the page binds its panes to the
 * widths and toggles a side, a tree log reveal shows a collapsed side (tools/tree/reveal.ts),
 * and the corner-most main views host a collapsed side's expand toggle. The arithmetic is
 * sidebar-layout.ts
 */
import { derived, get, writable } from 'svelte/store';
import type { Readable, Writable } from 'svelte/store';

import { collapsedFromZero, resolveResize, toggleSidebarState } from './sidebar-layout';
import type { SidebarSide, SidebarState } from './sidebar-layout';

/** each side's collapse state */
export interface SidebarCollapsed {
  left: boolean;
  right: boolean;
}

export interface Sidebars extends Readable<SidebarState> {
  /** each side's collapse state: the corner-most main view hosts a collapsed side's expand toggle */
  collapsed: Readable<SidebarCollapsed>;
  /** collapse a visible side, expand a hidden one */
  toggle(side: SidebarSide): void;
  /** show a side: a hidden one expands, a visible one stays as it is */
  reveal(side: SidebarSide): void;
  /** a splitpane resize: the state it applied, or null when it is refused and nothing changes */
  resize(sizes: number[]): SidebarState | null;
  /** a pane's size as the splitpane lays it out or drags it */
  setWidth(index: number, width: number): void;
  /** a saved layout's widths: a side at zero width is hidden, a collapsed side restores to the default width */
  load(widths: number[]): void;
}

const DEFAULT_SIDEBAR_WIDTH: number = 20;
const DEFAULT_WIDTHS: number[] = [DEFAULT_SIDEBAR_WIDTH, 60, DEFAULT_SIDEBAR_WIDTH];

/** both sides open unless the widths give one zero width, each restoring to the default width */
function opened(widths: number[]): SidebarState {
  const visible: { leftVisible: boolean; rightVisible: boolean } = collapsedFromZero(widths, true, true);
  return {
    widths,
    leftVisible: visible.leftVisible,
    rightVisible: visible.rightVisible,
    lastLeftWidth: DEFAULT_SIDEBAR_WIDTH,
    lastRightWidth: DEFAULT_SIDEBAR_WIDTH,
  };
}

export function createSidebars(): Sidebars {
  const state: Writable<SidebarState> = writable(opened([...DEFAULT_WIDTHS]));

  function toggle(side: SidebarSide): void {
    state.set(toggleSidebarState(side, get(state)));
  }

  return {
    subscribe: state.subscribe,
    collapsed: derived(state, (current: SidebarState): SidebarCollapsed => ({ left: !current.leftVisible, right: !current.rightVisible })),
    toggle,
    reveal: (side: SidebarSide): void => {
      const current: SidebarState = get(state);
      const hidden: boolean = (side === 'left') ? !current.leftVisible : !current.rightVisible;
      if (hidden) toggle(side);
    },
    resize: (sizes: number[]): SidebarState | null => {
      const next: SidebarState | null = resolveResize(sizes, get(state));
      if (next) state.set(next);
      return next;
    },
    setWidth: (index: number, width: number): void => {
      state.update((current: SidebarState): SidebarState => {
        const widths: number[] = [...current.widths];
        widths[index] = width;
        return { ...current, widths };
      });
    },
    load: (widths: number[]): void => { state.set(opened(widths)); },
  };
}
