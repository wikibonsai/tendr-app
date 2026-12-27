/** display group for the Hotkeys settings pane (independent of dispatch scope) */
export type HotkeyGroup = 'app' | 'multiplex' | 'view' | 'editor' | 'file' | 'search';

/** a keyboard shortcut binding */
export interface Hotkey {
  /** unique action identifier, e.g. 'editor.find' */
  id: string;
  /** human-readable label for settings UI */
  label: string;
  /**
   * dispatch scope: 'global' fires at the window level, 'editor' only within the
   * editor. Determines WHERE the handler matches it — not how it's displayed
   */
  category: 'global' | 'editor';
  /**
   * display group in the Hotkeys settings pane (Multiplex, View, Editor, …), independent
   * of `category`: e.g. Navigate Back is global-scope but shown under Editor
   */
  group: HotkeyGroup;
  /**
   * owning tool id (e.g. 'Editor', 'Knowtree'): also lists this binding in that tool's
   * settings panel, synced with the main Hotkeys tab; omit for app-wide bindings
   */
  tool?: string;
  /** key combo string, e.g. 'Cmd+K', 'Cmd+Shift+F' */
  key: string;
  /** whether this binding is currently active */
  enabled: boolean;
}

/** serializable keybinding map (id → key combo string) */
export type HotkeyMap = Record<string, string>;

/**
 * action handler called when a keybinding fires. May be async (e.g. a handler that
 * awaits a confirm dialog); the dispatcher attaches a reporting catch to its promise
 */
export type HotkeyAction = () => void | Promise<void>;

/**
 * the primary modifier a combo's `Cmd` and `Ctrl` tokens both name: the Cmd key (metaKey)
 * on macOS, the Ctrl key (ctrlKey) on Windows and Linux
 */
export type PrimaryModifier = 'meta' | 'ctrl';

/** a key event parsed into its components */
export interface ParsedKey {
  meta: boolean;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}
