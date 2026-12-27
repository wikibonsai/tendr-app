import { describe, it, expect, beforeEach, vi } from 'vitest';
import { writable, get } from 'svelte/store';
import { createNavigate } from '$lib/gui/interact/nav/nav-file';
import type { Navigate, NavigateDeps } from '$lib/gui/interact/nav/nav-file';
import * as synthesis from '@wikibonsai/synth-core';

/** track call order */
let callOrder: string[] = [];

// Mock navstack
vi.mock('$lib/gui/tools/editor/util/navstack', () => ({
  pushNavigation: vi.fn((..._args: unknown[]) => { callOrder.push('pushNavigation'); }),
  goBack: vi.fn((..._args: unknown[]) => null),
  goForward: vi.fn((..._args: unknown[]) => null),
}));

import { pushNavigation, goBack, goForward } from '$lib/gui/tools/editor/util/navstack';

function createMockDeps(docOverrides?: Record<string, MkdnDoc>): NavigateDeps {
  const docsStore = writable(docOverrides || {});
  // the buffers as the last replaceDocument left them: what a save writes
  const buffers: Record<string, MkdnDoc> = {};
  const documents = {
    subscribe: docsStore.subscribe,
    set: docsStore.set,
    update: docsStore.update,
    openMkdn: vi.fn((_doc: MkdnDoc) => {
      callOrder.push('openMkdn');
      return 'new-doc-id';
    }),
    replaceDocument: vi.fn((id: string, doc: MkdnDoc) => {
      callOrder.push('replaceDocument');
      buffers[id] = doc;
    }),
    // the save contract: resolves with the text it wrote (an echo of the buffer, nothing
    // stamped), undefined when the item has no buffer to write
    saveFile: vi.fn(async (id: string): Promise<string | undefined> => {
      callOrder.push('saveFile');
      const buffer: MkdnDoc | undefined = buffers[id] ?? (get(documents) as Record<string, MkdnDoc>)[id];
      return buffer ? buffer.mkdn : undefined;
    }),
    // stubs for other required methods
    isEmpty: vi.fn(() => false),
    load: vi.fn(),
    save: vi.fn(),
    newDocument: vi.fn(),
    updateFname: vi.fn(),
    updateMkdn: vi.fn(),
    syncFromDisk: vi.fn(),
    renameDocument: vi.fn(),
    markDeletedByPath: vi.fn(),
    genId: vi.fn(() => 'gen-id'),
  } as unknown as NavigateDeps['documents'];

  const multiplex = {
    subscribe: writable({}).subscribe,
    findNode: vi.fn(() => ({ activeItemId: 'item-1', itemIds: ['item-1'] })),
    findNodeWithItem: vi.fn(() => ({ id: 'editor-node' })),
    findFirstNodeWithViewType: vi.fn(() => ({ id: 'editor-node' })),
    addItem: vi.fn(),
    setActiveItem: vi.fn(),
    getItemType: vi.fn(),
    setItemType: vi.fn(),
  } as unknown as NavigateDeps['multiplex'];

  return {
    cmd: { read: vi.fn().mockResolvedValue({ name: 'n', uri: '/u', content: '# Test content' }) },
    platform: {
      fs: {
        readTextFile: vi.fn().mockRejectedValue(new Error('nav reads through cmd.read')),
        stat: vi.fn().mockResolvedValue({ mtime: 1000, isFolder: false }),
        exists: vi.fn().mockResolvedValue(true),
        writeTextFile: vi.fn().mockResolvedValue(undefined),
        writeBinaryFile: vi.fn().mockResolvedValue(undefined),
        readDir: vi.fn().mockResolvedValue([]),
        listDirEntries: vi.fn().mockResolvedValue([]),
        createDir: vi.fn().mockResolvedValue(undefined),
        renameFile: vi.fn().mockResolvedValue(undefined),
        removeFile: vi.fn().mockResolvedValue(undefined),
        removeDir: vi.fn().mockResolvedValue(undefined),
        scan: vi.fn().mockResolvedValue({ mtimes: {}, texts: {} }),
      },
      path: {
        join: vi.fn((...parts: string[]) => Promise.resolve(parts.join('/'))),
        dirname: vi.fn((p: string) => Promise.resolve(p.split('/').slice(0, -1).join('/'))),
        basename: vi.fn((p: string) => Promise.resolve(p.split('/').pop()!)),
      },
      dialog: { confirm: vi.fn(), save: vi.fn() },
      shell: { reveal: vi.fn(), openExternal: vi.fn() },
      vaults: {
        list: vi.fn(),
        pick: vi.fn(),
        pickLocation: vi.fn(),
        probeInLocation: vi.fn(),
        addInLocation: vi.fn(),
        remove: vi.fn(),
        rename: vi.fn(),
      },
      window: {
        onFocusChanged: vi.fn(),
        onCloseRequested: vi.fn(),
        destroy: vi.fn(),
      },
    },
    caudex: {
      describeRef: vi.fn((f: string) => ({
        name: f, state: (f ? 'live' : 'void') as 'live' | 'zombie' | 'void',
        type: undefined, uri: f ? `/vault/${f}.md` : null, title: null, creatable: false,
      })),
      addFile: vi.fn(),
      updateFile: vi.fn(),
    } as unknown as NavigateDeps['caudex'],
    documents,
    multiplex,
    settings: writable({ path: '/vault', wikilinks: { alwaysNewTab: false } }) as unknown as NavigateDeps['settings'],
    activeNodeIdWithEditor: writable('editor-node'),
    activeNodeId: writable('editor-node'),
    fileOps: {
      // default: no doctype match → createAndOpen falls back to the plain root stub
      createDoc: vi.fn(async (name: string) => { callOrder.push('fileOps.createDoc'); return { path: `/vault/${name}.md`, filename: name }; }),
    } as unknown as NavigateDeps['fileOps'],
    replaced: vi.fn(async (): Promise<void> => {}),
    fail: vi.fn(),
  };
}

function setMockDoc(deps: NavigateDeps, id: string, doc: MkdnDoc): void {
  const store = writable({ [id]: doc });
  (deps.documents as Record<string, unknown>).subscribe = store.subscribe;
}

