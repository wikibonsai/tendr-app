/**
 * navigation service — open files by wikilink filename or path.
 *
 * Factory function: receives all dependencies via createNavigate() and owns the
 * editor's jump and focus requests. No global imports: all platform/store access is injected
 */

import { kernel } from '@wikibonsai/synth-core';
import type { Readable, Writable } from 'svelte/store';
import { get, writable } from 'svelte/store';

import { twine } from '@wikibonsai/synth-core';
import * as synthesis from '@wikibonsai/synth-core';

import { askNameConflict } from '$lib/gui/interact/name-conflict';
import type { NameConflict, NameConflictChoice } from '$lib/gui/interact/name-conflict';

import type { PlatformAdapter } from '$lib/system/types';
import type { DocumentsStore, MultiplexStore, SettingsStore } from '$lib/gui/context';
import { autoSaveOn } from '$lib/gui/state/documents';
import type { ConfirmController } from '$lib/gui/interact/confirm';
import { alwaysNewTabOn } from '$lib/gui/interact/wikilinks';
import { pushNavigation } from '$lib/gui/tools/editor/util/navstack';
import { headerToLine, jumpLineFor, makeIsInvalidHeader, type PendingJump } from '$lib/gui/state/editor-jump';
import type { EditorFocusReq } from '$lib/gui/state';
import { log } from '$lib/system/logger';

const nlog: ReturnType<typeof log.scope> = log.scope('nav');

export interface NavigateOpts {
  /** force a new tab/view, bypassing de-dup (a Cmd/Ctrl-click) */
  newTab?: boolean;
  /**
   * whether the editor takes keyboard focus once the note opens (default true); tree and
   * list views pass false to keep the caret, and arrow-nav, in the pane being navigated
   */
  focusEditor?: boolean;
  /**
   * a `#header` fragment (sans `#`) to scroll to once the note opens — a
   * header-level wikilink. Resolved to a source line and dispatched via pendingJump
   */
  header?: string | null;
  /**
   * the click landed on the FRAGMENT (editor header span or rendered invalid header anchor),
   * so a missing heading is appended; a filename click never sets it and only opens + scrolls
   */
  createHeader?: boolean;
  /**
   * a 1-indexed source line to scroll to once the note opens — a context-result
   * entry jumps to its occurrence's own line. Takes precedence over `header`
   */
  line?: number;
}

export interface NavigateDeps {
  cmd: { read: kernel.Cmds['read'] };
  platform: PlatformAdapter;
  caudex: synthesis.CaudexCore;
  documents: DocumentsStore;
  multiplex: MultiplexStore;
  settings: SettingsStore;
  activeNodeIdWithEditor: Writable<string>;
  /**
   * the focused pane. Pane-scoped shortcuts (tab-switch, split) read this; a
   * de-dup focus must move it too, or those shortcuts act on the old pane
   */
  activeNodeId: Writable<string>;
  /**
   * central file coordinator: creating a file MUST go through it, so the write is marked
   * (the watcher skips it), caudex adds the file exactly once, and fsChanged bumps
   */
  fileOps: {
    /**
     * the doctype-aware create THROUGH the add command (doctype resolve → scaffold + place,
     * id + birth attrs planned); a name with no doctype match gets the command's default
     * root scaffold, so it never answers null
     */
    createDoc(name: string, opts?: { doctype?: string; parentDir?: string }): Promise<{ path: string; filename: string }>;
    /**
     * marked overwrite: the header-zombie click appends `## <header>` through this. Resolves
     * with the content actually written (FileOps.write folds the mtime stamp in), which the
     * clean tabs on the file take as their text and base (materializeHeader)
     */
    update(path: string, content: string): Promise<string>;
  };
  /**
   * shared confirm modal — on a taken name, ask instead of silently opening. Optional:
   * unwired (tests) falls back to auto-open
   */
  confirm?: ConfirmController;
  /** delete the file holding a taken name, as the delete setting says */
  overwriteOccupant?: (conflict: NameConflict) => Promise<boolean>;
  /** once an Overwrite lands: the occupant's clean tabs show the file at `landed` (createFollowReplaced) */
  replaced?: (occupant: string, landed: string) => Promise<void>;
  /** tell the user an open or create failed, and why (the toast stack) */
  fail: (title: string, error: unknown) => void;
}

