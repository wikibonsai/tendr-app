/**
 * hotkey store — central registry for all configurable keyboard shortcuts.
 *
 * Stores default and user-customized bindings, persists to settings,
 * and provides matching logic for the global key handler
 */

import { writable, get } from 'svelte/store';
import type { Hotkey, HotkeyMap, HotkeyAction, ParsedKey, PrimaryModifier } from './types';
import type { Tool } from '../../tools/tool-contract';

// defaults

const DEFAULT_HOTKEYS: Hotkey[] = [
  // app-wide
  { id: 'global.wizard',       label: 'Wizard',           category: 'global', group: 'app',    key: 'Cmd+K',           enabled: true },
  { id: 'global.settings',     label: 'Settings',         category: 'global', group: 'app',    key: 'Cmd+,',           enabled: true },
  // app-wide: view zoom (browser-style — '+' is the Equal/plus key, '-' the Minus key)
  { id: 'global.zoomIn',       label: 'Zoom In',          category: 'global', group: 'app',    key: 'Cmd++',           enabled: true },
  { id: 'global.zoomOut',      label: 'Zoom Out',         category: 'global', group: 'app',    key: 'Cmd+-',           enabled: true },
  { id: 'global.zoomReset',    label: 'Reset Zoom',       category: 'global', group: 'app',    key: 'Cmd+0',           enabled: true },
  // file
  { id: 'global.newNote',  label: 'New Note',         category: 'global', group: 'file',   key: 'Cmd+N',           enabled: true },
  { id: 'global.save',     label: 'Save File',        category: 'global', group: 'file',   key: 'Cmd+S',           enabled: true },
  // search
  { id: 'global.searchAll',    label: 'Search Files',     category: 'global', group: 'search', tool: 'Search', key: 'Cmd+Shift+F', enabled: true },
  // multiplex: tabs
  { id: 'global.tabLeft',      label: 'Previous Tab',     category: 'global', group: 'multiplex', key: 'Cmd+Alt+ArrowLeft',  enabled: true },
  { id: 'global.tabRight',     label: 'Next Tab',         category: 'global', group: 'multiplex', key: 'Cmd+Alt+ArrowRight', enabled: true },
  { id: 'global.closeTab',     label: 'Close Tab',        category: 'global', group: 'multiplex', key: 'Cmd+W',           enabled: true },
  { id: 'global.reopenTab',    label: 'Reopen Closed Tab', category: 'global', group: 'multiplex', key: 'Cmd+Shift+T',    enabled: true },
  // multiplex: splits
  { id: 'global.splitH',       label: 'Split Horizontal', category: 'global', group: 'multiplex', key: 'Cmd+Shift+D',    enabled: true },
  { id: 'global.splitV',       label: 'Split Vertical',   category: 'global', group: 'multiplex', key: 'Cmd+Shift+E',    enabled: true },
  // multiplex: sidebars
  { id: 'global.toggleLeftSidebar',  label: 'Toggle Left Sidebar',  category: 'global', group: 'multiplex', key: 'Cmd+Shift+-', enabled: true },
  { id: 'global.toggleRightSidebar', label: 'Toggle Right Sidebar', category: 'global', group: 'multiplex', key: 'Cmd+Shift++', enabled: true },
  // multiplex: pane focus
  { id: 'global.focusViewLeft',  label: 'Focus View Left',  category: 'global', group: 'multiplex', key: 'Cmd+Alt+Shift+ArrowLeft',  enabled: true },
  { id: 'global.focusViewRight', label: 'Focus View Right', category: 'global', group: 'multiplex', key: 'Cmd+Alt+Shift+ArrowRight', enabled: true },
  { id: 'global.focusViewUp',    label: 'Focus View Up',    category: 'global', group: 'multiplex', key: 'Cmd+Alt+Shift+ArrowUp',    enabled: true },
  { id: 'global.focusViewDown',  label: 'Focus View Down',  category: 'global', group: 'multiplex', key: 'Cmd+Alt+Shift+ArrowDown',  enabled: true },
  // multiplex: workspace modes
  { id: 'global.zenMode',       label: 'Zen Mode',        category: 'global', group: 'multiplex', key: 'Cmd+Shift+9', enabled: true },
  { id: 'global.multiplexMode', label: 'Multiplex Mode',  category: 'global', group: 'multiplex', key: 'Cmd+Shift+0', enabled: true },
  // editor: navigation (global-scope, but belongs with the editor in the UI)
  { id: 'global.navBack',      label: 'Navigate Back',    category: 'global', group: 'editor', key: 'Cmd+[',   enabled: true },
  { id: 'global.navForward',   label: 'Navigate Forward', category: 'global', group: 'editor', key: 'Cmd+]',   enabled: true },
  // editor: editor-scoped
  { id: 'editor.find',         label: 'Find in File',     category: 'editor', group: 'editor', tool: 'Editor', key: 'Cmd+F',           enabled: true },
  { id: 'editor.findReplace',  label: 'Find and Replace', category: 'editor', group: 'editor', tool: 'Editor', key: 'Cmd+Alt+F',       enabled: true },
  { id: 'editor.findNext',     label: 'Find Next',        category: 'editor', group: 'editor', tool: 'Editor', key: 'Cmd+G',           enabled: true },
  { id: 'editor.findPrev',     label: 'Find Previous',    category: 'editor', group: 'editor', tool: 'Editor', key: 'Cmd+Shift+G',     enabled: true },
  { id: 'editor.closeSearch',  label: 'Close Search',     category: 'editor', group: 'editor', tool: 'Editor', key: 'Escape',          enabled: true },
  { id: 'editor.undo',         label: 'Undo',             category: 'editor', group: 'editor', tool: 'Editor', key: 'Cmd+Z',           enabled: true },
  { id: 'editor.redo',         label: 'Redo',             category: 'editor', group: 'editor', tool: 'Editor', key: 'Cmd+Shift+Z',     enabled: true },
];