describe('openFilePath', () => {

  let deps: NavigateDeps;
  let nav: Navigate;

  beforeEach(() => {
    vi.clearAllMocks();
    callOrder = [];
    deps = createMockDeps();
    nav = createNavigate(deps);
  });

  describe('newTab: false (replace current tab)', () => {

    it('calls replaceDocument with new file data', async () => {
      setMockDoc(deps, 'item-1', {
        path: '/vault/old-file.md',
        filename: 'old-file.md',
        mkdn: 'old content',
        isDirty: false,
        lastModified: 1000,
        lastSaved: 1000,
      });

      await nav.openFilePath('/vault/new-file.md', 'new-file.md', { newTab: false });

      expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-1', expect.objectContaining({
        path: '/vault/new-file.md',
        filename: 'new-file.md',
      }));
    });

    it('pushes to nav stack before replacing', async () => {
      setMockDoc(deps, 'item-1', {
        path: '/vault/old-file.md',
        filename: 'old-file.md',
        mkdn: 'old content',
        isDirty: false,
        lastModified: 1000,
        lastSaved: 1000,
      });

      await nav.openFilePath('/vault/new-file.md', 'new-file.md', { newTab: false });

      expect(pushNavigation).toHaveBeenCalledWith('item-1', '/vault/old-file.md');
    });

    it('saves dirty document before replacing', async () => {
      setMockDoc(deps, 'item-1', {
        path: '/vault/old-file.md',
        filename: 'old-file.md',
        mkdn: 'modified content',
        isDirty: true,
        lastModified: 2000,
        lastSaved: 1000,
      });

      await nav.openFilePath('/vault/new-file.md', 'new-file.md', { newTab: false });

      expect(deps.documents.saveFile).toHaveBeenCalledWith('item-1');
    });

    it('does not save clean document before replacing', async () => {
      setMockDoc(deps, 'item-1', {
        path: '/vault/old-file.md',
        filename: 'old-file.md',
        mkdn: 'clean content',
        isDirty: false,
        lastModified: 1000,
        lastSaved: 1000,
      });

      await nav.openFilePath('/vault/new-file.md', 'new-file.md', { newTab: false });

      expect(deps.documents.saveFile).not.toHaveBeenCalled();
    });

    it('correct order: saveFile → pushNavigation → replaceDocument', async () => {
      setMockDoc(deps, 'item-1', {
        path: '/vault/old-file.md',
        filename: 'old-file.md',
        mkdn: 'dirty content',
        isDirty: true,
        lastModified: 2000,
        lastSaved: 1000,
      });

      await nav.openFilePath('/vault/new-file.md', 'new-file.md', { newTab: false });

      expect(callOrder).toEqual(['saveFile', 'pushNavigation', 'replaceDocument']);
    });

    it('correct order without dirty: pushNavigation → replaceDocument', async () => {
      setMockDoc(deps, 'item-1', {
        path: '/vault/old-file.md',
        filename: 'old-file.md',
        mkdn: 'clean content',
        isDirty: false,
        lastModified: 1000,
        lastSaved: 1000,
      });

      await nav.openFilePath('/vault/new-file.md', 'new-file.md', { newTab: false });

      expect(callOrder).toEqual(['pushNavigation', 'replaceDocument']);
    });

  });

  // regression: clicking a ZOMBIE link opened the created file but the editor content
  // didn't update. createAndOpen wrote the new file DIRECTLY (platform.fs.writeTextFile +
  // caudex.addFile), bypassing FileOps. An unmarked write is seen by the file watcher as an
  // EXTERNAL change, whose handleExternalChanges raced the in-tab replaceDocument (and
  // double-added to caudex). Fix: route creation through the coordinator, which marks the
  // write (watcher skips it), does a single caudex add, and emits the proper event.
  describe('openByFilename — zombie link creates via FileOps (nav-bug regression)', () => {

    beforeEach(() => {
      // force the createAndOpen path: no existing uri, and it's a zombie
      (deps.caudex.describeRef as ReturnType<typeof vi.fn>).mockReturnValue(
        { name: '', state: 'zombie', type: undefined, uri: null, title: null, creatable: true });
    });

    it('creates the file via fileOps.createDoc (the add command) — NOT a direct unmarked write', async () => {
      await nav.openByFilename('new-note', { newTab: false });

      expect(deps.fileOps.createDoc).toHaveBeenCalledWith('new-note');
      // must NOT bypass the coordinator (that was the bug — the watcher then saw an external change)
      expect(deps.platform.fs.writeTextFile).not.toHaveBeenCalled();
      expect(deps.caudex.addFile).not.toHaveBeenCalled();
    });

    it('opens the created file in the current tab (content updates)', async () => {
      setMockDoc(deps, 'item-1', {
        path: '/vault/old.md', filename: 'old.md', mkdn: 'old',
        isDirty: false, lastModified: 1, lastSaved: 1,
      });

      await nav.openByFilename('new-note', { newTab: false });

      expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-1', expect.objectContaining({
        path: '/vault/new-note.md',
      }));
      // the write is marked (via the command's executor) before the tab is replaced
      expect(callOrder.indexOf('fileOps.createDoc')).toBeLessThan(callOrder.indexOf('replaceDocument'));
    });

    // regression: clicking [[x]] when a file named x already lives elsewhere (e.g.
    // books/x.md) must NOT create a colliding root stub. FileOps.create rejects with
    // DuplicateFilenameError; navigate recovers by opening the existing file.
    it('opens the existing file instead of creating a duplicate-basename stub', async () => {
      (deps.fileOps.createDoc as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new synthesis.DuplicateFilenameError('new-note', '/vault/books/new-note.md', '/vault/new-note.md'),
      );
      setMockDoc(deps, 'item-1', {
        path: '/vault/old.md', filename: 'old.md', mkdn: 'old',
        isDirty: false, lastModified: 1, lastSaved: 1,
      });

      await nav.openByFilename('new-note', { newTab: false });

      // opened the EXISTING file, not the attempted root path
      expect(deps.cmd.read).toHaveBeenCalledWith('/vault/books/new-note.md', { as: 'uri' });
      expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-1', expect.objectContaining({
        path: '/vault/books/new-note.md',
      }));
    });

    // with the confirm modal wired: a duplicate asks (Open existing / Abort) instead of
    // silently opening. 'open' → opens the existing; 'abort' → does nothing.
    it('duplicate → confirm modal; "open" opens the existing file', async () => {
      (deps.fileOps.createDoc as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new synthesis.DuplicateFilenameError('new-note', '/vault/books/new-note.md', '/vault/new-note.md'),
      );
      const ask = vi.fn(async () => 'open');
      deps.confirm = { ask, choose: vi.fn(), dismiss: vi.fn(), subscribe: () => () => {} } as unknown as NavigateDeps['confirm'];
      setMockDoc(deps, 'item-1', { path: '/vault/old.md', filename: 'old.md', mkdn: 'old', isDirty: false, lastModified: 1, lastSaved: 1 });
      const nav2 = createNavigate(deps);

      await nav2.openByFilename('new-note', { newTab: false });

      expect(ask).toHaveBeenCalledWith(expect.objectContaining({ type: 'name-conflict' }));
      expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-1', expect.objectContaining({ path: '/vault/books/new-note.md' }));
    });

    it('duplicate held by media; "open" opens it as a Media tab under its own name', async () => {
      (deps.fileOps.createDoc as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new synthesis.DuplicateFilenameError('pic', '/vault/pic.png', '/vault/books/pic.md'),
      );
      const ask = vi.fn(async () => 'open');
      deps.confirm = { ask, choose: vi.fn(), dismiss: vi.fn(), subscribe: () => () => {} } as unknown as NavigateDeps['confirm'];
      const nav2 = createNavigate(deps);

      await nav2.openByFilename('pic', { newTab: false });

      expect(deps.documents.openMkdn).toHaveBeenCalledWith(expect.objectContaining({ path: '/vault/pic.png', filename: 'pic.png' }));
      expect(deps.multiplex.addItem).toHaveBeenCalledWith(expect.any(String), expect.any(String), 'Media', 'pic.png');
    });

    it('duplicate → confirm modal; "overwrite" removes the occupant, then creates', async () => {
      const conflict = new synthesis.DuplicateFilenameError('new-note', '/vault/books/new-note.md', '/vault/new-note.md');
      const createDoc = deps.fileOps.createDoc as ReturnType<typeof vi.fn>;
      createDoc.mockRejectedValueOnce(conflict);
      const overwriteOccupant = vi.fn(async (): Promise<boolean> => true);
      deps.overwriteOccupant = overwriteOccupant;
      deps.confirm = { ask: vi.fn(async () => 'overwrite'), choose: vi.fn(), dismiss: vi.fn(), subscribe: () => () => {} } as unknown as NavigateDeps['confirm'];
      const nav2 = createNavigate(deps);

      await nav2.openByFilename('new-note', { newTab: false });

      expect(overwriteOccupant).toHaveBeenCalledWith(conflict);
      expect(createDoc).toHaveBeenCalledTimes(2);
    });

    it('duplicate → "overwrite": the occupant\'s clean tabs follow to the new note before it opens', async () => {
      const conflict = new synthesis.DuplicateFilenameError('new-note', '/vault/books/new-note.md', '/vault/new-note.md');
      const createDoc = deps.fileOps.createDoc as ReturnType<typeof vi.fn>;
      createDoc.mockRejectedValueOnce(conflict);
      deps.overwriteOccupant = vi.fn(async (): Promise<boolean> => true);
      const replaced = vi.fn(async (): Promise<void> => {});
      deps.replaced = replaced;
      deps.confirm = { ask: vi.fn(async () => 'overwrite'), choose: vi.fn(), dismiss: vi.fn(), subscribe: () => () => {} } as unknown as NavigateDeps['confirm'];
      const nav2 = createNavigate(deps);

      await nav2.openByFilename('new-note', { newTab: false });

      expect(replaced).toHaveBeenCalledWith('/vault/books/new-note.md', '/vault/new-note.md');
      // the open reads the note it shows: that comes after the follow
      expect(replaced.mock.invocationCallOrder[0]).toBeLessThan((deps.cmd.read as ReturnType<typeof vi.fn>).mock.invocationCallOrder.at(-1) ?? 0);
    });

    it('failure: an overwrite that failed follows no tab', async () => {
      const createDoc = deps.fileOps.createDoc as ReturnType<typeof vi.fn>;
      createDoc.mockRejectedValueOnce(
        new synthesis.DuplicateFilenameError('new-note', '/vault/books/new-note.md', '/vault/new-note.md'),
      );
      deps.overwriteOccupant = vi.fn(async (): Promise<boolean> => false);
      const replaced = vi.fn(async (): Promise<void> => {});
      deps.replaced = replaced;
      deps.confirm = { ask: vi.fn(async () => 'overwrite'), choose: vi.fn(), dismiss: vi.fn(), subscribe: () => () => {} } as unknown as NavigateDeps['confirm'];
      const nav2 = createNavigate(deps);

      await nav2.openByFilename('new-note', { newTab: false });
      expect(replaced).not.toHaveBeenCalled();
    });

    it('duplicate → confirm modal; "alter" creates under the typed name', async () => {
      const createDoc = deps.fileOps.createDoc as ReturnType<typeof vi.fn>;
      createDoc.mockRejectedValueOnce(
        new synthesis.DuplicateFilenameError('new-note', '/vault/books/new-note.md', '/vault/new-note.md'),
      );
      const askName = vi.fn(async (): Promise<string> => 'other-note');
      deps.confirm = { ask: vi.fn(async () => 'alter'), askName, choose: vi.fn(), dismiss: vi.fn(), subscribe: () => () => {} } as unknown as NavigateDeps['confirm'];
      const nav2 = createNavigate(deps);

      await nav2.openByFilename('new-note', { newTab: false });

      expect(askName).toHaveBeenCalledWith(expect.objectContaining({ value: 'new-note' }));
      expect(createDoc).toHaveBeenLastCalledWith('other-note');
    });

    it('duplicate → "alter" asks with a Create button, since the name typed creates the note', async () => {
      const createDoc = deps.fileOps.createDoc as ReturnType<typeof vi.fn>;
      createDoc.mockRejectedValueOnce(
        new synthesis.DuplicateFilenameError('new-note', '/vault/books/new-note.md', '/vault/new-note.md'),
      );
      const askName = vi.fn(async (): Promise<string | null> => null);
      deps.confirm = { ask: vi.fn(async () => 'alter'), askName, choose: vi.fn(), dismiss: vi.fn(), subscribe: () => () => {} } as unknown as NavigateDeps['confirm'];
      const nav2 = createNavigate(deps);

      await nav2.openByFilename('new-note', { newTab: false });

      expect(askName).toHaveBeenCalledWith(expect.objectContaining({ title: 'Pick another name', label: 'Create' }));
    });

    it('duplicate → confirm modal; "alter" then cancel creates nothing', async () => {
      const createDoc = deps.fileOps.createDoc as ReturnType<typeof vi.fn>;
      createDoc.mockRejectedValueOnce(
        new synthesis.DuplicateFilenameError('new-note', '/vault/books/new-note.md', '/vault/new-note.md'),
      );
      deps.confirm = { ask: vi.fn(async () => 'alter'), askName: vi.fn(async () => null), choose: vi.fn(), dismiss: vi.fn(), subscribe: () => () => {} } as unknown as NavigateDeps['confirm'];
      const nav2 = createNavigate(deps);

      await nav2.openByFilename('new-note', { newTab: false });

      expect(createDoc).toHaveBeenCalledTimes(1);
    });

    it('failure: an overwrite that failed (and told the user) creates nothing, and does not throw', async () => {
      const createDoc = deps.fileOps.createDoc as ReturnType<typeof vi.fn>;
      createDoc.mockRejectedValueOnce(
        new synthesis.DuplicateFilenameError('new-note', '/vault/books/new-note.md', '/vault/new-note.md'),
      );
      deps.overwriteOccupant = vi.fn(async (): Promise<boolean> => false);
      deps.confirm = { ask: vi.fn(async () => 'overwrite'), choose: vi.fn(), dismiss: vi.fn(), subscribe: () => () => {} } as unknown as NavigateDeps['confirm'];
      const nav2 = createNavigate(deps);

      await nav2.openByFilename('new-note', { newTab: false });
      expect(createDoc).toHaveBeenCalledTimes(1);
    });

    it('failure: a rejecting overwrite rejects and creates nothing', async () => {
      const createDoc = deps.fileOps.createDoc as ReturnType<typeof vi.fn>;
      createDoc.mockRejectedValueOnce(
        new synthesis.DuplicateFilenameError('new-note', '/vault/books/new-note.md', '/vault/new-note.md'),
      );
      deps.overwriteOccupant = vi.fn(async (): Promise<boolean> => { throw new Error('no trash'); });
      deps.confirm = { ask: vi.fn(async () => 'overwrite'), choose: vi.fn(), dismiss: vi.fn(), subscribe: () => () => {} } as unknown as NavigateDeps['confirm'];
      const nav2 = createNavigate(deps);

      await expect(nav2.openByFilename('new-note', { newTab: false })).rejects.toThrow(/no trash/);
      expect(createDoc).toHaveBeenCalledTimes(1);
    });

    it('duplicate → confirm modal; "abort" does NOT open the existing file', async () => {
      (deps.fileOps.createDoc as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new synthesis.DuplicateFilenameError('new-note', '/vault/books/new-note.md', '/vault/new-note.md'),
      );
      deps.confirm = { ask: vi.fn(async () => 'abort'), choose: vi.fn(), dismiss: vi.fn(), subscribe: () => () => {} } as unknown as NavigateDeps['confirm'];
      const nav2 = createNavigate(deps);

      await nav2.openByFilename('new-note', { newTab: false });

      expect(deps.cmd.read).not.toHaveBeenCalledWith('/vault/books/new-note.md', { as: 'uri' });
    });

    // the doctype bug: a prefixed zombie link must be created via the doctype-aware path
    // (fileOps.createDoc → doctype dir), NOT a plain root stub. The adapter never
    // answers null: a no-doctype name gets the command's default root scaffold.
    it('routes a doctype-prefixed zombie link through fileOps.createDoc (doctype dir, not root)', async () => {
      (deps.fileOps.createDoc as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ path: '/vault/tree/index/i.foo.md', filename: 'i.foo' });
      const nav2 = createNavigate(deps);
      setMockDoc(deps, 'item-1', {
        path: '/vault/old.md', filename: 'old.md', mkdn: 'old', isDirty: false, lastModified: 1, lastSaved: 1,
      });

      await nav2.openByFilename('i.foo', { newTab: false });

      expect(deps.fileOps.createDoc).toHaveBeenCalledWith('i.foo');
      // opened the doctype-placed file; did NOT write a plain root stub
      expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-1', expect.objectContaining({
        path: '/vault/tree/index/i.foo.md',
      }));
    });

    it('a no-doctype name STILL creates through the command (the old stub fallback is dead)', async () => {
      await nav.openByFilename('new-note', { newTab: false });

      expect(deps.fileOps.createDoc).toHaveBeenCalledWith('new-note');
    });

  });

  describe('newTab: true (new tab)', () => {

    it('creates new tab via openMkdn + addItem', async () => {
      await nav.openFilePath('/vault/new-file.md', 'new-file.md', { newTab: true });

      expect(deps.documents.openMkdn).toHaveBeenCalled();
      expect(deps.documents.replaceDocument).not.toHaveBeenCalled();
      expect(deps.documents.saveFile).not.toHaveBeenCalled();
    });

    it('does not push to nav stack', async () => {
      await nav.openFilePath('/vault/new-file.md', 'new-file.md', { newTab: true });

      expect(pushNavigation).not.toHaveBeenCalled();
    });

  });

  // de-dup / focus-existing (Obsidian-style follow behavior)
  describe('openFilePath — editor keyboard focus (focusEditor opt)', () => {

    it('defaults to requesting editor focus (wikilink follow / cmd-P → user wants to type)', async () => {
      const deps = createMockDeps();
      const nav = createNavigate(deps);

      await nav.openFilePath('/vault/new-file.md', 'new-file.md', { newTab: false });

      expect(get(nav.editorFocusReq).focus).toBe(true);
    });

    it('focusEditor:false (tree open) reveals the note but leaves keyboard focus in the tree', async () => {
      const deps = createMockDeps();
      const nav = createNavigate(deps);

      await nav.openFilePath('/vault/new-file.md', 'new-file.md', { newTab: false, focusEditor: false });

      // the note still opens (itemId set, n bumped) — only the caret grab is suppressed
      expect(get(nav.editorFocusReq).n).toBeGreaterThan(0);
      expect(get(nav.editorFocusReq).focus).toBe(false);
    });

  });

  describe('openFilePath — de-dup', () => {

    const openDoc: MkdnDoc = {
      path: '/vault/target.md', filename: 'target.md', mkdn: 'body',
      isDirty: false, lastModified: 1, lastSaved: 1,
    };

    it('a plain follow to an already-open file focuses that tab (no duplicate, no read)', async () => {
      const deps = createMockDeps({ 'open-1': openDoc });
      (deps.multiplex.findNodeWithItem as ReturnType<typeof vi.fn>).mockReturnValue({ id: 'node-9' });
      const nav = createNavigate(deps);

      await nav.openFilePath('/vault/target.md', 'target.md', { newTab: false });

      expect(deps.multiplex.setActiveItem).toHaveBeenCalledWith('node-9', 'open-1');
      expect(deps.documents.openMkdn).not.toHaveBeenCalled();      // no new tab
      expect(deps.cmd.read).not.toHaveBeenCalled(); // didn't even read the file
      // focus BOTH pointers so pane-scoped shortcuts (tab-switch/split) follow the tab
      expect(get(deps.activeNodeIdWithEditor)).toBe('node-9');
      expect(get(deps.activeNodeId)).toBe('node-9');
      // request editor keyboard focus (kind 'refocus' → also plays the focus-runner)
      expect(get(nav.editorFocusReq).itemId).toBe('open-1');
      expect(get(nav.editorFocusReq).n).toBeGreaterThan(0);
      expect(get(nav.editorFocusReq).kind).toBe('refocus');
    });

    it('focusEditor:false (tree open) reveals the already-open tab WITHOUT requesting editor focus', async () => {
      const deps = createMockDeps({ 'open-1': openDoc });
      (deps.multiplex.findNodeWithItem as ReturnType<typeof vi.fn>).mockReturnValue({ id: 'node-9' });
      const nav = createNavigate(deps);

      await nav.openFilePath('/vault/target.md', 'target.md', { newTab: false, focusEditor: false });

      // still reveals the tab + moves the pane pointers (runner plays, caret stays put)
      expect(deps.multiplex.setActiveItem).toHaveBeenCalledWith('node-9', 'open-1');
      expect(get(nav.editorFocusReq).kind).toBe('refocus');
      // but does NOT ask the editor to grab keyboard focus
      expect(get(nav.editorFocusReq).focus).toBe(false);
    });

    it('Cmd/Ctrl-click (forceNew) opens a new tab even if the file is already open', async () => {
      const deps = createMockDeps({ 'open-1': openDoc });
      const nav = createNavigate(deps);

      await nav.openFilePath('/vault/target.md', 'target.md', { newTab: true });

      expect(deps.documents.openMkdn).toHaveBeenCalled();          // forced a new tab
      expect(deps.multiplex.setActiveItem).not.toHaveBeenCalledWith(expect.anything(), 'open-1');
    });

    it('a plain follow to a NOT-open file falls through (reads + opens), no de-dup', async () => {
      const deps = createMockDeps({ 'open-1': openDoc });
      const nav = createNavigate(deps);

      await nav.openFilePath('/vault/other.md', 'other.md', { newTab: false });

      expect(deps.cmd.read).toHaveBeenCalledWith('/vault/other.md', { as: 'uri' });
    });

    it('de-dups across path-format drift (scan uri vs open path) via caudex filename', async () => {
      // the tab holds a path in one format (e.g. a Tauri readDir absolute path)...
      const driftDoc: MkdnDoc = {
        path: '/private/var/vault/note.md', filename: 'note.md', mkdn: 'x',
        isDirty: false, lastModified: 1, lastSaved: 1,
      };
      const deps = createMockDeps({ 'open-7': driftDoc });
      // ...while the wikilink resolves through caudex to a DIFFERENT raw string
      (deps.caudex.describeRef as ReturnType<typeof vi.fn>).mockImplementation(
        (f: string) => ({
          name: f, state: (f ? 'live' : 'void') as 'live' | 'zombie' | 'void', type: undefined,
          uri: f === 'note' ? '/vault/note.md' : (f ? `/vault/${f}.md` : null), title: null, creatable: false,
        }),
      );
      (deps.multiplex.findNodeWithItem as ReturnType<typeof vi.fn>).mockReturnValue({ id: 'node-7' });
      const nav = createNavigate(deps);

      // follow [[note]] → resolves to '/vault/note.md' ≠ the open doc's path,
      // but both share basename 'note' → still focuses the open tab (no new tab, no read).
      await nav.openByFilename('note', { newTab: false });

      expect(deps.multiplex.setActiveItem).toHaveBeenCalledWith('node-7', 'open-7');
      expect(deps.documents.openMkdn).not.toHaveBeenCalled();
      expect(deps.cmd.read).not.toHaveBeenCalled();
    });

    // the actual bug: the `documents` store accumulates stale doc entries (closed
    // tabs / superseded docs) that still carry a path but no live pane. de-dup must
    // ignore those stale entries, else it "matches" a docId with no tab → focus fails →
    // clobbers the current tab even when the file IS open elsewhere.
    it('skips a stale doc entry and focuses the LIVE tab for the same file', async () => {
      const stale: MkdnDoc = {
        path: '/vault/note.md', filename: 'note.md', mkdn: 'old',
        isDirty: false, lastModified: 1, lastSaved: 1,
      };
      const live: MkdnDoc = {
        path: '/vault/note.md', filename: 'note.md', mkdn: 'current',
        isDirty: false, lastModified: 1, lastSaved: 1,
      };
      // stale-id first (insertion order) — the old code returned it and bailed
      const deps = createMockDeps({ 'stale-id': stale, 'live-id': live });
      (deps.multiplex.findNodeWithItem as ReturnType<typeof vi.fn>).mockImplementation(
        (itemId: string) => (itemId === 'live-id' ? { id: 'node-live' } : null),
      );
      const nav = createNavigate(deps);

      await nav.openFilePath('/vault/note.md', 'note.md', { newTab: false });

      expect(deps.multiplex.setActiveItem).toHaveBeenCalledWith('node-live', 'live-id');
      expect(deps.documents.openMkdn).not.toHaveBeenCalled();
      expect(deps.cmd.read).not.toHaveBeenCalled();
    });

    it('falls through (opens fresh) when the only path match is a stale entry with no tab', async () => {
      const stale: MkdnDoc = {
        path: '/vault/note.md', filename: 'note.md', mkdn: 'old',
        isDirty: false, lastModified: 1, lastSaved: 1,
      };
      const deps = createMockDeps({ 'stale-id': stale });
      (deps.multiplex.findNodeWithItem as ReturnType<typeof vi.fn>).mockReturnValue(null); // no pane
      const nav = createNavigate(deps);

      await nav.openFilePath('/vault/note.md', 'note.md', { newTab: false });

      expect(deps.multiplex.setActiveItem).not.toHaveBeenCalled();
      expect(deps.cmd.read).toHaveBeenCalledWith('/vault/note.md', { as: 'uri' });
    });

  });

});

