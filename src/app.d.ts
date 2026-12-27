// See https://kit.svelte.dev/docs/types#app
// for information about these interfaces
declare global {
  // injected by vite `define` from package.json — the single version source
  // (const.ts APP_VERSION reads it; see vite.config.ts)
  const __APP_VERSION__: string;
  namespace App {
    // interface Error {}
    // interface Locals {}
    // interface PageData {}
    // interface PageState {}
    // interface Platform {}

    // interface OptMkdn {
    //   attrs: string;      // 'caml' | 'yaml';
    //   case: string;       // 'upper' | 'lower';
    //   text: string;       // regular or [[wikitext]];
    //   indent: string;     // '2 spaces' | '4 spaces' | 'tab';
    //   whitespace: string; // 'white space' | 'snake_case' | 'kebab-case';
    // }

    // // 'bonsai tree' / 'knowledge tree'
    // // for the url '/tree/name-of-tree'
    // interface Tree {
    //   fname: string;     // the filename (basename) of the markdown file
    //   route: string;     // the route is '/tree/name-of-tree'
    //   slug: string;      // the slug is 'name-of-tree'
    //   title: string;     // the title is 'name-of-tree'
    //                      // (which is the same as the slug,
    //                      //  which is the sluggified fname -- maybe 'Name of Bonsai')
    //   markdown?: string; // the markdown is the file content
    // }
  }

  // note: 'fixed' is essentially a 'split' with a single child and a 'view' that holds 'flexRatio' info

  interface MultiplexNode {
    id: string;                                           // a unique id to track node instances
    type: 'root' | 'fixed' | 'split' | 'view';            // type of node
    name: string;                                         // name of the node (corresponds to a svelte component)
    // fixed + split
    children: MultiplexNode[];                            // array of child nodes
    // fixed + view
    flexRatio?: number;                                   // flex ratio of view size (split children add up to 100)
    // split
    splitDirection?: 'horizontal' | 'vertical' | null;    // 'horizontal' or 'vertical'
    // view
    activeItemId?: string | null;                          // id of visible document
    itemIds?: string[];                                   // array of (tab) item ids
  }

  interface MultiplexItem {
    id: string;                                           // unique identifier
    type: string;                                         // 'Editor', 'FileTree', 'Graph', etc.
    title?: string;                                       // tab title; a reopened closed tab keeps it
  }

  // fixed -- trunk
  // split -- branch
  // view  -- leaf
  // doc   -- (leaf) vein

  interface FixedNode extends MultiplexNode {
    name: 'Main' | 'SideBar';                             // name of the node -- corresponds to a svelte component
    flexRatio: number;                                    // flex ratio of view size
    children: MultiplexNode[];                            // array of child nodes
  }

  interface SplitNode extends MultiplexNode {
    splitDirection: 'horizontal' | 'vertical' | null;     // 'horizontal' or 'vertical'
    children: MultiplexNode[];                            // array of child nodes
  }

  interface ViewNode extends MultiplexNode {
    flexRatio: number;                                   // flex ratio of view size
    activeItemId: string | null;                         // id of visible document
    itemIds: string[];                                   // array of (tab) item ids
  }

  export interface ViewMenuAction {
    id: string;                                          // the view menu lists one action per id
    label: string;
    icon?: SvelteComponent | string;
    handler: () => void;
  }

  ////
  // svelte store types
  // ContextMenu type moved to $lib/gui/tools/file-tree/types.ts

  // search settings
  interface SearchSettings {
    filenameBoost: number;   // boost for filename matches (default: 3)
    bodyBoost: number;       // boost for body/content matches (default: 2)
    metadataBoost: number;   // boost for CAML/YAML metadata matches (default: 0.5)
    fuzzy: number;           // fuzzy tolerance 0–1 (default: 0.2)
    maxResults: number;      // max search results (default: 100)
  }

  // wikilink behavior settings
  interface WikilinkSettings {
    // plain click opens a new tab vs the current one (default ON —
    // unset reads as true); Cmd/Ctrl-click swaps to the current tab
    alwaysNewTab?: boolean;
    hoverPreview?: boolean;  // global hover-preview toggle (default on)
    // render link labels as 'title' attr (default) or 'filename';
    // applies everywhere labels show (rendered md + hover bars)
    linkDisplay?: import('@wikibonsai/wikirefs').HtmlTextMode;
    unlinkedMatch?: {        // how the context views scan body text for unlinked mentions
      wordBoundary?: boolean;  // whole words only (default on)
      hyphenAware?: boolean;   // treat hyphens as spaces (default on)
      stemming?: boolean;      // match inflected forms / stems (default off)
    };
  }

  interface WebLinkSettings {
    httpsOnly?: boolean;     // refuse plain http links; https + mailto still open (default off)
  }

  // global per-view preferences (applied to every instance of a view type).
  // Instance-scoped state (a tab's zoom/scroll/positions) lives in the ViewState
  // registry → multiplex.json; this is for defaults you set once.
  interface GraphViewSettings {
    kind?: string;      // 'web' | 'tree' | 'hybrid'
    dim?: string;       // '2d' | '3d' | 'ar' | 'vr'
    fix?: boolean;
    follow?: boolean;
    glow?: boolean;
    // pane toggle rides ctrl snapshots, but PERSISTS in views.hover.Graph
    // (the shared per-view hover gate) — stripped before views.graph
    // (see graph-ctrls.ts stripHoverPreviewCtrl)
    preview?: boolean;
    nodesize?: boolean;
    autosync?: boolean;
    click?: boolean;
    drag?: boolean;
    hover?: boolean;
    select?: boolean;
  }
  // daily note (the activity bar's calendar button)
  interface DailyNoteSettings {
    // doctype used to create/name the daily note (path, affixes, attrs, template).
    // The date (YYYY-MM-DD) is the base name; affixes decorate it. Default 'daily-note'.
    doctype?: string;
  }
  interface ViewSettings {
    graph?: GraphViewSettings;
    // per-view hover-preview override (toolId → enabled). Absent/true = on.
    // The global wikilinks.hoverPreview master overrides all of these when off.
    hover?: Record<string, boolean>;
  }

  // settings store
  interface Settings {
    name: string;          // vault name
    path: string;          // path to files
    theme: string;         // theme colors
    isDark: boolean;       // dark mode
    // appearance: custom accent (hex) — recolors the default-green
    // highlight family (gui/accent.ts); absent = theme default
    accent?: string;
    look?: 'classic' | 'islands'; // appearance: window look (gui/state/look.ts); absent = islands
    showHiddenFiles?: boolean; // show files outside the vault in the file tree
    activityBar?: { left: string[]; right: string[] }; // toolbar-side rails: action order per side (drag-movable)
    showLineNumbers?: boolean; // editor: show line-number gutter (default: true)
    showMinimap?: boolean;     // editor: show code-shape minimap in the right gutter (default: true)
    showFoldGutter?: boolean;  // editor: folding — chevron gutter for lists/headings/fences (default: true)
    livePreview?: boolean;     // editor: legacy live-vs-source default (superseded by editorMode; kept for old settings.json)
    editorMode?: 'edit' | 'live' | 'preview';  // editor: the GLOBAL default mode (status-bar toggle writes it)
    showWhitespace?: boolean;  // editor: render visible whitespace markers (default: false)
    closeBrackets?: boolean;   // editor: auto-close enclosures — () [] {} '' "" `` (default: true)
    boldStyle?: 'star' | 'underscore';   // editor: ⌘B marker — `**` vs `__` (default: star)
    italicStyle?: 'star' | 'underscore'; // editor: ⌘I marker — `*` vs `_` (default: star)
    autoSave?: boolean;        // editor: write edits on a debounce, a tab switch and a close (default: true); off, only an explicit save writes
    // files: close a tab whose file was deleted (default off — else the
    // "deleted" banner stays); a DIRTY deleted doc is spared (I3)
    autoCloseDeleted?: boolean;
    // files: auto-open a newly created file; active-vs-new-tab follows
    // wikilinks.alwaysNewTab (default on) (I3)
    autoOpenCreated?: boolean;
    autoOpenJot?: boolean;      // files: after a jot, open the note it landed in (default on)
    hotkeys?: Record<string, string>; // custom hotkey overrides (id → key combo), written on each rebind
    tools?: Record<string, boolean>;  // tool enabled states (tool id → enabled), written on each toggle
    search?: SearchSettings; // search tuning
    wikilinks?: WikilinkSettings; // wikilink click + hover behavior
    webLinks?: WebLinkSettings;   // what a web link in a note may open
    views?: ViewSettings;    // global per-view preferences (e.g. graph controls)
    dailyNote?: DailyNoteSettings; // daily-note doctype binding
    focusRunner?: boolean;        // multiplex: the focus-border light + graph edge pulse (default: on)
    debug?: boolean;              // general: show the console (logs) icon + dock (default: off)
    /** global master for confirmation modals (default true). When false, EVERY confirmation
     *  is silenced (auto-proceeds), regardless of the per-type toggles — mirrors the global
     *  hover-preview master. Toggled in Settings → Files → Confirmations. */
    confirmsEnabled?: boolean;
    nameConflictDefault?: string;   // a taken name: 'ask', or one of the four dialog options
    delDest?: string;               // files: where a delete sends the file, 'trash' (default) | 'rm'
    /** per confirmation modal-type → show its prompt? (default true). false = silenced
     *  (auto-proceeds with the affirmative action). Each type is an independent bucket
     *  (file-delete, dup-create, unsaved-close, …), toggled in Settings → Files. */
    confirmPrompts?: Record<string, boolean>;
    /** @deprecated legacy "don't show again" bucket (type → remembered action). Read-only
     *  for back-compat: a present entry still counts as silenced. Superseded by confirmPrompts. */
    confirmChoices?: Record<string, string>;
  }

  // documents store
  interface MkdnDoc {
    path: string;           // absolute path to file
    filename: string;       // The name of the file
    mkdn: string;           // The markdown content of the file
    isDirty: boolean;       // Flag to indicate unsaved changes
    isDeleted?: boolean;    // File was deleted from disk while open in editor
    base?: string;          // The disk bytes this buffer is based on; a save carries them
    isConflicted?: boolean; // A save was refused: no saves until the user picks a side
    isCopied?: true;        // The buffer's text is saved in a copy (Save a copy on a gone file): closing asks nothing. Present only while set
    lastModified: number;   // Timestamp of last modification
    lastSaved: number;      // Timestamp of last save to disk
  }

}

export {};