export interface Navigate {
  openByFilename(filename: string, opts?: NavigateOpts): Promise<void>;
  /**
   * create a doc for `filename` (empty → a new default-doctype note via emptyNameDefault)
   * and open it. The ⌘N path + the zombie-link create path both route here
   */
  createAndOpen(filename: string, opts?: NavigateOpts): Promise<void>;
  openFilePath(path: string, displayName?: string, opts?: NavigateOpts): Promise<void>;
  navigateStack(direction: 'back' | 'forward'): Promise<void>;
  openViewInMain(viewType: string): void;
  requestEditorFocus(itemId: string, kind: 'open' | 'refocus' | 'replace'): void;
  /**
   * the editor focus request: navigation sets it after a user-initiated open or refocus,
   * so the green cursor renders; the editor showing its item takes it through takeEditorFocus
   */
  editorFocusReq: Readable<EditorFocusReq>;
  /**
   * the pending jump, null when nothing is pending: a line or header open sets it for the
   * opened item, a tool sets it through requestJump; the editor or preview takes it through takeJump
   */
  pendingJump: Readable<PendingJump | null>;
  /** ask the editor or preview showing `itemId` to scroll to the 1-indexed `line` (outline, search, tags) */
  requestJump(itemId: string, line: number): void;
  /**
   * the line the pending jump asks `itemId` to scroll to, or null; a jump is handed out
   * once, so an editor or preview that mounts again does not replay it
   */
  takeJump(itemId: string): number | null;
  /**
   * the focus request for `itemId`, or null. The runner is handed out once: taking an
   * 'open' or 'refocus' request leaves a 'replace', so an editor that mounts again lands
   * the caret without the runner
   */
  takeEditorFocus(itemId: string): EditorFocusReq | null;
}