describe('navigateStack', () => {

  function noteOpen(): { deps: NavigateDeps; nav: Navigate } {
    const note = { path: '/vault/note.md', filename: 'note.md', mkdn: '', isDirty: false, lastModified: 0, lastSaved: 0 };
    const deps = createMockDeps({ 'note-item': note as MkdnDoc });
    (deps.activeNodeId as ReturnType<typeof writable>).set('note-node');
    (deps.multiplex.findNode as ReturnType<typeof vi.fn>).mockReturnValue({ activeItemId: 'note-item', itemIds: ['note-item'] });
    return { deps, nav: createNavigate(deps) };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    callOrder = [];
    (goBack as ReturnType<typeof vi.fn>).mockReturnValue(null);
    (goForward as ReturnType<typeof vi.fn>).mockReturnValue(null);
  });

  it('navigates the focused pane when it holds a media file (not activeNodeIdWithEditor)', async () => {
    const media: MkdnDoc = {
      path: '/vault/pic.png', filename: 'pic.png', mkdn: '',
      isDirty: false, lastModified: 0, lastSaved: 0,
    };
    const deps = createMockDeps({ 'media-item': media });
    // focused on the media pane; the last-editor store points elsewhere (stale)
    (deps.activeNodeId as ReturnType<typeof writable>).set('media-node');
    (deps.activeNodeIdWithEditor as ReturnType<typeof writable>).set('other-node');
    (deps.multiplex.findNode as ReturnType<typeof vi.fn>).mockImplementation((id: string) =>
                                                                               id === 'media-node'
                                                                                 ? { activeItemId: 'media-item', itemIds: ['media-item'] }
                                                                                 : { activeItemId: 'other-item', itemIds: ['other-item'] }
                                                                             );
    // navstack has a markdown note behind the media file
    (goBack as ReturnType<typeof vi.fn>).mockReturnValue('/vault/note.md');

    const nav = createNavigate(deps);
    await nav.navigateStack('back');

    // operated on the FOCUSED media pane's item — replaced with the note + retyped Editor
    expect(goBack).toHaveBeenCalledWith('media-item', '/vault/pic.png');
    expect(deps.documents.replaceDocument).toHaveBeenCalledWith(
      'media-item', expect.objectContaining({ path: '/vault/note.md' }));
    expect(deps.multiplex.setItemType).toHaveBeenCalledWith('media-item', 'Editor');
  });

  it('a media target swaps in with no text read: the viewer reads the path itself', async () => {
    (goBack as ReturnType<typeof vi.fn>).mockReturnValue('/vault/pic.png');
    const { deps, nav } = noteOpen();

    await nav.navigateStack('back');

    expect(deps.cmd.read).not.toHaveBeenCalled();
    expect(deps.documents.replaceDocument).toHaveBeenCalledWith(
      'note-item', expect.objectContaining({ path: '/vault/pic.png', mkdn: '' }));
    expect(deps.multiplex.setItemType).toHaveBeenCalledWith('note-item', 'Media');
  });

  it('a refused read leaves the current doc in place', async () => {
    (goBack as ReturnType<typeof vi.fn>).mockReturnValue('/vault/other.md');
    const { deps, nav } = noteOpen();
    (deps.cmd.read as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('read: outside the vault'));

    await nav.navigateStack('back');

    expect(deps.documents.replaceDocument).not.toHaveBeenCalled();
  });

  it('falls back to the last editor pane when the focused pane holds no file', async () => {
    const note: MkdnDoc = {
      path: '/vault/note.md', filename: 'note.md', mkdn: 'x',
      isDirty: false, lastModified: 0, lastSaved: 0,
    };
    const deps = createMockDeps({ 'editor-item': note });
    // focused on a non-file pane (e.g. graph) with no doc; editor pane is elsewhere
    (deps.activeNodeId as ReturnType<typeof writable>).set('graph-node');
    (deps.activeNodeIdWithEditor as ReturnType<typeof writable>).set('editor-node');
    (deps.multiplex.findNode as ReturnType<typeof vi.fn>).mockImplementation((id: string) =>
                                                                               id === 'editor-node'
                                                                                 ? { activeItemId: 'editor-item', itemIds: ['editor-item'] }
                                                                                 : { activeItemId: 'graph-item', itemIds: ['graph-item'] }
                                                                             );
    (goBack as ReturnType<typeof vi.fn>).mockReturnValue('/vault/prev.md');

    const nav = createNavigate(deps);
    await nav.navigateStack('back');

    expect(goBack).toHaveBeenCalledWith('editor-item', '/vault/note.md');
    expect(deps.documents.replaceDocument).toHaveBeenCalledWith(
      'editor-item', expect.objectContaining({ path: '/vault/prev.md' }));
  });

});