/**
 * view-activation bindings, one per registry tool marked `viewHotkey`. They ship
 * UNBOUND (blank key); the user assigns their own in the Hotkeys panel. An empty key
 * never matches an event, so nothing fires until set
 */
export function viewHotkeys(tools: readonly Tool[]): Hotkey[] {
  return tools.filter(t => t.viewHotkey).map(t => ({
    id: `global.view${t.id}`, label: t.title, category: 'global', group: 'view', tool: t.id, key: '', enabled: true,
  }));
}

/**
 * one-time id renames for persisted custom bindings (current id → the id it was
 * saved under): a renamed action would otherwise silently drop the user's key.
 * Same idea as the multiplex ITEM_TYPE_RENAMES, keyed from the CURRENT side
 * because deserialize walks current bindings, not saved data
 */
const HOTKEY_ID_RENAMES: Record<string, string> = {
  'global.viewContextPhase': 'global.viewContextIntegrate',
};

// parsing

/**
 * the +/-/=/_ characters all live on two physical keys; match those by event.code so
 * layout + shift-state don't matter (browser-zoom convention)
 */
const SYMBOL_TO_CODE: Record<string, string> = {
  '+': 'Equal', '=': 'Equal', '-': 'Minus', '_': 'Minus',
};

/** normalize a display key string to its components */
export function parseKeyCombo(combo: string): ParsedKey {
  const modAlias: Record<string, 'meta' | 'ctrl' | 'alt' | 'shift'> = {
    Cmd: 'meta', Meta: 'meta', Ctrl: 'ctrl', Alt: 'alt', Option: 'alt', Shift: 'shift',
  };
  const mods = { meta: false, ctrl: false, alt: false, shift: false };
  // strip whitespace, then peel leading "Modifier+" tokens off the front. Whatever remains
  // is the key — which may itself be '+', '-', or '=', so we can't naively split('+').
  let rest: string = combo.replace(/\s+/g, '');
  let stripped = true;
  while (stripped) {
    stripped = false;
    for (const name of Object.keys(modAlias)) {
      const prefix: string = name + '+';
      if (rest.startsWith(prefix) && rest.length > prefix.length) {
        mods[modAlias[name]] = true;
        rest = rest.slice(prefix.length);
        stripped = true;
        break;
      }
    }
  }
  return { meta: mods.meta, ctrl: mods.ctrl, alt: mods.alt, shift: mods.shift, key: rest.toLowerCase() };
}