export function createNavigate(deps: NavigateDeps): Navigate {
  const { cmd, platform, caudex, documents, multiplex, settings, activeNodeIdWithEditor, activeNodeId, fileOps, confirm } = deps;
  const editorFocusReq: Writable<EditorFocusReq> = writable({ itemId: '', n: 0, kind: 'open', focus: true });
  const pendingJump: Writable<PendingJump | null> = writable(null);

  // Scroll the opened editor item to a `#header` fragment, if one was given and it
  // matches a heading in `content`. The editor/preview for `itemId` take pendingJump
  // (on mount for a fresh tab, reactively for an already-open one).
  // scroll the opened editor item to a direct `line` (a context-entry click) or a
  // `#header` fragment (a header-level link). line wins when both are present.
  function maybeJump(itemId: string, content: string, jump: { header?: string | null; line?: number }): void {
    if (jump.line && jump.line > 0) { pendingJump.set({ itemId, line: jump.line }); return; }
    if (!jump.header) return;
    const line: number | null = headerToLine(content, jump.header);
    if (line !== null) pendingJump.set({ itemId, line });
  }

  // monotonic token so repeat focus requests to the same tab still re-trigger.
  let focusReqN = 0;
  /**
   * ask the CodeMirror editor holding `itemId` to take keyboard focus. The
   * focus-runner also plays on 'open' (new tab) and 'refocus', not on 'replace'
   */
  function requestEditorFocus(itemId: string, kind: 'open' | 'refocus' | 'replace', focus: boolean = true): void {
    editorFocusReq.set({ itemId, n: ++focusReqN, kind, focus });
  }

  function requestJump(itemId: string, line: number): void {
    pendingJump.set({ itemId, line });
  }

  function takeJump(itemId: string): number | null {
    const line: number | null = jumpLineFor(get(pendingJump), itemId);
    if (line !== null) pendingJump.set(null);
    return line;
  }

  function takeEditorFocus(itemId: string): EditorFocusReq | null {
    const req: EditorFocusReq = get(editorFocusReq);
    if (req.itemId !== itemId) return null;
    if (req.kind !== 'replace') editorFocusReq.set({ ...req, kind: 'replace' });
    return req;
  }

  // Canonical vault identity for a path via caudex's unique-filename → uri map.
  // Robust to path-format drift between open sources — a wikilink follow resolves
  // through the Rust scan uri (`getUri`), while an already-open tab may hold a
  // Tauri `readDir`/`join` path; both point at the same file but can be different
  // strings, so a raw `===` misses. Both sides map through the same basename, so
  // they collapse to one uri here. Returns null for non-vault files.
  function canonicalUri(p: string): string | null {
    const name: string = twine.filename(p);
    return name ? caudex.describeRef(name).uri : null;
  }

  // Every live pane+tab holding this path (a file can be open in several instances).
  // Matching walks `documents` but REQUIRES the docId to map to a live pane:
  // the `documents` store accumulates stale entries (closed tabs / superseded
  // docs) that still carry a path but have no tab, so a bare path match there
  // can point at a stale docId. Only a doc that a pane actually holds counts.
  function findOpenTabs(path: string): { node: { id: string }; itemId: string }[] {
    const docs = get(documents) as Record<string, MkdnDoc>;
    const targetUri: string | null = canonicalUri(path);
    const hits: { node: { id: string }; itemId: string }[] = [];
    for (const [id, doc] of Object.entries(docs)) {
      if (doc.isDeleted) continue;
      const sameFile: boolean = doc.path === path
                             || (!!targetUri && canonicalUri(doc.path) === targetUri);
      if (!sameFile) continue;
      const node = multiplex.findNodeWithItem(id);
      if (node) hits.push({ node, itemId: id }); // live tab — skip stale entries
    }
    return hits;
  }

  // The first live tab for this path, or null.
  function findOpenTab(path: string): { node: { id: string }; itemId: string } | null {
    return findOpenTabs(path)[0] ?? null;
  }

  // Focus the already-open tab for a path; returns true if it did.
  function focusOpen(path: string, focusEditor: boolean = true, jump: { header?: string | null; line?: number } = {}): boolean {
    const hit = findOpenTab(path);
    if (!hit) {
      const docs = get(documents) as Record<string, MkdnDoc>;
      nlog.debug('focusOpen MISS', path, '| targetUri:', canonicalUri(path),
        '| open docs:', Object.entries(docs).filter(([, d]) => !d.isDeleted).map(([id, d]) =>
          `${id}:${d.path} (pane:${multiplex.findNodeWithItem(id) ? 'live' : 'none'})`));
      return false;
    }
    nlog.debug('focusOpen HIT', path, '→ item', hit.itemId);
    multiplex.setActiveItem(hit.node.id, hit.itemId);
    activeNodeIdWithEditor.set(hit.node.id);
    // move the focused pane too, so pane-scoped shortcuts (tab-switch, split)
    // follow the refocused tab instead of acting on the previously-focused pane.
    activeNodeId.set(hit.node.id);
    requestEditorFocus(hit.itemId, 'refocus', focusEditor); // reveal + play the focus-runner (caret only if focusEditor)
    // a header-level or context-entry follow to an ALREADY-open tab still scrolls —
    // resolve against the live buffer (unsaved heading edits included), which documents holds.
    maybeJump(hit.itemId, (get(documents) as Record<string, MkdnDoc>)[hit.itemId]?.mkdn ?? '', jump);
    return true;
  }

  // `\n\n## <header>\n` at the bottom — the fragment text lands RAW (a slug-form fragment
  // becomes a slug heading; the readable-text upgrade rides the text-centric rename design).
  function withAppendedHeader(content: string, header: string): string {
    return content.replace(/\s+$/, '') + `\n\n## ${header}\n`;
  }

  // the shared header-zombie classifier (caudex CONTENTS, never node state) — the same
  // gate the editor decoration + preview post-pass use, so click and styling agree.
  const headerIsMissing: (filename: string, header: string) => boolean =
    makeIsInvalidHeader(() => caudex.inst());

  // Materialize a missing `## header` at the bottom of the target file, then the follow-up
  // open/jump finds it. Source-of-truth order: a DIRTY open buffer wins (unsaved edits must
  // not be lost; append there + saveFile routes the marked write). Otherwise DISK wins — a
  // CLEAN open buffer can LAG a save made in another tab/window, and appending to it
  // resurrected deleted headings (it saved the stale content back). Idempotent: when the
  // heading already exists in the source (stale caudex), nothing is appended. After an append
  // reaches disk, every open clean buffer takes the text the write wrote (stamp included) as its
  // text and base: marked writes skip the watcher, so a stale tab would otherwise clobber the
  // append on its next save. The write is fileOps.update on the disk path, and the dirty
  // buffer's saveFile under Auto save; both resolve with the text written. An append held in a
  // dirty buffer with Auto save off reaches no disk, and the clean buffers keep their text.
  async function materializeHeader(uri: string, header: string): Promise<void> {
    const docs = (get(documents) as Record<string, MkdnDoc>);
    const tabs: { node: { id: string }; itemId: string }[] = findOpenTabs(uri);
    // EVERY clean instance follows the authoritative content, and is based on it: a lagging
    // stale tab would otherwise show old text and clobber the append on its next save, and a
    // base left at the old disk text would make that save meet a false conflict.
    const refreshClean = (content: string, skipItemId?: string): void => {
      for (const t of tabs) {
        if (t.itemId === skipItemId) continue;
        const d: MkdnDoc | undefined = docs[t.itemId];
        if (d && !d.isDirty) documents.replaceDocument(t.itemId, { ...d, mkdn: content, base: content, isDirty: false });
      }
    };
    const dirty = tabs.find((t) => docs[t.itemId]?.isDirty);
    if (dirty) {
      const doc: MkdnDoc = docs[dirty.itemId];
      if (headerToLine(doc.mkdn, header) !== null) {
        nlog.debug('materializeHeader: already in dirty buffer', dirty.itemId);
        return;
      }
      const updated: string = withAppendedHeader(doc.mkdn, header);
      documents.replaceDocument(dirty.itemId, { ...doc, mkdn: updated, isDirty: true });
      nlog.debug('materializeHeader: appended via dirty buffer', dirty.itemId, '| other instances:', tabs.length - 1);
      // with Auto save off the append waits in the tab for the user's save: nothing reached
      // disk, so the other clean instances keep their text
      if (!autoSaveOn(get(settings))) return;
      // under Auto save the append lands with the tab's edits, and the clean instances follow
      // the text the save wrote (stamp included); a save that wrote nothing leaves them alone
      const written: string | undefined = await documents.saveFile(dirty.itemId);
      if (written !== undefined) refreshClean(written, dirty.itemId);
      return;
    }
    const { content } = await cmd.read(uri, { as: 'uri' });
    if (headerToLine(content, header) !== null) {
      nlog.debug('materializeHeader: already on disk (stale caudex) — refresh only', uri);
      refreshClean(content);
      return;
    }
    const updated: string = withAppendedHeader(content, header);
    const written: string = await fileOps.update(uri, updated);
    nlog.debug('materializeHeader: appended via disk write', uri, '| open instances refreshed:', tabs.length);
    refreshClean(written);
  }

  async function openByFilename(filename: string, opts: NavigateOpts = {}): Promise<void> {
    const desc = caudex.describeRef(filename);   // one lookup: uri (live) + zombie classification
    const uri: string | null = desc.uri;

    if (uri) {
      if (opts.header) {
        nlog.debug('openByFilename', filename, '#', opts.header, '| state:', desc.state,
          '| headerMissing:', headerIsMissing(filename, opts.header), '| newTab:', opts.newTab === true);
      }
      // header-level zombie follow: materialize the heading before the open, so the
      // open reads + jumps to it. a failed append still opens the file (and surfaces).
      if (opts.header && opts.createHeader === true && headerIsMissing(filename, opts.header)) {
        try {
          await materializeHeader(uri, opts.header);
        } catch (error) {
          deps.fail(`Could not add "#${opts.header}" to "${filename}"`, error);
        }
      }
      // the index resolved the name to a file: the tab carries that file's own name (a
      // note's `.md`, a media file's own extension)
      await openFilePath(uri, twine.basename(uri), opts);
    } else if (desc.state === kernel.TERM.CONCEPT.NODE.STATE.ZOMBIE) {
      await createAndOpen(filename, opts);
    } else {
      const vaultPath: string = get(settings).path;
      if (vaultPath) {
        const path: string = await platform.path.join(vaultPath, filename + '.md');
        const exists: boolean = await platform.fs.exists(path);
        if (exists) {
          await openFilePath(path, filename + '.md', opts);
        } else {
          await createAndOpen(filename, opts);
        }
      }
    }
  }

  // The pane an opened FILE should land in. The FOCUSED pane wins when it can host an
  // editor — either empty (a freshly split/keyboard-focused blank view) or already holding
  // an Editor tab — so the wizard/link open lands where the user is looking. Only
  // View.syncActive (on click) tracks activeNodeIdWithEditor for empty panes, so a
  // split/keyboard-focused empty view is $activeNodeId but not activeNodeIdWithEditor;
  // preferring $activeNodeId closes that gap. Falls back to the last editor pane when the
  // focused pane is a non-editor tool (graph/tree) or unset, and to '' when that pane was
  // closed since (the callers then take the first pane that can hold an editor).
  function editorTargetNodeId(): string {
    const focusedId: string = get(activeNodeId);
    if (focusedId) {
      const node = multiplex.findNode(focusedId);
      if (node && node.type === 'view') {
        const itemId: string | null = node.activeItemId || null;
        const canHostEditor: boolean = !itemId || multiplex.getItemType(itemId) === 'Editor';
        if (canHostEditor) return focusedId;
      }
    }
    const rememberedId: string = get(activeNodeIdWithEditor);
    return multiplex.findNode(rememberedId) ? rememberedId : '';
  }

  // a layout with no main pane cannot open anything: the user hears it instead of nothing happening
  function noPane(what: string): void {
    deps.fail(`Could not open "${what}"`, new Error('the layout has no pane to open it in'));
  }

  async function openFilePath(path: string, displayName?: string, opts: NavigateOpts = {}): Promise<void> {
    const forceNew: boolean = opts.newTab === true;
    const name: string = displayName || twine.basename(path) || 'Untitled';

    // de-dup: a plain follow to an already-open file focuses that tab (no duplicate,
    // no clobbering the current tab). Cmd/Ctrl-click (forceNew) skips this to allow a
    // second view of the same note (e.g. render + edit).
    if (!forceNew && focusOpen(path, opts.focusEditor !== false, { header: opts.header, line: opts.line })) return;

    if (twine.isMediaFile(path)) {
      try {
        const doc: MkdnDoc = {
          path,
          filename: name,
          mkdn: '',
          isDirty: false,
          lastModified: Date.now(),
          lastSaved: Date.now(),
        };

        let editorNodeId: string = editorTargetNodeId();
        if (!editorNodeId) {
          const editorNode = multiplex.findFirstNodeWithViewType('Editor') || multiplex.findFirstNodeWithViewType('Media');
          if (editorNode) editorNodeId = editorNode.id;
        }
        if (!editorNodeId) { noPane(name); return; }

        const docId: string = documents.openMkdn(doc);
        multiplex.addItem(editorNodeId, docId, 'Media', name);
        activeNodeIdWithEditor.set(editorNodeId);
      } catch (error) {
        deps.fail(`Could not open "${name}"`, error);
      }
      return;
    }

    try {
      const { content } = await cmd.read(path, { as: 'uri' });

      const doc: MkdnDoc = {
        path,
        filename: name,
        mkdn: content,
        isDirty: false,
        lastModified: Date.now(),
        lastSaved: Date.now(),
      };

      let editorNodeId: string = editorTargetNodeId();
      if (!editorNodeId) {
        const editorNode = multiplex.findFirstNodeWithViewType('Editor');
        if (editorNode) editorNodeId = editorNode.id;
      }

      if (!editorNodeId) { noPane(name); return; }

      // new tab vs replace-current. The "always open in new tab" setting SWAPS what the
      // Cmd/Ctrl modifier means: default OFF → plain = current tab, modifier = new tab;
      // default ON → plain = new tab, modifier = current tab. So it's alwaysNewTab XOR
      // modifier. (Programmatic opens carry no modifier → they follow the setting.)
      const openInNewTab: boolean = alwaysNewTabOn(get(settings)) ? !forceNew : forceNew;
      let openedItemId: string;
      let openKind: 'open' | 'replace' = 'open'; // new tab plays the runner; replace stays calm
      if (openInNewTab) {
        openedItemId = documents.openMkdn(doc);
        multiplex.addItem(editorNodeId, openedItemId, 'Editor', name);
      } else {
        const node = multiplex.findNode(editorNodeId);
        const currentItemId: string | null = node?.activeItemId || null;
        const currentDoc: MkdnDoc | undefined = currentItemId ? (get(documents) as Record<string, MkdnDoc>)[currentItemId] : undefined;
        // a tab with unsaved edits is replaced only when Auto save lands them first; off, the note opens beside it
        if (currentItemId && currentDoc && (!currentDoc.isDirty || autoSaveOn(get(settings)))) {
          if (currentDoc.isDirty && currentDoc.path) {
            await documents.saveFile(currentItemId);
          }
          if (currentDoc.path) {
            pushNavigation(currentItemId, currentDoc.path);
          }
          documents.replaceDocument(currentItemId, doc);
          multiplex.setItemType(currentItemId, 'Editor'); // md target — if the tab was Media, retype it
          openedItemId = currentItemId;
          openKind = 'replace';
        } else {
          openedItemId = documents.openMkdn(doc);
          multiplex.addItem(editorNodeId, openedItemId, 'Editor', name);
        }
      }

      activeNodeIdWithEditor.set(editorNodeId);
      requestEditorFocus(openedItemId, openKind, opts.focusEditor !== false); // caret only if focusEditor; runner on new tab regardless
      maybeJump(openedItemId, content, { header: opts.header, line: opts.line });  // header or line follow → scroll
    } catch (error) {
      deps.fail(`Could not open "${name}"`, error);
    }
  }

  /** `landed` runs once the note is on disk, before it opens: an Overwrite's followed tab is then the one the open focuses */
  async function createAndOpen(filename: string, opts: NavigateOpts = {}, landed?: (path: string) => Promise<void>): Promise<void> {
    const vaultPath: string = get(settings).path;
    if (!vaultPath) return;

    try {
      // doctype-aware create through the add command: a PREFIXED zombie link (e.g.
      // `[[i.foo]]`) lands in its doctype's dir with the doctype scaffold; a name with
      // no doctype match gets the command's default root scaffold. The adapter never
      // answers null (the old plain-stub fallback below it was dead code), and the
      // command's plan carries id + birth attrs — no file-ops-side stamping.
      const created = await fileOps.createDoc(filename);
      // a header-level zombie to a MISSING file: the created doc carries the heading too
      if (opts.header && opts.createHeader === true) {
        const { content: scaffolded } = await cmd.read(created.path, { as: 'uri' });
        await fileOps.update(created.path, withAppendedHeader(scaffolded, opts.header));
      }
      if (landed) await landed(created.path);
      await openFilePath(created.path, created.filename + '.md', opts);
    } catch (error) {
      // the name is taken elsewhere: don't spawn a colliding stub. Unwired (tests) falls back
      // to opening the existing file the wikilink resolves to.
      if (error instanceof synthesis.DuplicateFilenameError) {
        const choice: NameConflictChoice = confirm ? await askNameConflict(confirm, error) : 'open';
        // the occupant opens under its own name (a note's `.md`, a media file's own extension)
        if (choice === 'open') await openFilePath(error.existingUri, twine.basename(error.existingUri), opts);
        if (choice === 'overwrite') {
          const replaced: ((occupant: string, landed: string) => Promise<void>) | undefined = deps.replaced;
          if (!deps.overwriteOccupant || !replaced) throw new Error('createAndOpen: overwrite is not wired');
          const occupant: string = error.existingUri;
          // a failed overwrite was already told; the link stays a zombie
          if (await deps.overwriteOccupant(error)) {
            await createAndOpen(filename, opts, (landed: string): Promise<void> => replaced(occupant, landed));
          }
        }
        if (choice === 'alter' && confirm) {
          const name: string | null = await confirm.askName({
            title: 'Pick another name',
            message: `The link stays [[${filename}]] until you edit it.`,
            value: filename,
            label: 'Create',
          });
          if (name) await createAndOpen(name, opts);
        }
        return;
      }
      deps.fail(filename ? `Could not create "${filename}"` : 'Could not create a new note', error);
    }
  }

  async function navigateStack(direction: 'back' | 'forward'): Promise<void> {
    const { goBack, goForward } = await import('$lib/gui/tools/editor/util/navstack');

    // navstack navigates the pane the user is looking at. Prefer the focused pane
    // when it holds a file doc — activeNodeIdWithEditor is NOT updated for Media
    // panes (View.syncActive only tracks Editor), so relying on it drives the wrong
    // pane when navigating from a media file. Fall back to the last editor pane.
    const docs = get(documents) as Record<string, MkdnDoc>;
    const focusedNodeId: string = get(activeNodeId);
    const focusedNode = focusedNodeId ? multiplex.findNode(focusedNodeId) : null;
    const focusedHoldsFile: boolean = !!(focusedNode?.activeItemId && docs[focusedNode.activeItemId]?.path);
    const editorNodeId: string = focusedHoldsFile ? focusedNodeId : get(activeNodeIdWithEditor);
    if (!editorNodeId) return;

    const node = multiplex.findNode(editorNodeId);
    const currentItemId: string | null = node?.activeItemId || null;
    if (!currentItemId) return;

    const currentDoc = docs[currentItemId] as MkdnDoc | undefined;
    if (!currentDoc?.path) return;

    const targetPath: string | null = direction === 'back'
                                    ? goBack(currentItemId, currentDoc.path)
                                    : goForward(currentItemId, currentDoc.path);

    if (!targetPath) return;

    const name: string = twine.basename(targetPath) || 'Untitled';
    let content: string;
    let mtime: number;
    try {
      // media has no text: its viewer reads the path itself
      content = twine.isMediaFile(targetPath) ? '' : (await cmd.read(targetPath, { as: 'uri' })).content;
      mtime = (await platform.fs.stat(targetPath)).mtime;
    } catch (error) {
      // the step already moved the history: step it back so the position is kept
      if (direction === 'back') {
        goForward(currentItemId, targetPath);
      } else {
        goBack(currentItemId, targetPath);
      }
      deps.fail(`Could not go ${direction} to "${name}"`, error);
      return;
    }

    documents.replaceDocument(currentItemId, {
      path: targetPath,
      filename: name,
      mkdn: content,
      isDirty: false,
      lastModified: mtime,
      lastSaved: mtime,
    });
    // retype the tab to match the target file kind (e.g. navstack from a Media tab
    // back to a markdown note must switch the tab to the editor).
    multiplex.setItemType(currentItemId, twine.isMediaFile(targetPath) ? 'Media' : 'Editor');
  }

  function openViewInMain(viewType: string): void {
    // fill a FOCUSED EMPTY view first: if the active pane has no tabs, open the tool THERE —
    // same treatment the file-open path got (a split/keyboard-focused empty pane is
    // $activeNodeId). This wins over focusing an existing view of the type elsewhere, so
    // clicking a tool icon into an empty focused pane lands it there instead of jumping away.
    const focusedId: string = get(activeNodeId);
    const focusedNode = focusedId ? multiplex.findNode(focusedId) : null;
    if (focusedNode && focusedNode.type === 'view' && (focusedNode.itemIds?.length ?? 0) === 0) {
      multiplex.addItem(focusedNode.id, crypto.randomUUID(), viewType, viewType);
      return;
    }

    // otherwise focus an already-open view of this type
    const existingNode = multiplex.findFirstNodeWithViewType(viewType);
    if (existingNode) {
      const itemIds = existingNode.itemIds || [];
      for (const itemId of itemIds) {
        if (multiplex.getItemType(itemId) === viewType) {
          multiplex.setActiveItem(existingNode.id, itemId);
          return;
        }
      }
    }

    // …else open it in the editor target (focused editor pane, else the first editor)
    const editorNodeId: string = editorTargetNodeId() || multiplex.findFirstNodeWithViewType('Editor')?.id || '';
    if (!editorNodeId) { noPane(viewType); return; }
    multiplex.addItem(editorNodeId, crypto.randomUUID(), viewType, viewType);
  }

  return {
    openByFilename,
    createAndOpen,
    openFilePath,
    navigateStack,
    openViewInMain,
    requestEditorFocus,
    editorFocusReq: { subscribe: editorFocusReq.subscribe },
    pendingJump: { subscribe: pendingJump.subscribe },
    requestJump,
    takeJump,
    takeEditorFocus,
  };
}