// #8: a file opened from the wizard/link should land in the pane the user is looking at.
// The FOCUSED pane wins when it can host an editor (empty, or already an Editor); only a
// non-editor tool pane (graph/tree) falls back to the last editor pane.
describe('openFilePath — focused pane targeting (#8)', () => {

  beforeEach(() => { vi.clearAllMocks(); callOrder = []; });

  it('opens into the FOCUSED empty pane, not the last editor pane', async () => {
    const deps = createMockDeps();
    (deps.activeNodeId as ReturnType<typeof writable>).set('focused-empty');
    (deps.activeNodeIdWithEditor as ReturnType<typeof writable>).set('prior-editor');
    (deps.multiplex.findNode as ReturnType<typeof vi.fn>).mockImplementation((id: string) =>
      id === 'focused-empty'
        ? { type: 'view', activeItemId: null, itemIds: [] }
        : { type: 'view', activeItemId: 'prior-item', itemIds: ['prior-item'] });
    const nav = createNavigate(deps);

    await nav.openFilePath('/vault/fresh.md', 'fresh.md', { newTab: false });

    // empty pane has no current tab → a NEW item is added IN the focused pane
    expect(deps.multiplex.addItem).toHaveBeenCalledWith('focused-empty', 'new-doc-id', 'Editor', 'fresh.md');
    // the stores re-sync: the focused pane is now the active editor pane
    expect(get(deps.activeNodeIdWithEditor as ReturnType<typeof writable>)).toBe('focused-empty');
  });

  it('opens into the focused EDITOR pane when it already holds an editor', async () => {
    const doc: MkdnDoc = { path: '/vault/a.md', filename: 'a.md', mkdn: '', isDirty: false, lastModified: 0, lastSaved: 0 };
    const deps = createMockDeps({ 'a1': doc });
    (deps.activeNodeId as ReturnType<typeof writable>).set('ed-a');
    (deps.activeNodeIdWithEditor as ReturnType<typeof writable>).set('ed-b');
    (deps.multiplex.findNode as ReturnType<typeof vi.fn>).mockImplementation((id: string) =>
                                                                               id === 'ed-a'
                                                                                 ? { type: 'view', activeItemId: 'a1', itemIds: ['a1'] }
                                                                                 : { type: 'view', activeItemId: 'b1', itemIds: ['b1'] }
                                                                             );
    (deps.multiplex.getItemType as ReturnType<typeof vi.fn>).mockReturnValue('Editor');
    const nav = createNavigate(deps);

    await nav.openFilePath('/vault/new.md', 'new.md', { newTab: false });

    // replaced the FOCUSED editor pane's tab (a1), not the stale activeNodeIdWithEditor (ed-b/b1)
    expect(deps.documents.replaceDocument).toHaveBeenCalledWith('a1', expect.objectContaining({ path: '/vault/new.md' }));
  });

  it('a focused NON-editor pane (graph) falls back to the last editor pane', async () => {
    const doc: MkdnDoc = { path: '/vault/old.md', filename: 'old.md', mkdn: '', isDirty: false, lastModified: 0, lastSaved: 0 };
    const deps = createMockDeps({ 'e1': doc });
    (deps.activeNodeId as ReturnType<typeof writable>).set('graph-pane');
    (deps.activeNodeIdWithEditor as ReturnType<typeof writable>).set('prior-editor');
    (deps.multiplex.findNode as ReturnType<typeof vi.fn>).mockImplementation((id: string) =>
                                                                               id === 'graph-pane'
                                                                                 ? { type: 'view', activeItemId: 'g1', itemIds: ['g1'] }
                                                                                 : { type: 'view', activeItemId: 'e1', itemIds: ['e1'] }
                                                                             );
    (deps.multiplex.getItemType as ReturnType<typeof vi.fn>).mockImplementation((id: string) => id === 'g1' ? 'Graph' : 'Editor');
    const nav = createNavigate(deps);

    await nav.openFilePath('/vault/new.md', 'new.md', { newTab: false });

    // graph pane can't host an editor → replace the prior editor pane's tab (e1)
    expect(deps.documents.replaceDocument).toHaveBeenCalledWith('e1', expect.objectContaining({ path: '/vault/new.md' }));
  });

});