/** the primary modifier for a user agent: Ctrl on Windows and Linux, Cmd (metaKey) everywhere else */
export function primaryModifier(userAgent: string): PrimaryModifier {
  return /Windows|Linux|X11/.test(userAgent) ? 'ctrl' : 'meta';
}

/** this host's primary modifier */
const PRIMARY: PrimaryModifier = primaryModifier(typeof navigator !== 'undefined' ? navigator.userAgent : '');

/** whether the primary modifier is down on the event */
function primaryDown(event: KeyboardEvent, primary: PrimaryModifier): boolean {
  return primary === 'meta' ? event.metaKey : event.ctrlKey;
}

/**
 * check whether a keyboard event matches a key combo string. The combo's `Cmd` and `Ctrl`
 * tokens both name the primary modifier (metaKey on macOS, ctrlKey on Windows and Linux)
 */
export function matchesEvent(event: KeyboardEvent, combo: string, primary: PrimaryModifier = PRIMARY): boolean {
  const parsed: ParsedKey = parseKeyCombo(combo);
  if (!parsed.key) return false;   // blank/unbound never matches
  const eventKey: string = event.key.toLowerCase();

  // macOS Alt+key produces special characters
  const altKeyVariants: Record<string, string> = { 'f': 'ƒ', 'd': '∂', 'b': '∫' };
  // macOS Shift+number produces symbols
  const shiftNumberVariants: Record<string, string> = {
    '1': '!', '2': '@', '3': '#', '4': '$', '5': '%',
    '6': '^', '7': '&', '8': '*', '9': '(', '0': ')',
  };

  const physicalCode: string | undefined = SYMBOL_TO_CODE[parsed.key];
  const keyMatches: boolean = physicalCode
    // +/-/= : match the physical key; the shift flag below keeps Cmd+- (zoom) distinct
    // from Cmd+Shift+- (sidebar), and lets Cmd++ mean the plus key without a lone-shift trap.
                            ? event.code === physicalCode
                            : eventKey === parsed.key
                              || (parsed.alt && altKeyVariants[parsed.key] === eventKey)
                              || (parsed.shift && shiftNumberVariants[parsed.key] === eventKey);

  return keyMatches
      && (primaryDown(event, primary) === (parsed.meta || parsed.ctrl))
      && (event.altKey === parsed.alt)
      && (event.shiftKey === parsed.shift);
}

/** convert a keyboard event to a combo string (for recording); the primary modifier records as `Cmd` */
export function eventToCombo(event: KeyboardEvent, primary: PrimaryModifier = PRIMARY): string | null {
  // ignore lone modifier keys
  if (['Meta', 'Control', 'Alt', 'Shift'].includes(event.key)) return null;

  const parts: string[] = [];
  if (primaryDown(event, primary)) parts.push('Cmd');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');

  let key: string = event.key;
  // normalize macOS Alt-produced characters back
  if (event.altKey) {
    const reverseAlt: Record<string, string> = { 'ƒ': 'F', '∂': 'D', '∫': 'B' };
    if (reverseAlt[key]) key = reverseAlt[key];
  }
  // normalize macOS Shift+number symbols back to numbers
  if (event.shiftKey) {
    const reverseShiftNum: Record<string, string> = {
      '!': '1', '@': '2', '#': '3', '$': '4', '%': '5',
      '^': '6', '&': '7', '*': '8', '(': '9', ')': '0',
    };
    if (reverseShiftNum[key]) key = reverseShiftNum[key];
  }
  // capitalize single letters
  if (key.length === 1) key = key.toUpperCase();

  parts.push(key);
  return parts.join('+');
}

/** format a key combo for display, using the platform's modifier names (Cmd and Option, or Ctrl and Alt) */
export function formatCombo(combo: string, primary: PrimaryModifier = PRIMARY): string {
  if (primary === 'meta') {
    return combo.replace(/\bAlt\b/g, 'Option')
                .replace(/\bCtrl\b/g, 'Cmd');
  } else {
    return combo.replace(/\bCmd\b/g, 'Ctrl')
                .replace(/\bOption\b/g, 'Alt');
  }
}

