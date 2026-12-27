<script lang='ts'>
  import { onMount, onDestroy, tick } from 'svelte';
  import { get } from 'svelte/store';
  import type { Readable, Writable } from 'svelte/store';
  import { setupMarkdownIt } from '$lib/gui/markdown/markdownit-setup';
  import type MarkdownIt from 'markdown-it';
  import { activateLink } from '$lib/gui/interact/wikilinks';
  import { getCaudexSignals, getDocuments, getSettings, getPlatform, getNavigate, getSynth, getHover, getToasts, getConfirm, getFileConflicts, getFileOps, getIsDark, getGlobalEditorMode, getCustomViewActions, getOpenViewMenu } from '$lib/gui/context';
  import { closeGuardDocs, saveTab } from '$lib/gui/close-tab';
  import type { AppFileOps } from '$lib/gui/synth-adapters';
  import { useHost, type ToolHostCtx } from '$lib/gui/tools/tool-view-state.svelte';
  import { doctypeHoverStyle } from '$lib/gui/interact/hover-highlight';
  import { makeResolveMkdnHeader } from '$lib/gui/state';
  import type { ViewActionStore } from '$lib/gui/state';
  import { resolveEditorMode } from './util/mode';
  import { titleLine } from './util/doc-title';
  import { createConflictActions, type ConflictActions } from './conflict';
  import { useTabMode, broadcastDefaultMode, type TabMode } from './util/tab-mode.svelte';
  import type { FileConflict, GlobalEditorMode } from '$lib/gui/state';
  import { twine } from '@wikibonsai/synth-core';
  import { almanac } from '@wikibonsai/synth-core';
  import { wikirefs } from '@wikibonsai/synth-core';
  import { useEditorPreviewCache } from './preview/use-preview-cache.svelte';
  import MarkdownPreview from './preview/MarkdownPreview.svelte';
  import AncestorBar from './bars/AncestorBar.svelte';
  import ChildrenBar from './bars/ChildrenBar.svelte';

  const platform = getPlatform();
  const toasts = getToasts();
  const caudex = getCaudexSignals();
  const documents = getDocuments();
  const settings = getSettings();
  const fileOps: AppFileOps = getFileOps();
  const navigate = getNavigate();
  const synth = getSynth();
  const isDark: Readable<boolean> = getIsDark();
  const confirm = getConfirm();
  const fileConflicts: Writable<FileConflict[]> = getFileConflicts();
  const customViewActions: ViewActionStore = getCustomViewActions();
  const openViewMenu: Writable<string | null> = getOpenViewMenu();
  const globalEditorMode: Writable<GlobalEditorMode | null> = getGlobalEditorMode();
  const editorCommands = createEditorCommands({ cmd: synth.cmd, confirm, fail: toasts.fail });
  const hover = getHover();
  // the host's tool id picks its per-view hover toggle; zen hosts it fullscreen
  const host: ToolHostCtx | null = useHost();
  const hoverView: string | undefined = host?.tool.id;
  const fullscreen: boolean = host?.zen ?? false;
  import { canGoBack, canGoForward } from './util/navstack';
  import CodeMirrorEditor from './codemirror/CodeMirrorEditor.svelte';
  import type { EditorContextAction } from './codemirror/cm-wikilink-events';
  import ContextMenu, { type MenuEntry } from '$lib/gui/components/widget/ContextMenu.svelte';
  import RenameInput from './RenameInput.svelte';
  import { createEditorCommands, type RenameKind } from './commands';
  import { createViewActions, addViewActions } from './view-actions';
  import EditIcon from '$lib/gui/components/icons/EditIcon.svelte';
  import BookIcon from '$lib/gui/components/icons/BookIcon.svelte';
  import { log } from '$lib/system/logger';

  // one markdown-it instance for the preview pane, built lazily. the resolvers close over
  // `describe`, which reads live caudex.
  let previewMd: MarkdownIt | null = null;
  function getPreviewMd(): MarkdownIt {
    return previewMd ??= setupMarkdownIt({
      describe: synth.caudex.describeRef,
      vaultPath: () => (get(settings) as any)?.path || '',
      linkDisplay: () => (get(settings) as Settings).wikilinks?.linkDisplay,
      resolveMkdnHeader: makeResolveMkdnHeader(() => synth.caudex.inst()),
    });
  }

  interface Props {
    activeItemId: string;
  }

  let { activeItemId }: Props = $props();

  // editor mode is PER TAB, saved with the tab (see util/tab-mode):
  //   edit    = raw source
  //   live    = live edit (atomic-editor conceal/reveal + table widgets)
  //   preview = rendered markdown-it pane
  // the livePreview setting picks the DEFAULT mode for tabs that haven't chosen.
  type EditorMode = 'edit' | 'live' | 'preview';
  const tabMode: TabMode = useTabMode();
  let mode: EditorMode = $derived(resolveEditorMode(
    tabMode.choice,
    $globalEditorMode?.mode,
    ($settings as Settings).editorMode,
    ($settings as Settings).livePreview,
  ));
  let showPreview: boolean = $derived(mode === 'preview');

  // conflict banner — shows when a dirty file is modified externally
  let conflict: FileConflict | null = $derived.by(() => {
    const doc = $documents[activeItemId];
    if (!doc?.path) return null;
    return $fileConflicts.find((c: FileConflict) => c.itemId === activeItemId) ?? null;
  });

  const conflictActions: ConflictActions = createConflictActions({
    documents,
    read: (uri: string): Promise<{ content: string }> => synth.cmd.read(uri, { as: 'uri' }),
    stat: platform.fs.stat,
    conflicts: fileConflicts,
    fail: toasts.fail,
  });
  const reloadFromDisk = (): Promise<void> => conflictActions.reloadFromDisk(activeItemId);
  const keepLocal = (): Promise<void> => conflictActions.keepLocal(activeItemId);
  const caudexRevision = caudex.revision;

  // filename → display label per the global setting (title vs filename). Reactive on the
  // setting AND caudex, so the ancestor/children bars re-label live on a toggle or a title
  // edit. A fresh fn ref per change forces the bars to re-render + re-measure their clamp.
  const linkLabel = $derived.by(() => {
    const _rev = $caudexRevision;
    return wikirefs.getHtmlTextResolver((f: string) => synth.caudex.describeRef(f).title, () => ($settings as Settings).wikilinks?.linkDisplay);
  });

  // the active doc's crumb label, the trailing (bold) ancestor crumb (util/doc-title): the
  // index label in the display mode every crumb honors; a doc flagged deleted reads its buffer
  const docTitle = $derived.by(() => {
    const _rev = $caudexRevision;
    return titleLine($documents[activeItemId], linkLabel, () => ($settings as Settings).wikilinks?.linkDisplay);
  });

  // knowtree ancestors for breadcrumbs
  let ancestors = $derived.by(() => {
    const _rev = $caudexRevision;
    const cdx = synth.caudex.inst();
    if (!cdx) return [];
    const doc = $documents[activeItemId];
    if (!doc?.filename) return [];
    const fname: string = twine.stripMdExt(doc.filename);
    const node = cdx.find('filename', fname);
    if (!node) return [];
    return (cdx.ancestors(node.id, { payload: 'filename' }) as string[]) || [];
  });

  // knowtree children for bottom bar
  let children = $derived.by(() => {
    const _rev = $caudexRevision;
    const cdx = synth.caudex.inst();
    if (!cdx) return [];
    const doc = $documents[activeItemId];
    if (!doc?.filename) return [];
    const fname: string = twine.stripMdExt(doc.filename);
    const node = cdx.find('filename', fname);
    if (!node) return [];
    return (cdx.children(node.id, { payload: 'filename' }) as string[]) || [];
  });

  // the ancestor + children strips own their own measurement/clamp now
  // (bars/AncestorBar, bars/ChildrenBar). The host keeps only the per-tab
  // expansion state — reset on file switch below, bound into each bar.
  let crumbsExpanded: boolean = $state(false);
  let childrenExpanded: boolean = $state(false);

  // expansion is a per-file glance, not a setting — reset on switch
  $effect(() => {
    const _id = activeItemId;
    crumbsExpanded = false;
    childrenExpanded = false;
  });

  // the MarkdownPreview instance (bind:this) — the host flushes its scroll before hiding it
  let previewComp: { saveScroll: () => void; focus: () => void } | undefined = $state();

  // preview shares scroll state with the CodeMirror pane, which keys per FILE
  // (see CodeMirrorEditor's scrollStateKey) — same key here or the link breaks; passed to
  // MarkdownPreview as `fileKey`, which owns save/restore against the shared ViewState.
  function fileKeyOf(itemId: string): string {
    const doc = $documents[itemId];
    return 'file:' + (doc?.path || doc?.filename || '');
  }
  function editorFileKey(): string {
    return fileKeyOf(activeItemId);
  }

  function setMode(next: EditorMode): void {
    if (next === mode) return;
    if (mode === 'preview') {
      // leaving preview → persist its scroll so edit/live restores the match
      // (leaving edit is handled by CodeMirror's onDestroy save).
      previewComp?.saveScroll();
    }
    if (next === 'preview') {
      // entering preview → render immediately if the cache is stale, so a burst of
      // typing then a toggle shows the latest content (bypasses the background debounce)
      previewCache.ensurePreviewFresh();
    }
    tabMode.choose(next);
    // focus the fresh preview so its find hotkeys (Cmd+F) reach it without a click first
    if (next === 'preview') {
      tick().then(() => previewComp?.focus()).catch((e: unknown) => log.scope('editor').error('failed to focus the preview:', e));
    }
  }

  // DOUBLE-CLICK a mode button = make it the app default: persist
  // (settings.editorMode) + broadcast so every open tab adopts it now
  // (per-tab choices may diverge again afterwards). No standalone button —
  // a sibling glyph reads as a fourth mode; the green tint on the default
  // mode is the whole indicator.
  function setDefaultMode(target: EditorMode): void {
    broadcastDefaultMode(globalEditorMode, target);
    ($settings as Settings).editorMode = target;
  }

  // preview render/cache orchestration (see preview/use-preview-cache) — owns
  // previewHtml/previewHtmlKey + the cache-sync effect; deps read the live stores/props.
  const previewCache = useEditorPreviewCache({
    getActiveItemId: () => activeItemId,
    getDoc: (id) => $documents[id],
    getRevision: () => $caudexRevision,
    getShowPreview: () => showPreview,
    fileKeyOf,
    buildRenderDeps: () => ({
      md: getPreviewMd(),
      openAttr: synth.config.openAttr(),
      describe: synth.caudex.describeRef,
      read: (uri: string): Promise<{ content: string }> => synth.cmd.read(uri, { as: 'uri' }),
    }),
  });

  // creatable (zombie/missing) → banner ancestor/child links get zombie styling.
  function linkCreatable(nm: string): boolean {
    return almanac.isCreatable(synth.caudex.describeRef(nm).state);
  }

  // editor context menu state
  let ctxMenuVisible: boolean = $state(false);
  let ctxMenuX: number = $state(0);
  let ctxMenuY: number = $state(0);
  let ctxMenuTargetType: 'wikilink' | 'header' | 'caml-key' | 'yaml-key' | null = $state(null);
  let ctxMenuTargetText: string = $state('');
  let ctxMenuTargetFilename: string = $state('');

  // rename input state
  let renameVisible: boolean = $state(false);
  let renameX: number = $state(0);
  let renameY: number = $state(0);
  let renameValue: string = $state('');
  let renameLabel: string = $state('Rename');
  let renameAction: RenameKind | null = $state(null);
  let renameHeaderFilename: string = $state('');

  function handleContextAction(detail: EditorContextAction): void {
    ctxMenuX = detail.x;
    ctxMenuY = detail.y;
    ctxMenuTargetType = detail.type;
    ctxMenuTargetText = detail.text;
    ctxMenuTargetFilename = detail.filename || '';
    ctxMenuVisible = true;
  }

  // context-menu items — one rename action per right-clicked target kind.
  let editorCtxItems: MenuEntry[] = $derived.by(() => {
    switch (ctxMenuTargetType) {
      case 'wikilink': return [{ label: 'Rename Filename', onclick: (): void => handleContextMenuAction('rename-file') }];
      case 'header': return [{ label: 'Rename Header', onclick: (): void => handleContextMenuAction('rename-header') }];
      case 'caml-key':
      case 'yaml-key': return [{ label: 'Rename Attribute', onclick: (): void => handleContextMenuAction('rename-attr') }];
      default: return [];
    }
  });

  function handleContextMenuAction(action: string): void {
    if (action === 'rename-file') {
      renameAction = 'rename-file';
      renameValue = ctxMenuTargetText;
      renameLabel = 'Rename Filename';
      renameX = ctxMenuX;
      renameY = ctxMenuY;
      renameVisible = true;
    } else if (action === 'rename-header') {
      renameAction = 'rename-header';
      renameValue = ctxMenuTargetText;
      renameHeaderFilename = ctxMenuTargetFilename;
      renameLabel = 'Rename Header';
      renameX = ctxMenuX;
      renameY = ctxMenuY;
      renameVisible = true;
    } else if (action === 'rename-attr') {
      renameAction = 'rename-attr';
      renameValue = ctxMenuTargetText;
      renameLabel = 'Rename Attribute';
      renameX = ctxMenuX;
      renameY = ctxMenuY;
      renameVisible = true;
    }
  }

  async function handleRenameConfirm(newValue: string): Promise<void> {
    // confirmRename tells the user about a failure itself, so RenameInput's void onconfirm drops nothing
    if (renameAction) {
      await editorCommands.confirmRename(renameAction, renameValue, newValue, { headerFilename: renameHeaderFilename });
    }
    renameAction = null;
  }

  // thin adapter over the shared hover service — CM emits {filename,x,y} on a wikilink
  // mouseover and null on mouseout; the host renders the preview/hint.
  function handleHover(detail: { filename: string; x: number; y: number; header?: string | null } | null): void {
    if (!detail) { hover.hide(); return; }
    hover.show(detail.filename, detail.x, detail.y, hoverView, detail.header);
  }

  // navigation stack — reactive checks for back/forward availability
  let hasBack = $derived.by(() => {
    const _docs = $documents; // re-check when doc changes
    return canGoBack(activeItemId);
  });
  let hasForward = $derived.by(() => {
    const _docs = $documents;
    return canGoForward(activeItemId);
  });

  async function handleNavBack(): Promise<void> {
    await navigate.navigateStack('back');
  }

  async function handleNavForward(): Promise<void> {
    await navigate.navigateStack('forward');
  }

  const viewActions: ViewMenuAction[] = createViewActions({
    save: handleSave,
    docPath: (): string | undefined => $documents[activeItemId]?.path,
    closeMenu: (): void => { openViewMenu.set(null); },
    reveal: (path: string): Promise<void> => platform.shell.reveal(path),
    fail: (title: string, error: unknown): void => toasts.fail(title, error),
  });

  // the returned remover runs when the editor unmounts
  onMount(() => addViewActions(customViewActions, activeItemId, viewActions));

  onDestroy(() => {
    // flush this tab's pending autosave before it unmounts, including on a tab
    // switch, which remounts the editor (documents owns the timer + gate now —
    // flush() is gated, so a clean doc no-ops). onDestroy cannot await, so the flush
    // is detached and a rejection reaches the user.
    const closing: string = activeItemId;
    const filename: string = $documents[closing]?.filename ?? closing;
    documents.flush(closing).catch((e: unknown): void => toasts.fail(`Could not save "${filename}"`, e));
    previewCache.dispose();
  });

  // the view menu's Save takes the ⌘S path (close-tab.ts saveTab): a tab flagged deleted saves
  // a copy, told to the user when it cannot land; any other tab saves through documents.save,
  // whose write runs through fileOps.update and so updates the caudex index as a side effect
  // (no separate caudex.updateFile here)
  function handleSave(): Promise<void> {
    return saveTab(activeItemId, closeGuardDocs(documents), platform, { root: ($settings as Settings).path, create: fileOps.create })
      .catch((error: unknown): void => { toasts.fail('Could not save the copy', error); });
  }

  function handleChange(newContent: string): void {
    if ($documents[activeItemId]) {
      documents.updateMkdn(activeItemId, newContent);
      documents.scheduleSave(activeItemId);   // debounced autosave — documents owns the timer/gate
    }
  }