// the "always open in new tab" setting SWAPS what the Cmd/Ctrl modifier does:
// default OFF → plain = current, modifier = new tab; default ON → plain = new tab,
// modifier = current. (openInNewTab = alwaysNewTab XOR modifier.)
describe('openFilePath — alwaysNewTab swaps the modifier', () => {

  const curDoc: MkdnDoc = { path: '/vault/cur.md', filename: 'cur.md', mkdn: '', isDirty: false, lastModified: 0, lastSaved: 0 };

  /** set "Always open in new tab" in the settings navigate reads */
  function withAlwaysNewTab(deps: NavigateDeps, on: boolean): NavigateDeps {
    deps.settings.set({ ...get(deps.settings), wikilinks: { alwaysNewTab: on } });
    return deps;
  }

  it('alwaysNewTab OFF: plain click replaces the current tab; modifier opens a new tab', async () => {
    // plain → replace current
    let deps = withAlwaysNewTab(createMockDeps(), false);
    setMockDoc(deps, 'item-1', curDoc);
    await createNavigate(deps).openFilePath('/vault/new.md', 'new.md', { newTab: false });
    expect(deps.documents.replaceDocument).toHaveBeenCalled();
    expect(deps.multiplex.addItem).not.toHaveBeenCalled();
    // modifier → new tab
    vi.clearAllMocks();
    deps = withAlwaysNewTab(createMockDeps(), false);
    await createNavigate(deps).openFilePath('/vault/new.md', 'new.md', { newTab: true });
    expect(deps.multiplex.addItem).toHaveBeenCalled();
  });

  it('alwaysNewTab ON: plain click opens a new tab; modifier replaces the current tab', async () => {
    // plain → new tab
    let deps = withAlwaysNewTab(createMockDeps(), true);
    await createNavigate(deps).openFilePath('/vault/new.md', 'new.md', { newTab: false });
    expect(deps.multiplex.addItem).toHaveBeenCalled();
    // modifier → replace current
    vi.clearAllMocks();
    deps = withAlwaysNewTab(createMockDeps(), true);
    setMockDoc(deps, 'item-1', curDoc);
    await createNavigate(deps).openFilePath('/vault/new.md', 'new.md', { newTab: true });
    expect(deps.documents.replaceDocument).toHaveBeenCalled();
  });

  it('a settings change to alwaysNewTab applies on the next open, with no component mounted', async () => {
    const deps: NavigateDeps = withAlwaysNewTab(createMockDeps(), false);
    setMockDoc(deps, 'item-1', curDoc);
    const nav: Navigate = createNavigate(deps);
    await nav.openFilePath('/vault/a.md', 'a.md', { newTab: false });
    expect(deps.multiplex.addItem).not.toHaveBeenCalled();

    withAlwaysNewTab(deps, true);
    await nav.openFilePath('/vault/b.md', 'b.md', { newTab: false });
    expect(deps.multiplex.addItem).toHaveBeenCalled();
  });

});

// a header-level follow ([[note#header]]) resolves the fragment against the opened
// file's content and dispatches a pendingJump to the opened item, so the editor/preview
// scroll to the section (the scroll itself is the editor/preview's job; nav just signals).
describe('openFilePath — header-level follow sets pendingJump', () => {

  it('jumps the opened item to the header line', async () => {
    const deps = createMockDeps();
    (deps.cmd.read as ReturnType<typeof vi.fn>).mockResolvedValue({
      name: 'n',
      uri: '/u',
      content: '# Test content\n'
             + '\n'
             + 'body',
    });
    const nav: Navigate = createNavigate(deps);
    await nav.openFilePath('/vault/new.md', 'new.md', { newTab: true, header: 'Test content' });
    expect(get(nav.pendingJump)).toEqual({ itemId: 'new-doc-id', line: 1 });  // openMkdn id + 1-indexed line
  });

  it('leaves pendingJump null when the header matches no heading', async () => {
    const deps = createMockDeps();
    (deps.cmd.read as ReturnType<typeof vi.fn>).mockResolvedValue({ name: 'n', uri: '/u', content: '# Test content' });
    const nav: Navigate = createNavigate(deps);
    await nav.openFilePath('/vault/new.md', 'new.md', { newTab: true, header: 'Nonexistent' });
    expect(get(nav.pendingJump)).toBeNull();
  });

  it('no header fragment → no jump', async () => {
    const deps = createMockDeps();
    const nav: Navigate = createNavigate(deps);
    await nav.openFilePath('/vault/new.md', 'new.md', { newTab: true });
    expect(get(nav.pendingJump)).toBeNull();
  });

});

