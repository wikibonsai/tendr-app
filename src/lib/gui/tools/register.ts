/**
 * register all built-in tools with the ToolAdapter.
 * Called once at app startup
 */

import type { ToolAdapter } from './tool-adapter';
import { ICONS } from './tool-icons';

// components
import Editor from './editor/Editor.svelte';
import FileTree from './tree/file/FileTreeView.svelte';
// Graph is LAZY (registered via componentLoader below): its module imports treehouze
// (A-Frame + THREE, ~7.6MB) — keeping it a static import here loads all of that at startup
// even when the graph view is never opened. See tool-contract `componentLoader`.
import Search from './search/Search.svelte';
import Outline from './outline/Outline.svelte';
import Tags from './tags/Tags.svelte';
import Knowtree from './tree/know/Knowtree.svelte';
import ContextFore from './context/views/ContextFore.svelte';
import ContextBack from './context/views/ContextBack.svelte';
import ContextPhase from './context/views/ContextPhase.svelte';
import Media from './file-viewer/FileViewer.svelte';

// per-view settings panels (contribute a settings tab via settingsComponent)
import EditorSettings from './editor/EditorSettings.svelte';
import FileTreeSettings from './tree/file/FileTreeSettings.svelte';
import KnowtreeSettings from './tree/know/KnowtreeSettings.svelte';
import DailyNoteSettings from './daily/DailyNoteSettings.svelte';
import JotSettings from './jot/JotSettings.svelte';

export function registerBuiltinTools(toolAdapter: ToolAdapter): void {
  toolAdapter.register({
    id: 'Editor',
    title: 'Editor',
    viewHotkey: true,
    hover: 'on',
    zen: true,
    descr: 'Read and write your notes.',
    tag: 'editor-view',
    icon: ICONS.editor,
    component: Editor,
    settingsComponent: EditorSettings,
    defaultState: () => ({ scrollTop: 0 }),
  });

  toolAdapter.register({
    id: 'FileTree',
    title: 'File Tree',
    viewHotkey: true,
    hover: 'off',
    descr: 'Browse your vault as files and folders.',
    tag: 'file-tree-view',
    icon: ICONS.fileTree,
    component: FileTree,
    settingsComponent: FileTreeSettings,
    defaultState: () => ({ expandedPaths: [], scrollTop: 0 }),
  });

  toolAdapter.register({
    id: 'Graph',
    title: 'Graph',
    viewHotkey: true,
    hover: 'on',
    zen: true,
    descr: 'Explore your notes as a link graph.',
    tag: 'graph-view',
    icon: ICONS.graph,
    // lazy — treehouze/A-Frame/THREE load on first open, not at startup.
    // NO window.THREE guard by design: treehouze owns its own r150; feeding it the
    // app's three skews renderer-vs-geometry and crashes the graph. See
    // base.spec.ts + memory treehouze-three-version-lock.
    componentLoader: () => import('./graph/Graph.svelte'),
    defaultState: () => ({}),
  });

  toolAdapter.register({
    id: 'Search',
    title: 'Search Files',
    viewHotkey: true,
    descr: 'Full-text search across your vault.',
    tag: 'search-view',
    icon: ICONS.search,
    component: Search,
    defaultState: () => ({ query: '' }),
  });

  toolAdapter.register({
    id: 'Outline',
    title: 'Outline',
    viewHotkey: true,
    descr: "Jump around the current note's headings.",
    tag: 'outline-view',
    icon: ICONS.outline,
    component: Outline,
    defaultState: () => ({ scrollTop: 0 }),
  });

  toolAdapter.register({
    id: 'Tags',
    title: 'Tags',
    viewHotkey: true,
    descr: 'Browse and jump to your #tags.',
    tag: 'tags-view',
    icon: ICONS.tags,
    component: Tags,
    defaultState: () => ({ scrollTop: 0 }),
  });

  toolAdapter.register({
    id: 'Knowtree',
    title: 'Knowledge Tree',
    viewHotkey: true,
    hover: 'off',
    descr: "Navigate the vault's knowledge tree.",
    tag: 'knowtree-view',
    icon: ICONS.knowtree,
    component: Knowtree,
    settingsComponent: KnowtreeSettings,
    defaultState: () => ({ scrollTop: 0 }),
  });

  // focused web-context lenses — each a standalone view over ContextRefs
  toolAdapter.register({
    id: 'ContextFore',
    title: 'Context (Fore)',
    viewHotkey: true,
    hover: 'on',
    descr: 'Forward references, outgoing wikirefs, from the current doc.',
    tag: 'context-fore-view',
    icon: ICONS.linkFore,
    component: ContextFore,
    defaultState: () => ({ scrollTop: 0 }),
  });

  toolAdapter.register({
    id: 'ContextBack',
    title: 'Context (Back)',
    viewHotkey: true,
    hover: 'on',
    descr: 'Backward references, incoming wikirefs, to the current doc.',
    tag: 'context-back-view',
    icon: ICONS.linkBack,
    component: ContextBack,
    defaultState: () => ({ scrollTop: 0 }),
  });

  toolAdapter.register({
    id: 'ContextPhase',
    title: 'Context (Phase)',
    viewHotkey: true,
    hover: 'on',
    descr: 'Where docs stand on the road to full graph integration: zombies, isolates, orphans, spurs.',
    tag: 'context-phase-view',
    icon: ICONS.linkHybrid,
    component: ContextPhase,
    defaultState: () => ({ scrollTop: 0 }),
  });

  toolAdapter.register({
    id: 'Media',
    title: 'Media',
    descr: 'Preview PDFs, image, audio, video, and other media.',
    tag: 'media-view',
    icon: ICONS.media,
    component: Media,
    defaultState: () => ({}),
  });

  // daily note — a first-class tool with NO view component: the activity bar's
  // calendar button + gui/daily.ts own the behavior; registering it here gives it
  // the standard Tools settings tab (doctype binding) via settingsComponent.
  toolAdapter.register({
    id: 'DailyNote',
    title: 'Daily Note',
    descr: "Create and open today's daily note.",
    tag: 'daily-note-tool',
    icon: ICONS.daily,
    settingsComponent: DailyNoteSettings,
  });

  // jot — a first-class tool with NO view component: the activity bar's jot button opens the
  // wizard seeded with `> jot `; registering it here gives it the standard Tools settings tab
  // (the [jot] config.toml fields) via settingsComponent.
  toolAdapter.register({
    id: 'Jot',
    title: 'Jot',
    descr: 'Quick-capture a line to a note (inbox or daily), or to a named note.',
    tag: 'jot-tool',
    icon: ICONS.jot,
    settingsComponent: JotSettings,
  });
}
