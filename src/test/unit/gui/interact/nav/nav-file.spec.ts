/**
 * navigation service — branch coverage beyond the open/de-dup/create spec
 * (src/test/unit/gui/nav-file.spec.ts): unresolved (void) names, media-file
 * opens, openViewInMain routing, navigateStack guards, and the failure tier
 * (fs reads / create / openMkdn that fail)
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { writable, get } from 'svelte/store';
import { createNavigate } from '$lib/gui/interact/nav/nav-file';
import type { Navigate, NavigateDeps } from '$lib/gui/interact/nav/nav-file';

vi.mock('$lib/gui/tools/editor/util/navstack', () => ({
  pushNavigation: vi.fn(),
  goBack: vi.fn((): string | null => null),
  goForward: vi.fn((): string | null => null),
}));
import { pushNavigation, goBack, goForward } from '$lib/gui/tools/editor/util/navstack';
import { logged } from '../../../fixtures/logged';

function makeDeps(opts: { docs?: Record<string, MkdnDoc>; settings?: Record<string, string> } = {}): NavigateDeps {
  const docsStore = writable(opts.docs ?? {});
  return {
    cmd: { read: vi.fn().mockResolvedValue({ name: 'n', uri: '/u', content: '# content' }) } as NavigateDeps['cmd'],
    platform: {
      fs: {
        stat: vi.fn().mockResolvedValue({ mtime: 777, isFolder: false }),
        exists: vi.fn().mockResolvedValue(false),
      },
      path: { join: vi.fn((...parts: string[]) => Promise.resolve(parts.join('/'))) },
    } as unknown as NavigateDeps['platform'],
    caudex: {
      describeRef: vi.fn((f: string) => ({
        name: f, state: 'live' as const, type: undefined, uri: f ? `/vault/${f}.md` : null, title: null, creatable: false,
      })),
    } as unknown as NavigateDeps['caudex'],
    documents: {
      subscribe: docsStore.subscribe,
      openMkdn: vi.fn((): string => 'new-doc-id'),
      replaceDocument: vi.fn(),
      saveFile: vi.fn(async (): Promise<void> => {}),
    } as unknown as NavigateDeps['documents'],
    multiplex: {
      findNode: vi.fn(() => ({ type: 'view', activeItemId: 'item-1', itemIds: ['item-1'] })),
      findNodeWithItem: vi.fn((): { id: string } | null => null),
      findFirstNodeWithViewType: vi.fn((): { id: string } | null => ({ id: 'editor-node' })),
      getItemType: vi.fn((): string => 'Editor'),
      setItemType: vi.fn(),
      addItem: vi.fn(),
      setActiveItem: vi.fn(),
    } as unknown as NavigateDeps['multiplex'],
    settings: writable({ wikilinks: { alwaysNewTab: false }, ...(opts.settings ?? { path: '/vault' }) }) as unknown as NavigateDeps['settings'],
    activeNodeIdWithEditor: writable('editor-node'),
    activeNodeId: writable('editor-node'),
    fileOps: {
      createDoc: vi.fn(async (name: string) => ({ path: `/vault/${name}.md`, filename: name })),
    } as unknown as NavigateDeps['fileOps'],
    fail: vi.fn(),
  };
}

// a failed open or create tells the user through deps.fail (which also logs)
beforeEach(() => {
  vi.clearAllMocks();   // the navstack module mocks persist across tests
});

describe('openByFilename — unresolved (void) names', () => {

  let deps: NavigateDeps;
  let nav: Navigate;
  beforeEach(() => {
    deps = makeDeps();
    (deps.caudex.describeRef as ReturnType<typeof vi.fn>).mockReturnValue(
      { name: 'missing', state: 'void', type: undefined, uri: null, title: null, creatable: false });
    nav = createNavigate(deps);
  });

  it('a void name whose file exists on disk opens it from the vault path', async () => {
    (deps.platform.fs.exists as ReturnType<typeof vi.fn>).mockResolvedValue(true);

    await nav.openByFilename('missing');

    expect(deps.cmd.read).toHaveBeenCalledWith('/vault/missing.md', { as: 'uri' });
  });

  it('a void name with no file on disk routes to create (through the add command)', async () => {
    (deps.platform.fs.exists as ReturnType<typeof vi.fn>).mockResolvedValue(false);

    await nav.openByFilename('missing');

    expect(deps.fileOps.createDoc).toHaveBeenCalledWith('missing');
  });

  it('with no vault path the open is a silent no-op', async () => {
    const bare = makeDeps({ settings: {} });
    (bare.caudex.describeRef as ReturnType<typeof vi.fn>).mockReturnValue(
      { name: 'missing', state: 'void', type: undefined, uri: null, title: null, creatable: false });

    await createNavigate(bare).openByFilename('missing');

    expect(bare.platform.fs.exists).not.toHaveBeenCalled();
  });

});

describe('openFilePath — media files', () => {

  it('opens a media file as a Media tab without an fs read', async () => {
    const deps = makeDeps();
    const nav = createNavigate(deps);

    await nav.openFilePath('/vault/pic.png');

    expect(deps.documents.openMkdn).toHaveBeenCalledWith(expect.objectContaining({ path: '/vault/pic.png', mkdn: '' }));
    expect(deps.multiplex.addItem).toHaveBeenCalledWith('editor-node', 'new-doc-id', 'Media', 'pic.png');
    expect(deps.cmd.read).not.toHaveBeenCalled();
    expect(get(deps.activeNodeIdWithEditor)).toBe('editor-node');
  });

  it('falls back to an existing Media pane when no Editor pane exists', async () => {
    const deps = makeDeps();
    (deps.activeNodeId as ReturnType<typeof writable>).set('');
    (deps.activeNodeIdWithEditor as ReturnType<typeof writable>).set('');
    (deps.multiplex.findFirstNodeWithViewType as ReturnType<typeof vi.fn>).mockImplementation(
      (type: string) => (type === 'Media' ? { id: 'media-node' } : null));
    const nav = createNavigate(deps);

    await nav.openFilePath('/vault/pic.png');

    expect(deps.multiplex.addItem).toHaveBeenCalledWith('media-node', 'new-doc-id', 'Media', 'pic.png');
  });

  it('with no hostable pane anywhere the media open is a silent no-op', async () => {
    const deps = makeDeps();
    (deps.activeNodeId as ReturnType<typeof writable>).set('');
    (deps.activeNodeIdWithEditor as ReturnType<typeof writable>).set('');
    (deps.multiplex.findFirstNodeWithViewType as ReturnType<typeof vi.fn>).mockReturnValue(null);
    const nav = createNavigate(deps);

    await nav.openFilePath('/vault/pic.png');

    expect(deps.documents.openMkdn).not.toHaveBeenCalled();
    expect(deps.multiplex.addItem).not.toHaveBeenCalled();
  });

  it('a media open that works tells the user nothing', async () => {
    const deps = makeDeps();
    await createNavigate(deps).openFilePath('/vault/pic.png');
    expect(deps.fail).not.toHaveBeenCalled();
  });

  it('FAILURE: a throwing openMkdn on a media open tells the user, with the original error', async () => {
    const deps = makeDeps();
    const error: Error = new Error('store corrupt');
    (deps.documents.openMkdn as ReturnType<typeof vi.fn>).mockImplementation(() => { throw error; });
    const nav = createNavigate(deps);

    await expect(nav.openFilePath('/vault/pic.png')).resolves.toBeUndefined();

    expect(deps.fail).toHaveBeenCalledWith('Could not open "pic.png"', error);
    expect(logged('error')).not.toContainEqual(expect.objectContaining({ tag: '[nav]' }));
    expect(deps.multiplex.addItem).not.toHaveBeenCalled();
  });

});

describe('openByFilename: the tab carries the resolved file\'s own name', () => {

  it('a media name keeps its own extension (no ".md" appended)', async () => {
    const deps = makeDeps();
    (deps.caudex.describeRef as ReturnType<typeof vi.fn>).mockReturnValue(
      { name: 'pic.png', state: 'live', type: undefined, uri: '/vault/pic.png', title: null, creatable: false });
    const nav = createNavigate(deps);

    await nav.openByFilename('pic.png');

    expect(deps.documents.openMkdn).toHaveBeenCalledWith(expect.objectContaining({ path: '/vault/pic.png', filename: 'pic.png' }));
    expect(deps.multiplex.addItem).toHaveBeenCalledWith('editor-node', 'new-doc-id', 'Media', 'pic.png');
  });

  it('a bare note name gets ".md"', async () => {
    const deps = makeDeps();
    const nav = createNavigate(deps);

    await nav.openByFilename('note');

    expect(deps.documents.openMkdn).toHaveBeenCalledWith(expect.objectContaining({ path: '/vault/note.md', filename: 'note.md' }));
    expect(deps.multiplex.addItem).toHaveBeenCalledWith('editor-node', 'new-doc-id', 'Editor', 'note.md');
  });

});

describe('openFilePath — text-open edges + failures', () => {

  it('a text open that works tells the user nothing', async () => {
    const deps = makeDeps();
    await createNavigate(deps).openFilePath('/vault/a.md', 'a.md');
    expect(deps.fail).not.toHaveBeenCalled();
  });

  it('FAILURE: a failing file read tells the user, with the original error, and nothing opens', async () => {
    const deps = makeDeps();
    const error: Error = new Error('EACCES');
    (deps.cmd.read as ReturnType<typeof vi.fn>).mockRejectedValue(error);
    const nav = createNavigate(deps);

    await expect(nav.openFilePath('/vault/locked.md')).resolves.toBeUndefined();

    expect(deps.fail).toHaveBeenCalledWith('Could not open "locked.md"', error);
    expect(logged('error')).not.toContainEqual(expect.objectContaining({ tag: '[nav]' }));
    expect(deps.documents.openMkdn).not.toHaveBeenCalled();
    expect(deps.documents.replaceDocument).not.toHaveBeenCalled();
  });

  it('EDGE: the toast names the display name when one is given', async () => {
    const deps = makeDeps();
    const error: Error = new Error('EACCES');
    (deps.cmd.read as ReturnType<typeof vi.fn>).mockRejectedValue(error);
    await createNavigate(deps).openFilePath('/vault/locked.md', 'Locked Note');
    expect(deps.fail).toHaveBeenCalledWith('Could not open "Locked Note"', error);
  });

  it('with no hostable pane the read happens but nothing opens', async () => {
    const deps = makeDeps();
    (deps.activeNodeId as ReturnType<typeof writable>).set('');
    (deps.activeNodeIdWithEditor as ReturnType<typeof writable>).set('');
    (deps.multiplex.findFirstNodeWithViewType as ReturnType<typeof vi.fn>).mockReturnValue(null);
    const nav = createNavigate(deps);

    await nav.openFilePath('/vault/a.md');

    expect(deps.cmd.read).toHaveBeenCalled();
    expect(deps.documents.openMkdn).not.toHaveBeenCalled();
    expect(get(nav.editorFocusReq).n).toBe(0);   // no focus request either
  });

  it('replacing a PATHLESS scratch tab skips save + navstack push but still replaces', async () => {
    const scratch: MkdnDoc = { path: '', filename: 'untitled', mkdn: 'draft', isDirty: true, lastModified: 1, lastSaved: 0 };
    const deps = makeDeps({ docs: { 'item-1': scratch } });
    const nav = createNavigate(deps);

    await nav.openFilePath('/vault/a.md', 'a.md');

    expect(deps.documents.saveFile).not.toHaveBeenCalled();    // dirty but pathless — nowhere to save
    expect(pushNavigation).not.toHaveBeenCalled();             // no path to stack
    expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-1', expect.objectContaining({ path: '/vault/a.md' }));
  });

});

describe('createAndOpen — guards + failure tier', () => {

  it('with no vault path the create is a silent no-op', async () => {
    const deps = makeDeps({ settings: {} });
    const nav = createNavigate(deps);

    await nav.createAndOpen('note');

    expect(deps.fileOps.createDoc).not.toHaveBeenCalled();
  });

  it('a create that works tells the user nothing', async () => {
    const deps = makeDeps();
    await createNavigate(deps).createAndOpen('i.note');
    expect(deps.fail).not.toHaveBeenCalled();
  });

  it('FAILURE: a createDoc failure tells the user, with the original error', async () => {
    const deps = makeDeps();
    const error: Error = new Error('almanac down');
    (deps.fileOps.createDoc as ReturnType<typeof vi.fn>).mockRejectedValue(error);
    const nav = createNavigate(deps);

    await expect(nav.createAndOpen('i.note')).resolves.toBeUndefined();

    expect(deps.fail).toHaveBeenCalledWith('Could not create "i.note"', error);
    expect(logged('error')).not.toContainEqual(expect.objectContaining({ tag: '[nav]' }));
  });

  it('EDGE: a failed ⌘N (empty name) says "a new note", not an empty quote', async () => {
    const deps = makeDeps();
    const error: Error = new Error('EACCES');
    (deps.fileOps.createDoc as ReturnType<typeof vi.fn>).mockRejectedValue(error);
    await createNavigate(deps).createAndOpen('');
    expect(deps.fail).toHaveBeenCalledWith('Could not create a new note', error);
  });

  it('FAILURE: a created file that then fails to open tells the user once, as an open', async () => {
    const deps = makeDeps();
    const error: Error = new Error('EACCES');
    (deps.cmd.read as ReturnType<typeof vi.fn>).mockRejectedValue(error);
    await createNavigate(deps).createAndOpen('i.note');
    expect(deps.fail).toHaveBeenCalledTimes(1);
    expect(deps.fail).toHaveBeenCalledWith('Could not open "i.note.md"', error);
  });

});

describe('navigateStack — guards', () => {

  it('no panes at all → no-op', async () => {
    const deps = makeDeps();
    (deps.activeNodeId as ReturnType<typeof writable>).set('');
    (deps.activeNodeIdWithEditor as ReturnType<typeof writable>).set('');

    await createNavigate(deps).navigateStack('back');

    expect(goBack).not.toHaveBeenCalled();
  });

  it('pane without an active item → no-op', async () => {
    const deps = makeDeps();
    (deps.multiplex.findNode as ReturnType<typeof vi.fn>).mockReturnValue({ type: 'view', activeItemId: null, itemIds: [] });

    await createNavigate(deps).navigateStack('back');

    expect(goBack).not.toHaveBeenCalled();
  });

  it('a doc without a path → no-op', async () => {
    const scratch: MkdnDoc = { path: '', filename: 'untitled', mkdn: '', isDirty: false, lastModified: 0, lastSaved: 0 };
    const deps = makeDeps({ docs: { 'item-1': scratch } });

    await createNavigate(deps).navigateStack('back');

    expect(goBack).not.toHaveBeenCalled();
  });

  it('at history start (goBack → null) nothing is read', async () => {
    const doc: MkdnDoc = { path: '/vault/a.md', filename: 'a.md', mkdn: '', isDirty: false, lastModified: 0, lastSaved: 0 };
    const deps = makeDeps({ docs: { 'item-1': doc } });
    (goBack as ReturnType<typeof vi.fn>).mockReturnValue(null);

    await createNavigate(deps).navigateStack('back');

    expect(goBack).toHaveBeenCalledWith('item-1', '/vault/a.md');
    expect(deps.cmd.read).not.toHaveBeenCalled();
  });

});

describe('navigateStack — forward + retyping + failure', () => {

  const doc: MkdnDoc = { path: '/vault/a.md', filename: 'a.md', mkdn: '', isDirty: false, lastModified: 0, lastSaved: 0 };

  it('forward replaces the tab with the target (stat mtimes, retyped Editor)', async () => {
    const deps = makeDeps({ docs: { 'item-1': doc } });
    (goForward as ReturnType<typeof vi.fn>).mockReturnValue('/vault/next.md');

    await createNavigate(deps).navigateStack('forward');

    expect(goForward).toHaveBeenCalledWith('item-1', '/vault/a.md');
    expect(deps.documents.replaceDocument).toHaveBeenCalledWith('item-1', expect.objectContaining({
      path: '/vault/next.md', lastModified: 777, lastSaved: 777,
    }));
    expect(deps.multiplex.setItemType).toHaveBeenCalledWith('item-1', 'Editor');
  });

  it('navigating back to a media file retypes the tab to Media', async () => {
    const deps = makeDeps({ docs: { 'item-1': doc } });
    (goBack as ReturnType<typeof vi.fn>).mockReturnValue('/vault/pic.png');

    await createNavigate(deps).navigateStack('back');

    expect(deps.multiplex.setItemType).toHaveBeenCalledWith('item-1', 'Media');
  });

  it('a working back step does not undo itself or toast', async () => {
    const deps = makeDeps({ docs: { 'item-1': doc } });
    (goBack as ReturnType<typeof vi.fn>).mockReturnValue('/vault/prev.md');

    await createNavigate(deps).navigateStack('back');

    expect(goForward).not.toHaveBeenCalled();
    expect(deps.fail).not.toHaveBeenCalled();
  });

  // the step already moved the history: a failed open steps it back, so the position is kept

  it('FAILURE: a failed read going back tells the user, undoes the step, and leaves the tab', async () => {
    const deps = makeDeps({ docs: { 'item-1': doc } });
    const error: Error = new Error('ENOENT');
    (goBack as ReturnType<typeof vi.fn>).mockReturnValue('/vault/gone.md');
    (deps.cmd.read as ReturnType<typeof vi.fn>).mockRejectedValue(error);

    await expect(createNavigate(deps).navigateStack('back')).resolves.toBeUndefined();

    expect(deps.fail).toHaveBeenCalledWith('Could not go back to "gone.md"', error);
    expect(goForward).toHaveBeenCalledWith('item-1', '/vault/gone.md');
    expect(deps.documents.replaceDocument).not.toHaveBeenCalled();
    expect(deps.multiplex.setItemType).not.toHaveBeenCalled();
  });

  it('FAILURE: a failed stat going forward tells the user and undoes the step', async () => {
    const deps = makeDeps({ docs: { 'item-1': doc } });
    const error: Error = new Error('EACCES');
    (goForward as ReturnType<typeof vi.fn>).mockReturnValue('/vault/next.md');
    (deps.platform.fs.stat as ReturnType<typeof vi.fn>).mockRejectedValue(error);

    await createNavigate(deps).navigateStack('forward');

    expect(deps.fail).toHaveBeenCalledWith('Could not go forward to "next.md"', error);
    expect(goBack).toHaveBeenCalledWith('item-1', '/vault/next.md');
    expect(deps.documents.replaceDocument).not.toHaveBeenCalled();
  });

  it('EDGE: a media target that is gone fails the same way (no read, the stat fails)', async () => {
    const deps = makeDeps({ docs: { 'item-1': doc } });
    const error: Error = new Error('ENOENT');
    (goBack as ReturnType<typeof vi.fn>).mockReturnValue('/vault/pic.png');
    (deps.platform.fs.stat as ReturnType<typeof vi.fn>).mockRejectedValue(error);

    await createNavigate(deps).navigateStack('back');

    expect(deps.cmd.read).not.toHaveBeenCalled();
    expect(deps.fail).toHaveBeenCalledWith('Could not go back to "pic.png"', error);
    expect(goForward).toHaveBeenCalledWith('item-1', '/vault/pic.png');
  });

});

describe('openViewInMain — routing', () => {

  it('fills the FOCUSED empty pane first', () => {
    const deps = makeDeps();
    (deps.activeNodeId as ReturnType<typeof writable>).set('empty-pane');
    (deps.multiplex.findNode as ReturnType<typeof vi.fn>).mockImplementation((id: string) =>
      id === 'empty-pane' ? { id: 'empty-pane', type: 'view', activeItemId: null, itemIds: [] } : null);

    createNavigate(deps).openViewInMain('Graph');

    expect(deps.multiplex.addItem).toHaveBeenCalledWith('empty-pane', expect.any(String), 'Graph', 'Graph');
    expect(deps.multiplex.setActiveItem).not.toHaveBeenCalled();
  });

  it('focuses an already-open view of the type (its matching item)', () => {
    const deps = makeDeps();
    (deps.multiplex.findFirstNodeWithViewType as ReturnType<typeof vi.fn>).mockReturnValue(
      { id: 'graph-node', itemIds: ['g1', 'g2'] });
    (deps.multiplex.getItemType as ReturnType<typeof vi.fn>).mockImplementation(
      (id: string) => (id === 'g2' ? 'Graph' : 'Editor'));

    createNavigate(deps).openViewInMain('Graph');

    expect(deps.multiplex.setActiveItem).toHaveBeenCalledWith('graph-node', 'g2');
    expect(deps.multiplex.addItem).not.toHaveBeenCalled();
  });

  it('a claimed node with NO matching item falls through to the editor pane', () => {
    const deps = makeDeps();
    (deps.multiplex.findFirstNodeWithViewType as ReturnType<typeof vi.fn>).mockReturnValue(
      { id: 'stale-node', itemIds: ['x1'] });
    // getItemType default 'Editor' — never matches 'Graph'

    createNavigate(deps).openViewInMain('Graph');

    expect(deps.multiplex.setActiveItem).not.toHaveBeenCalled();
    expect(deps.multiplex.addItem).toHaveBeenCalledWith('editor-node', expect.any(String), 'Graph', 'Graph');
  });

  it('with nowhere to open it is a silent no-op', () => {
    const deps = makeDeps();
    (deps.activeNodeId as ReturnType<typeof writable>).set('');
    (deps.activeNodeIdWithEditor as ReturnType<typeof writable>).set('');
    (deps.multiplex.findFirstNodeWithViewType as ReturnType<typeof vi.fn>).mockReturnValue(null);

    createNavigate(deps).openViewInMain('Graph');

    expect(deps.multiplex.addItem).not.toHaveBeenCalled();
    expect(deps.multiplex.setActiveItem).not.toHaveBeenCalled();
  });

});