// a context-result entry click opens the occurrence's file and jumps to the ref's
// own line (the snippet's 1-indexed refLineNum), passed straight through as opts.line.
describe('openFilePath — direct line follow (context entry) sets pendingJump', () => {

  it('jumps the opened item to the given 1-indexed line', async () => {
    const deps = createMockDeps();
    const nav: Navigate = createNavigate(deps);
    await nav.openFilePath('/vault/src.md', 'src.md', { newTab: true, line: 5 });
    expect(get(nav.pendingJump)).toEqual({ itemId: 'new-doc-id', line: 5 });
  });

  it('a direct line takes precedence over a header fragment', async () => {
    const deps = createMockDeps();
    (deps.cmd.read as ReturnType<typeof vi.fn>).mockResolvedValue({ name: 'n', uri: '/u', content: '# Test content' });
    const nav: Navigate = createNavigate(deps);
    await nav.openFilePath('/vault/src.md', 'src.md', { newTab: true, line: 9, header: 'Test content' });
    expect(get(nav.pendingJump)).toEqual({ itemId: 'new-doc-id', line: 9 });
  });

});

// the editor and preview take a jump through navigation, so one that mounts again does not replay it
describe('takeJump: a jump is handed out once, to its own item', () => {

  it('hands the opened item its line once, then nothing', async () => {
    const deps: NavigateDeps = createMockDeps();
    const nav: Navigate = createNavigate(deps);
    await nav.openFilePath('/vault/src.md', 'src.md', { newTab: true, line: 5 });
    expect(nav.takeJump('new-doc-id')).toBe(5);
    expect(nav.takeJump('new-doc-id')).toBeNull();
    expect(get(nav.pendingJump)).toBeNull();
  });

  it('a tool asks for a jump in an open item, and that item takes it once', () => {
    const nav: Navigate = createNavigate(createMockDeps());
    nav.requestJump('item-a', 7);
    expect(get(nav.pendingJump)).toEqual({ itemId: 'item-a', line: 7 });
    expect(nav.takeJump('item-a')).toBe(7);
    expect(nav.takeJump('item-a')).toBeNull();
  });

  it('another item takes nothing, and the jump stays pending for its own', () => {
    const deps: NavigateDeps = createMockDeps();
    const nav: Navigate = createNavigate(deps);
    nav.requestJump('item-a', 3);
    expect(nav.takeJump('item-b')).toBeNull();
    expect(get(nav.pendingJump)).toEqual({ itemId: 'item-a', line: 3 });
    expect(nav.takeJump('item-a')).toBe(3);
  });

  it('EDGE: a jump with no real line is not handed out and stays pending', () => {
    const deps: NavigateDeps = createMockDeps();
    const nav: Navigate = createNavigate(deps);
    nav.requestJump('item-a', 0);
    expect(nav.takeJump('item-a')).toBeNull();
    expect(get(nav.pendingJump)).toEqual({ itemId: 'item-a', line: 0 });
  });

  it('pendingJump starts empty', () => {
    expect(get(createNavigate(createMockDeps()).pendingJump)).toBe(null);
  });

  it('with nothing pending there is nothing to take', () => {
    const nav: Navigate = createNavigate(createMockDeps());
    expect(nav.takeJump('item-a')).toBeNull();
  });

});

// the runner plays once per request; an editor that mounts again lands the caret without it
describe('takeEditorFocus: the runner is handed out once, the caret request holds', () => {

  it('hands an open request to its item, then hands it out as a replace', () => {
    const deps: NavigateDeps = createMockDeps();
    const nav: Navigate = createNavigate(deps);
    nav.requestEditorFocus('item-a', 'open');
    expect(nav.takeEditorFocus('item-a')).toEqual({ itemId: 'item-a', n: 1, kind: 'open', focus: true });
    expect(nav.takeEditorFocus('item-a')).toEqual({ itemId: 'item-a', n: 1, kind: 'replace', focus: true });
    expect(get(nav.editorFocusReq)).toEqual({ itemId: 'item-a', n: 1, kind: 'replace', focus: true });
  });

  it('hands a refocus request out once as a refocus', () => {
    const nav: Navigate = createNavigate(createMockDeps());
    nav.requestEditorFocus('item-a', 'refocus');
    expect(nav.takeEditorFocus('item-a')?.kind).toBe('refocus');
    expect(nav.takeEditorFocus('item-a')?.kind).toBe('replace');
  });

  it('a replace request stays a replace', () => {
    const nav: Navigate = createNavigate(createMockDeps());
    nav.requestEditorFocus('item-a', 'replace');
    expect(nav.takeEditorFocus('item-a')?.kind).toBe('replace');
    expect(nav.takeEditorFocus('item-a')?.kind).toBe('replace');
  });

  it('another item takes nothing, and the request stays whole for its own', () => {
    const deps: NavigateDeps = createMockDeps();
    const nav: Navigate = createNavigate(deps);
    nav.requestEditorFocus('item-a', 'open');
    expect(nav.takeEditorFocus('item-b')).toBeNull();
    expect(get(nav.editorFocusReq).kind).toBe('open');
    expect(nav.takeEditorFocus('item-a')?.kind).toBe('open');
  });

  it('a new request after a take is handed out whole', () => {
    const nav: Navigate = createNavigate(createMockDeps());
    nav.requestEditorFocus('item-a', 'open');
    nav.takeEditorFocus('item-a');
    nav.requestEditorFocus('item-a', 'refocus');
    expect(nav.takeEditorFocus('item-a')).toEqual({ itemId: 'item-a', n: 2, kind: 'refocus', focus: true });
  });

});