// recording state

/** when true, all keybinding actions are suppressed (hotkey recording in progress) */
export const isRecording = writable(false);

// store

const actions: Map<string, HotkeyAction> = new Map();

function createKeybindingStore() {
  // bindings the app defines at runtime (from the tool registry); they count as defaults
  let defined: Hotkey[] = [];
  const defaults = (): Hotkey[] => [...DEFAULT_HOTKEYS, ...defined];

  const { subscribe, set, update } = writable<Hotkey[]>(
    DEFAULT_HOTKEYS.map(b => ({ ...b })),
  );

  return {
    subscribe,

    /**
     * add runtime default bindings. Re-defining an id replaces it and keeps its live key.
     * Throws if an id belongs to a static default: one action, one owner
     */
    define(bindings: Hotkey[]): void {
      const clash: Hotkey | undefined = bindings.find(b => DEFAULT_HOTKEYS.some(d => d.id === b.id));
      if (clash) throw new Error(`hotkeys.define: '${clash.id}' is already a static default binding`);
      const ids: Set<string> = new Set(bindings.map(b => b.id));
      defined = [...defined.filter(b => !ids.has(b.id)), ...bindings.map(b => ({ ...b }))];
      update(current => {
        const live: Map<string, Hotkey> = new Map(current.map(b => [b.id, b]));
        const kept: Hotkey[] = current.filter(b => !ids.has(b.id));
        return [...kept, ...bindings.map(b => ({ ...b, key: live.get(b.id)?.key ?? b.key }))];
      });
    },

    /** register an action handler for a keybinding id */
    register(id: string, handler: HotkeyAction): void {
      actions.set(id, handler);
    },

    /** unregister an action handler */
    unregister(id: string): void {
      actions.delete(id);
    },

    /** get the action handler for a keybinding id */
    getAction(id: string): HotkeyAction | undefined {
      return actions.get(id);
    },

    /** get current key combo for an action id */
    getKey(id: string): string {
      const bindings: Hotkey[] = get({ subscribe });
      return bindings.find(b => b.id === id)?.key || '';
    },

    /** update the key combo for a binding */
    setKey(id: string, newKey: string): void {
      update(bindings => bindings.map(b =>
                                        b.id === id ? { ...b, key: newKey } : b,
                                      ));
    },

    /** reset a single binding to its default */
    resetKey(id: string): void {
      const defaultBinding: Hotkey | undefined = defaults().find(b => b.id === id);
      if (defaultBinding) {
        update(bindings => bindings.map(b =>
                                          b.id === id ? { ...b, key: defaultBinding.key } : b,
                                        ));
      }
    },

    /** reset all bindings to defaults */
    resetAll(): void {
      set(defaults().map(b => ({ ...b })));
    },

    /**
     * check for duplicate key combos. Returns the conflicting binding id or null.
     * A blank key is unbound, not a combo, so it never conflicts
     */
    findConflict(id: string, newKey: string): string | null {
      if (!newKey) return null;
      const bindings: Hotkey[] = get({ subscribe });
      const conflict: Hotkey | undefined = bindings.find(
        b => b.id !== id && b.enabled && b.key === newKey,
      );
      return conflict?.id || null;
    },

    /** serialize user-customized bindings for persistence. Only saves changes from defaults */
    serialize(): HotkeyMap {
      const bindings: Hotkey[] = get({ subscribe });
      const custom: HotkeyMap = {};
      for (const binding of bindings) {
        const defaultBinding: Hotkey | undefined = defaults().find(b => b.id === binding.id);
        if (defaultBinding && binding.key !== defaultBinding.key) {
          custom[binding.id] = binding.key;
        }
      }
      return custom;
    },

    /** restore user-customized bindings from saved data */
    deserialize(data: HotkeyMap): void {
      update(bindings => bindings.map(b => ({
        ...b,
        key: data[b.id] || data[HOTKEY_ID_RENAMES[b.id] ?? ''] || b.key,
      })));
    },

    /** get all default bindings (for reference in UI) */
    getDefaults(): Hotkey[] {
      return defaults().map(b => ({ ...b }));
    },
  };
}

export const hotkeys = createKeybindingStore();