</script>

{#if $documents[activeItemId]}
  {@const doc = $documents[activeItemId]}
  <div class="editor-wrapper {fullscreen ? 'full-screen' : ''}">
    {#if doc.isDeleted}
      <div class="conflict-banner">
        <span class="conflict-msg">File deleted from disk</span>
      </div>
    {/if}
    <!-- zen/fullscreen: drop the toolbar bar + nav stack; the render toggle floats
         top-right (via .zen-toolbar). windowed: full toolbar. -->
    <div class="editor-toolbar" class:zen-toolbar={fullscreen}>
      {#if !fullscreen}
      <div class="editor-toolbar-left">
        <button class="nav-btn" disabled={!hasBack} onclick={handleNavBack} title="Back">
          <svg width="14" height="14" viewBox="0 0 14 14"><path d="M9 2L4 7l5 5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <button class="nav-btn" disabled={!hasForward} onclick={handleNavForward} title="Forward">
          <svg width="14" height="14" viewBox="0 0 14 14"><path d="M5 2l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </div>
      {/if}
      <div class="editor-toolbar-right">
        <!-- edit / live-edit / preview mode, per tab -->
        <div class="mode-toggle">
          <button class="toolbar-btn" class:mode-active={mode === 'edit'} class:mode-pinned={($settings as Settings).editorMode === 'edit'} onclick={() => setMode('edit')} ondblclick={() => setDefaultMode('edit')} title={($settings as Settings).editorMode === 'edit' ? 'edit (the default mode)' : 'edit — double-click: set as default'}>
            <EditIcon />
          </button>
          <button class="toolbar-btn" class:mode-active={mode === 'live'} class:mode-pinned={($settings as Settings).editorMode === 'live'} onclick={() => setMode('live')} ondblclick={() => setDefaultMode('live')} title={($settings as Settings).editorMode === 'live' ? 'live (the default mode)' : 'live — double-click: set as default'}>
            <!-- pencil + eye: editing with rendered marks -->
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 8s2.2-3.5 6.5-3.5S14.5 8 14.5 8s-2.2 3.5-6.5 3.5S1.5 8 1.5 8Z"/><circle cx="8" cy="8" r="1.8"/></svg>
          </button>
          <button class="toolbar-btn" class:mode-active={mode === 'preview'} class:mode-pinned={($settings as Settings).editorMode === 'preview'} onclick={() => setMode('preview')} ondblclick={() => setDefaultMode('preview')} title={($settings as Settings).editorMode === 'preview' ? 'preview (the default mode)' : 'preview — double-click: set as default'}>
            <BookIcon />
          </button>

        </div>
      </div>
    </div>
    {#if !fullscreen}
      <!-- ancestor breadcrumb strip below the toolbar (width-clamped trail) -->
      <AncestorBar
        {ancestors}
        current={docTitle}
        bind:expanded={crumbsExpanded}
        zombieOf={linkCreatable}
        styleOf={(n) => doctypeHoverStyle(synth.config, n, linkCreatable(n), $isDark)}
        labelOf={linkLabel}
        onnavigate={(f) => navigate.openByFilename(f, { newTab: false })}
        onhover={handleHover}
      />
    {/if}
    {#if showPreview}
      <MarkdownPreview bind:this={previewComp} html={previewCache.previewHtml} htmlKey={previewCache.previewHtmlKey} fileKey={editorFileKey()} itemId={activeItemId} />
    {:else}
      {#if conflict}
        <div class="conflict-banner">
          <span class="conflict-msg">This file was changed on disk while you have unsaved edits.</span>
          <div class="conflict-actions">
            <button class="conflict-btn reload" onclick={reloadFromDisk}>Reload from disk</button>
            <button class="conflict-btn keep" onclick={keepLocal}>Keep yours</button>
          </div>
        </div>
      {/if}
      <CodeMirrorEditor
        content={$documents[activeItemId].mkdn}
        filename={$documents[activeItemId].path || $documents[activeItemId].filename}
        itemId={activeItemId}
        livePreview={mode === 'live'}
        indent={synth.config.outline().indent}
        renderMarkdown={(mkdn: string) => getPreviewMd().render(mkdn)}
        onchange={handleChange}
        onhover={handleHover}
        oncontextaction={handleContextAction}
      />
    {/if}
    {#if !fullscreen && children.length > 0}
      <!-- knowtree children strip below the editor (row-clamped) -->
      <ChildrenBar
        {children}
        bind:expanded={childrenExpanded}
        zombieOf={linkCreatable}
        styleOf={(n) => doctypeHoverStyle(synth.config, n, linkCreatable(n), $isDark)}
        labelOf={linkLabel}
        onactivate={(e, child) => activateLink(e, child, (newTab) => navigate.openByFilename(child, { newTab }))}
        onhover={handleHover}
      />
    {/if}
  </div>
  <ContextMenu
    open={ctxMenuVisible}
    x={ctxMenuX}
    y={ctxMenuY}
    items={editorCtxItems}
    onclose={() => { ctxMenuVisible = false; }}
  />
  <RenameInput
    bind:visible={renameVisible}
    x={renameX}
    y={renameY}
    value={renameValue}
    label={renameLabel}
    onconfirm={handleRenameConfirm}
  />
{/if}

<style>

  .conflict-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 12px;
    background-color: color-mix(in srgb, var(--wb-accent-warn) 15%, transparent);
    border-bottom: 1px solid color-mix(in srgb, var(--wb-accent-warn) 30%, transparent);
    font-size: 0.85em;
    flex-shrink: 0;
  }

  .conflict-msg {
    color: var(--wb-text-color);
  }

  .conflict-actions {
    display: flex;
    gap: 8px;
    flex-shrink: 0;
  }

  .conflict-btn {
    padding: 4px 12px;
    border-radius: 4px;
    border: none;
    font-size: 0.85em;
    cursor: pointer;
  }

  .conflict-btn.reload {
    background-color: var(--wb-hover-color);
    /* hover-color goes gold/cream in day-garden + dark-forest, where white vanished;
       --wb-accent-fg flips to dark ink there (stays white on the green/light themes) */
    color: var(--wb-accent-fg);
  }

  .conflict-btn.reload:hover {
    opacity: 0.9;
  }

  .conflict-btn.keep {
    background-color: transparent;
    /* follows the text color, so it reads light on the dark themes and dark on the light ones */
    border: 1px solid color-mix(in srgb, var(--wb-text-color) 45%, transparent);
    color: var(--wb-text-color);
  }

  .conflict-btn.keep:hover {
    background-color: var(--wb-hover-bg);
  }

  .editor-wrapper {
    height: 100%;
    width: 100%;
    background-color: var(--wb-editor-content-bg);
    flex-grow: 1;
    display: flex;
    flex-direction: column;
  }

  /* zen mode: fill the viewport top-to-bottom (full height) and let the editor
     span edge-to-edge so the line-number gutter sits flush at the screen's left.
     position:relative anchors the floating render toggle (.zen-toolbar). */
  .full-screen {
    padding: 0;
    position: relative;
  }

  /* zen: no bar — just the render (preview) toggle floating in the top-right corner.
     compound selector so `border-bottom: none` / `background: none` beat the later
     `.editor-toolbar` rule (equal specificity would otherwise let the border win). */
  .editor-toolbar.zen-toolbar {
    position: absolute;
    top: 0;
    right: 0;
    width: auto;
    min-height: 0;
    padding: 6px 8px;
    background: none;
    border-bottom: none;
    z-index: var(--z-overlay-tool);
  }

  /* zen text-column cap (~800px) + centering is a fully-global rule in the zen
     route (routes/zen/+page.svelte) — a component-scoped rule here didn't reach
     the child's CodeMirror DOM. */

  .editor-toolbar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 2px 8px;
    flex-shrink: 0;
    /* faint so the multiplexer bar reads as the heavier pane boundary */
    border-bottom: 1px solid color-mix(in srgb, var(--wb-accent-color-light) 35%, transparent);
    background-color: var(--wb-editor-banner-bg);
    min-height: 24px;
  }

  .editor-toolbar-left {
    display: flex;
    align-items: center;
    min-width: 0;
    flex: 1;
    overflow: hidden;
  }

  .editor-toolbar-right {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
    margin-left: 8px;
  }

  .toolbar-btn {
    width: 22px;
    height: 22px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: none;
    border: none;
    border-radius: 3px;
    color: var(--wb-accent-text-color);
    cursor: pointer;
    padding: 0;
  }

  /* edit / live / preview segmented toggle */
  .mode-toggle {
    display: flex;
    align-items: center;
    gap: 1px;
  }

  .mode-toggle .toolbar-btn.mode-active {
    background-color: var(--wb-accent-color-light);
    color: var(--wb-text-color);
  }

  /* the ANCHORED default mode reads green (matches the anchor's active glow) —
     active-tab highlight (bg) and default marker (color) compose */
  .mode-toggle .toolbar-btn.mode-pinned {
    color: var(--wb-accent);
  }

  .toolbar-btn:hover {
    background-color: var(--wb-accent-color-light);
    color: var(--wb-text-color);
  }

  .nav-btn {
    width: 20px;
    height: 20px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: none;
    border: none;
    border-radius: 3px;
    color: var(--wb-accent-text-color);
    cursor: pointer;
    padding: 0;
    flex-shrink: 0;
  }

  .nav-btn:hover:not(:disabled) {
    background-color: var(--wb-accent-color-light);
    color: var(--wb-text-color);
  }

  .nav-btn:disabled {
    opacity: 0.3;
    cursor: default;
  }

</style>