// header-level zombies (RULED 2026-10-05): a [[file#header]] whose FILE is live but whose
// header matches no indexed heading (caudex CONTENTS, slug-compared — not node state) is a
// zombie; clicking it materializes `\n\n## <header>\n` at the bottom (raw fragment text) and
// jumps to it. A fully-missing file creates the stub WITH the header.
describe('openByFilename — header-level zombie (missing header materializes)', () => {

  let deps: NavigateDeps;
  let nav: Navigate;
  let disk: Record<string, string>;

  function wireHeaderMocks(headers: string[] | undefined): void {
    (deps.caudex as unknown as Record<string, unknown>).inst =
      vi.fn(() => ({ find: vi.fn(() => ({ data: { headers } })) }));
    // the write contract: update() resolves with the content it wrote (an echo, nothing stamped)
    (deps.fileOps as unknown as Record<string, unknown>).update =
      vi.fn(async (path: string, content: string): Promise<string> => { callOrder.push('fileOps.update'); disk[path] = content; return content; });
    (deps.cmd.read as ReturnType<typeof vi.fn>).mockImplementation(
      async (uri: string) => ({ name: 'note', uri, content: disk[uri] ?? '# Test content' }));
    nav = createNavigate(deps);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    callOrder = [];
    disk = { '/vault/note.md': '# Test content' };
    deps = createMockDeps();
  });

  it('a live file whose header EXISTS (slug-form fragment): no write, no create', async () => {
    wireHeaderMocks(['Real Sec']);

    await nav.openByFilename('note', { newTab: false, header: 'real-sec', createHeader: true });

    expect(deps.fileOps.update).not.toHaveBeenCalled();
  });

  it('a refused read still opens the file: nothing appended', async () => {
    wireHeaderMocks(['Other Sec']);
    (deps.cmd.read as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('EACCES'));

    await nav.openByFilename('note', { newTab: false, header: 'missing sec', createHeader: true });

    expect(deps.fileOps.update).not.toHaveBeenCalled();
    expect(deps.cmd.read).toHaveBeenCalledTimes(2);
    expect(deps.documents.openMkdn).toHaveBeenCalled();
  });

  it('a live file MISSING the header: appends `## <header>` via the marked write, then opens + jumps', async () => {
    wireHeaderMocks(['Other Sec']);

    await nav.openByFilename('note', { newTab: false, header: 'missing sec', createHeader: true });

    expect(deps.fileOps.update).toHaveBeenCalledWith(
      '/vault/note.md',
      '# Test content\n'
    + '\n'
    + '## missing sec\n',
    );
    // the append lands BEFORE the open reads the file, so the jump finds the new heading
    expect(callOrder.indexOf('fileOps.update')).toBeLessThan(callOrder.indexOf('openMkdn'));
    expect(get(nav.pendingJump)).toEqual({ itemId: 'new-doc-id', line: 3 });
  });

  it('appends the fragment RAW — a slug-form fragment becomes a slug heading (ruled)', async () => {
    wireHeaderMocks([]);

    await nav.openByFilename('note', { newTab: false, header: 'my-new-sec', createHeader: true });

    expect(deps.fileOps.update).toHaveBeenCalledWith(
      '/vault/note.md',
      '# Test content\n'
    + '\n'
    + '## my-new-sec\n',
    );
  });

  it('target open in a tab: appends to the BUFFER + saves (unsaved edits preserved), no raw write', async () => {
    wireHeaderMocks(['Other Sec']);
    setMockDoc(deps, 'item-1', {
      path: '/vault/note.md', filename: 'note.md',
      mkdn: '# Test content\n'
          + '\n'
          + 'unsaved edit',
      isDirty: true, lastModified: 1, lastSaved: 1,
    });
    nav = createNavigate(deps);

    await nav.openByFilename('note', { newTab: false, header: 'missing sec', createHeader: true });

    expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-1', expect.objectContaining({
      mkdn: '# Test content\n'
          + '\n'
          + 'unsaved edit\n'
          + '\n'
          + '## missing sec\n',
      isDirty: true,
    }));
    expect(callOrder).toContain('saveFile');
    expect(deps.fileOps.update).not.toHaveBeenCalled();
  });

  // the resurrection regression: a CLEAN open buffer can lag behind a save made in
  // another tab/window — appending to it and saving wrote the stale content (incl. a
  // DELETED heading) back to disk. Clean buffer → DISK is the truth; the buffer is
  // refreshed from the written content (marked writes skip the watcher).
  it('open tab CLEAN: appends to DISK content, not the stale buffer, and refreshes it', async () => {
    wireHeaderMocks(['Other Sec']);
    disk['/vault/note.md'] = '# Test content';   // deletion already saved to disk
    setMockDoc(deps, 'item-1', {
      path: '/vault/note.md', filename: 'note.md',
      mkdn: '# Test content\n'
          + '\n'
          + '## deleted sec\n',   // STALE clean buffer (pre-deletion)
      isDirty: false, lastModified: 1, lastSaved: 1,
    });
    nav = createNavigate(deps);

    await nav.openByFilename('note', { newTab: false, header: 'missing sec', createHeader: true });

    // disk-derived append — the stale '## deleted sec' is NOT resurrected
    expect(deps.fileOps.update).toHaveBeenCalledWith(
      '/vault/note.md',
      '# Test content\n'
    + '\n'
    + '## missing sec\n',
    );
    expect(callOrder).not.toContain('saveFile');
    // the lagging clean buffer is refreshed to the written content
    expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-1', expect.objectContaining({
      mkdn: '# Test content\n'
          + '\n'
          + '## missing sec\n',
      isDirty: false,
    }));
  });

  // the refreshed tab is based on the text it now shows: a base left at the old disk text
  // would make its next save read the append as an outside change (a false conflict)
  it('open tab CLEAN: the refreshed tab takes the written text as its base', async () => {
    wireHeaderMocks(['Other Sec']);
    disk['/vault/note.md'] = '# Test content';
    setMockDoc(deps, 'item-1', {
      path: '/vault/note.md', filename: 'note.md',
      mkdn: '# Test content\n'
          + '\n'
          + '## deleted sec\n',
      base: '# Test content\n'
          + '\n'
          + '## deleted sec\n',   // the disk text the tab was opened on, since gone stale
      isDirty: false, lastModified: 1, lastSaved: 1,
    });
    nav = createNavigate(deps);

    await nav.openByFilename('note', { newTab: false, header: 'missing sec', createHeader: true });

    expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-1', expect.objectContaining({
      mkdn: '# Test content\n'
          + '\n'
          + '## missing sec\n',
      base: '# Test content\n'
          + '\n'
          + '## missing sec\n',
      isDirty: false,
    }));
  });

  it('open tab CLEAN, header already on DISK (stale caudex): the refreshed tab takes the disk text as its base', async () => {
    wireHeaderMocks(['Other Sec']);   // caudex lags: says missing
    disk['/vault/note.md'] = '# Test content\n'
                           + '\n'
                           + '## missing sec\n';
    setMockDoc(deps, 'item-1', {
      path: '/vault/note.md', filename: 'note.md',
      mkdn: '# Test content',
      base: '# Test content',   // the tab lags the disk
      isDirty: false, lastModified: 1, lastSaved: 1,
    });
    nav = createNavigate(deps);

    await nav.openByFilename('note', { newTab: false, header: 'missing sec', createHeader: true });

    expect(deps.fileOps.update).not.toHaveBeenCalled();
    expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-1', expect.objectContaining({
      mkdn: '# Test content\n'
          + '\n'
          + '## missing sec\n',
      base: '# Test content\n'
          + '\n'
          + '## missing sec\n',
      isDirty: false,
    }));
  });

  it('header already in the DISK content (stale caudex): no second append, just open + scroll', async () => {
    wireHeaderMocks(['Other Sec']);   // caudex lags: says missing
    disk['/vault/note.md'] = '# Test content\n'
                           + '\n'
                           + '## missing sec\n';

    await nav.openByFilename('note', { newTab: false, header: 'missing sec', createHeader: true });

    expect(deps.fileOps.update).not.toHaveBeenCalled();
    expect(callOrder).not.toContain('saveFile');
    // still opens + scrolls to the existing heading
    expect(get(nav.pendingJump)).toEqual({ itemId: 'new-doc-id', line: 3 });
  });

  it('header already in a DIRTY buffer (stale caudex): no duplicate append', async () => {
    wireHeaderMocks(['Other Sec']);
    setMockDoc(deps, 'item-1', {
      path: '/vault/note.md', filename: 'note.md',
      mkdn: '# Test content\n'
          + '\n'
          + '## missing sec\n'
          + '\n'
          + 'wip', isDirty: true, lastModified: 1, lastSaved: 1,
    });
    nav = createNavigate(deps);

    await nav.openByFilename('note', { newTab: false, header: 'missing sec', createHeader: true });

    expect(deps.fileOps.update).not.toHaveBeenCalled();
    expect(callOrder).not.toContain('saveFile');
  });

  // a file can be open in SEVERAL instances (tabs/panes) — every clean one must follow
  // the written content, or the instance the user is looking at keeps the stale text
  // (and would clobber the append on its next save).
  it('ALL clean open instances are refreshed after a disk append, not just the first', async () => {
    wireHeaderMocks(['Other Sec']);
    disk['/vault/note.md'] = '# Test content';
    const docA: MkdnDoc = {
      path: '/vault/note.md', filename: 'note.md',
      mkdn: '# Test content\n'
          + '\n'
          + '## deleted sec\n',
      isDirty: false, lastModified: 1, lastSaved: 1,
    };
    const docB: MkdnDoc = {
      ...docA,
      mkdn: '# Test content\n'
          + '\n'
          + 'older stale\n',
    };
    const store = writable({ 'item-1': docA, 'item-2': docB });
    (deps.documents as Record<string, unknown>).subscribe = store.subscribe;
    nav = createNavigate(deps);

    await nav.openByFilename('note', { newTab: false, header: 'missing sec', createHeader: true });

    expect(deps.fileOps.update).toHaveBeenCalledWith(
      '/vault/note.md',
      '# Test content\n'
    + '\n'
    + '## missing sec\n',
    );
    expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-1', expect.objectContaining({
      mkdn: '# Test content\n'
          + '\n'
          + '## missing sec\n', isDirty: false,
    }));
    expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-2', expect.objectContaining({
      mkdn: '# Test content\n'
          + '\n'
          + '## missing sec\n', isDirty: false,
    }));
  });

  it('dirty instance wins; the OTHER clean instance follows the saved content', async () => {
    wireHeaderMocks(['Other Sec']);
    const dirtyDoc: MkdnDoc = {
      path: '/vault/note.md', filename: 'note.md',
      mkdn: '# Test content\n'
          + '\n'
          + 'wip edit',
      isDirty: true, lastModified: 1, lastSaved: 1,
    };
    const cleanDoc: MkdnDoc = {
      ...dirtyDoc,
      mkdn: '# Test content\n'
          + '\n'
          + 'stale\n',
      isDirty: false,
    };
    const store = writable({ 'item-1': dirtyDoc, 'item-2': cleanDoc });
    (deps.documents as Record<string, unknown>).subscribe = store.subscribe;
    nav = createNavigate(deps);

    await nav.openByFilename('note', { newTab: false, header: 'missing sec', createHeader: true });

    expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-1', expect.objectContaining({
      mkdn: '# Test content\n'
          + '\n'
          + 'wip edit\n'
          + '\n'
          + '## missing sec\n', isDirty: true,
    }));
    expect(callOrder).toContain('saveFile');
    expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-2', expect.objectContaining({
      mkdn: '# Test content\n'
          + '\n'
          + 'wip edit\n'
          + '\n'
          + '## missing sec\n', isDirty: false,
    }));
    expect(deps.fileOps.update).not.toHaveBeenCalled();
  });

  it('file missing entirely: the command creates it, then the header is appended via update', async () => {
    wireHeaderMocks(undefined);
    (deps.caudex.describeRef as ReturnType<typeof vi.fn>).mockReturnValue(
      { name: '', state: 'zombie', type: undefined, uri: null, title: null, creatable: true });

    await nav.openByFilename('new-note', { newTab: false, header: 'missing sec', createHeader: true });

    expect(deps.fileOps.createDoc).toHaveBeenCalledWith('new-note');
    // the header rides a follow-up update over the scaffolded content (same path a
    // doctype-prefixed create takes) — never a hand-built stub
    expect(deps.fileOps.update).toHaveBeenCalledWith('/vault/new-note.md', expect.stringContaining('## missing sec'));
  });

  it('doctype-prefixed create: the header is appended to the scaffolded doc', async () => {
    wireHeaderMocks(undefined);
    (deps.caudex.describeRef as ReturnType<typeof vi.fn>).mockReturnValue(
      { name: '', state: 'zombie', type: undefined, uri: null, title: null, creatable: true });
    (deps.fileOps.createDoc as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      { path: '/vault/tree/index/i.foo.md', filename: 'i.foo' });
    disk['/vault/tree/index/i.foo.md'] = ': title :: i.foo\n'
                                       + '\n'
                                       + 'scaffold';
    nav = createNavigate(deps);

    await nav.openByFilename('i.foo', { newTab: false, header: 'missing sec', createHeader: true });

    expect(deps.fileOps.update).toHaveBeenCalledWith(
      '/vault/tree/index/i.foo.md',
      ': title :: i.foo\n'
    + '\n'
    + 'scaffold\n'
    + '\n'
    + '## missing sec\n',
    );
  });

  // split-click ruling: only a FRAGMENT click carries materialize intent — a
  // filename click (no createHeader) opens the file and never appends.
  it('header missing but NO createHeader intent: no write, just opens', async () => {
    wireHeaderMocks(['Other Sec']);

    await nav.openByFilename('note', { newTab: false, header: 'missing sec' });

    expect(deps.fileOps.update).not.toHaveBeenCalled();
    expect(callOrder).toContain('openMkdn');
  });

  it('no caudex yet (pre-scan): header classification is skipped — no write', async () => {
    wireHeaderMocks(['whatever']);
    (deps.caudex as unknown as Record<string, unknown>).inst = vi.fn(() => null);
    nav = createNavigate(deps);

    await nav.openByFilename('note', { newTab: false, header: 'missing sec', createHeader: true });

    expect(deps.fileOps.update).not.toHaveBeenCalled();
  });

  it('FAILURE: append failure tells the user and still opens the file', async () => {
    wireHeaderMocks([]);
    const error: Error = new Error('disk full');
    (deps.fileOps as unknown as { update: ReturnType<typeof vi.fn> }).update =
      vi.fn(async () => { throw error; });
    nav = createNavigate(deps);

    await nav.openByFilename('note', { newTab: false, header: 'missing sec', createHeader: true });

    expect(deps.fail).toHaveBeenCalledTimes(1);
    expect(deps.fail).toHaveBeenCalledWith('Could not add "#missing sec" to "note"', error);
    expect(callOrder).toContain('openMkdn');   // the open still happens
  });

  it('a header that materializes tells the user nothing', async () => {
    wireHeaderMocks([]);
    nav = createNavigate(deps);
    await nav.openByFilename('note', { newTab: false, header: 'missing sec', createHeader: true });
    expect(deps.fail).not.toHaveBeenCalled();
  });

  // FileOps.write folds the `: mtime ::` stamp into the write and resolves with the text it
  // wrote: a clean tab based on the unstamped text would read the stamp as an outside change
  it('a note declaring `: mtime ::`: the refreshed clean tab takes the written, stamped text as its text and base', async () => {
    wireHeaderMocks(['Other Sec']);
    disk['/vault/note.md'] = ': mtime :: 2026-01-01\n'
                           + '\n'
                           + '# Test content';
    (deps.fileOps as unknown as { update: ReturnType<typeof vi.fn> }).update =
      vi.fn(async (path: string, content: string): Promise<string> => {
        callOrder.push('fileOps.update');
        disk[path] = content.replace(': mtime :: 2026-01-01', ': mtime :: 2026-01-02');
        return disk[path];
      });
    setMockDoc(deps, 'item-1', {
      path: '/vault/note.md', filename: 'note.md',
      mkdn: ': mtime :: 2026-01-01\n'
          + '\n'
          + '# Test content',
      base: ': mtime :: 2026-01-01\n'
          + '\n'
          + '# Test content',
      isDirty: false, lastModified: 1, lastSaved: 1,
    });
    nav = createNavigate(deps);

    await nav.openByFilename('note', { newTab: false, header: 'missing sec', createHeader: true });

    expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-1', expect.objectContaining({
      mkdn: ': mtime :: 2026-01-02\n'
          + '\n'
          + '# Test content\n'
          + '\n'
          + '## missing sec\n',
      base: ': mtime :: 2026-01-02\n'
          + '\n'
          + '# Test content\n'
          + '\n'
          + '## missing sec\n',
      isDirty: false,
    }));
  });

  // with Auto save off the append waits in the dirty tab for the user's save: nothing reached
  // disk, so the clean tabs on the note keep the text they show
  it('dirty append with Auto save off: the OTHER clean instance keeps its text, no refresh', async () => {
    wireHeaderMocks(['Other Sec']);
    deps.settings.set({ ...get(deps.settings), autoSave: false });
    const dirtyDoc: MkdnDoc = {
      path: '/vault/note.md', filename: 'note.md',
      mkdn: '# Test content\n'
          + '\n'
          + 'wip edit',
      isDirty: true, lastModified: 1, lastSaved: 1,
    };
    const cleanDoc: MkdnDoc = {
      ...dirtyDoc,
      mkdn: '# Test content',
      base: '# Test content',
      isDirty: false,
    };
    const store = writable({ 'item-1': dirtyDoc, 'item-2': cleanDoc });
    (deps.documents as Record<string, unknown>).subscribe = store.subscribe;
    nav = createNavigate(deps);

    await nav.openByFilename('note', { newTab: false, header: 'missing sec', createHeader: true });

    expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-1', expect.objectContaining({
      mkdn: '# Test content\n'
          + '\n'
          + 'wip edit\n'
          + '\n'
          + '## missing sec\n', isDirty: true,
    }));
    expect(callOrder).not.toContain('saveFile');
    expect(deps.fileOps.update).not.toHaveBeenCalled();
    expect(deps.documents.replaceDocument).not.toHaveBeenCalledWith('item-2', expect.anything());
  });

  // with Auto save on the dirty tab's save folds the `: mtime ::` stamp into the write: the
  // other clean tabs take the text the save wrote, or their base misses the stamp and their
  // next save meets a false conflict
  it('dirty append with Auto save on, a note declaring `: mtime ::`: the OTHER clean instance takes the written, stamped text as its text and base', async () => {
    wireHeaderMocks(['Other Sec']);
    (deps.documents.saveFile as ReturnType<typeof vi.fn>).mockImplementationOnce(async (_id: string): Promise<string> => {
      callOrder.push('saveFile');
      return ': mtime :: 2026-01-02\n'
           + '\n'
           + '# Test content\n'
           + '\n'
           + 'wip edit\n'
           + '\n'
           + '## missing sec\n';
    });
    const dirtyDoc: MkdnDoc = {
      path: '/vault/note.md', filename: 'note.md',
      mkdn: ': mtime :: 2026-01-01\n'
          + '\n'
          + '# Test content\n'
          + '\n'
          + 'wip edit',
      isDirty: true, lastModified: 1, lastSaved: 1,
    };
    const cleanDoc: MkdnDoc = {
      ...dirtyDoc,
      mkdn: ': mtime :: 2026-01-01\n'
          + '\n'
          + '# Test content',
      base: ': mtime :: 2026-01-01\n'
          + '\n'
          + '# Test content',
      isDirty: false,
    };
    const store = writable({ 'item-1': dirtyDoc, 'item-2': cleanDoc });
    (deps.documents as Record<string, unknown>).subscribe = store.subscribe;
    nav = createNavigate(deps);

    await nav.openByFilename('note', { newTab: false, header: 'missing sec', createHeader: true });

    expect(callOrder).toContain('saveFile');
    expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-2', expect.objectContaining({
      mkdn: ': mtime :: 2026-01-02\n'
          + '\n'
          + '# Test content\n'
          + '\n'
          + 'wip edit\n'
          + '\n'
          + '## missing sec\n',
      base: ': mtime :: 2026-01-02\n'
          + '\n'
          + '# Test content\n'
          + '\n'
          + 'wip edit\n'
          + '\n'
          + '## missing sec\n',
      isDirty: false,
    }));
  });

  // a save that wrote nothing (refused or failed) left the disk as it was: the other clean
  // tabs keep the text they show, based on the disk they were read from
  it('dirty append with Auto save on, a save that wrote nothing: the OTHER clean instance keeps its text, no refresh', async () => {
    wireHeaderMocks(['Other Sec']);
    (deps.documents.saveFile as ReturnType<typeof vi.fn>).mockImplementationOnce(async (_id: string): Promise<undefined> => {
      callOrder.push('saveFile');
      return undefined;
    });
    const dirtyDoc: MkdnDoc = {
      path: '/vault/note.md', filename: 'note.md',
      mkdn: '# Test content\n'
          + '\n'
          + 'wip edit',
      isDirty: true, lastModified: 1, lastSaved: 1,
    };
    const cleanDoc: MkdnDoc = {
      ...dirtyDoc,
      mkdn: '# Test content',
      base: '# Test content',
      isDirty: false,
    };
    const store = writable({ 'item-1': dirtyDoc, 'item-2': cleanDoc });
    (deps.documents as Record<string, unknown>).subscribe = store.subscribe;
    nav = createNavigate(deps);

    await nav.openByFilename('note', { newTab: false, header: 'missing sec', createHeader: true });

    expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-1', expect.objectContaining({
      mkdn: '# Test content\n'
          + '\n'
          + 'wip edit\n'
          + '\n'
          + '## missing sec\n', isDirty: true,
    }));
    expect(callOrder).toContain('saveFile');
    expect(deps.documents.replaceDocument).not.toHaveBeenCalledWith('item-2', expect.anything());
  });

});
