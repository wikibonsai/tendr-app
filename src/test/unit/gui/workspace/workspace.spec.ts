import { describe, it, expect, vi } from 'vitest';
import { createWorkspacePersistence, readCache, createMemoryStorage } from '$lib/gui/workspace/workspace';
import { createMultiplexStore } from '$lib/gui/multiplex/store';

const noViewStates = { dump: () => ({}), restore: () => {} };
const noReport = (): void => {};

describe('readCache', () => {

  it('passes a well-formed cache through', () => {
    const raw = {
      root: { type: 'root', id: 'r', children: [] },
      items: [{ id: 'a', type: 'Editor' }],
      viewStates: { x: 1 },
      windowSize: { w: 800, h: 600 },
      windowFullscreen: true,
      contextSplit: true,
      contextWebSplit: true,
    };
    const cache = readCache(raw);
    expect(cache.root).toEqual(raw.root);
    expect(cache.items).toEqual(raw.items);
    expect(cache.viewStates).toEqual(raw.viewStates);
    expect(cache.windowSize).toEqual({ w: 800, h: 600 });
    expect(cache.windowFullscreen).toBe(true);
    expect(cache.contextSplit).toBe(true);
    expect(cache.contextWebSplit).toBe(true);
  });

  it('defaults fields for an old cache (no contextSplit / window)', () => {
    // an old multiplex.json had no contextSplit flag → default false so the
    // downstream web-sibling fixup runs. same for contextWebSplit → the
    // web → attrs/fore/back tab split.
    const cache = readCache({ root: { type: 'root', id: 'r', children: [] }, items: [] });
    expect(cache.contextSplit).toBe(false);
    expect(cache.contextWebSplit).toBe(false);
    expect(cache.windowFullscreen).toBe(false);
    expect(cache.windowSize).toBeNull();
  });

  it('drops a non-numeric windowSize to null', () => {
    const cache = readCache({ root: {}, items: [], windowSize: { w: 'nope' } });
    expect(cache.windowSize).toBeNull();
  });

});

function mockModel() {
  return {
    snapshotLayout: vi.fn(() => ({
      root: { type: 'root', id: 'r', children: [] },
      items: [{ id: 'a', type: 'Editor' }],
      contextSplit: true,
      contextWebSplit: true,
    })),
    applyLayout: vi.fn(),
    resetLayout: vi.fn(),
    getWindowSize: vi.fn(() => ({ w: 800, h: 600 })),
    setWindowSize: vi.fn(),
    getWindowFullscreen: vi.fn(() => true),
    setWindowFullscreen: vi.fn(),
  };
}

describe('createWorkspacePersistence — orchestration (mock model)', () => {

  it('save assembles the layout cache into storage', async () => {
    const storage = createMemoryStorage();
    const model = mockModel();
    const vs = { dump: vi.fn(() => ({ k: 1 })), restore: vi.fn() };
    const ws = createWorkspacePersistence({ storage, model: model as any, viewStates: vs, report: noReport });

    await ws.save();

    const cache = storage.current();
    expect(cache.root).toEqual({ type: 'root', id: 'r', children: [] });
    expect(cache.items).toEqual([{ id: 'a', type: 'Editor' }]);
    expect(cache.viewStates).toEqual({ k: 1 });
    expect(cache.windowSize).toEqual({ w: 800, h: 600 });
    expect(cache.windowFullscreen).toBe(true);
    expect(cache.contextSplit).toBe(true);
  });

  it('save prunes orphaned per-item view states (dead uuids + "null"), keeping live + file-keyed', async () => {
    // per-item states key on multiplex item uuids; dead uuids pile up (boot's
    // default-layout instances, closed tabs — removeViewState is called nowhere)
    // and a destroy-save that read a live prop post-switch lands under 'null'.
    // NON-uuid keys (the editor's 'file:<name>' scroll states) must survive.
    const liveId = '162faa9d-b33e-4170-9282-ac27a997918b';
    const deadId = 'c95d9f98-05b6-4c72-bf7d-cb965c0f69bd';
    const storage = createMemoryStorage();
    const model = mockModel();
    model.snapshotLayout = vi.fn(() => ({
      root: { type: 'root', id: 'r', children: [] },
      items: [{ id: liveId, type: 'Knowtree' }],
      contextSplit: true,
      contextWebSplit: true,
    }));
    const vs = {
      dump: vi.fn(() => ({
        [liveId]: { collapsed: ['a'] },
        [deadId]: { collapsed: ['stale'] },
        'null': { scrollTop: 12 },
        'file:some-note': { scrollFraction: 0.5 },
      })),
      restore: vi.fn(),
    };
    const ws = createWorkspacePersistence({ storage, model: model as any, viewStates: vs, report: noReport });

    await ws.save();

    expect(storage.current().viewStates).toEqual({
      [liveId]: { collapsed: ['a'] },
      'file:some-note': { scrollFraction: 0.5 },
    });
  });

  it('load applies the layout and restores view states + window', async () => {
    const stored = {
      root: { type: 'root', id: 'r2', children: [] },
      items: [{ id: 'b', type: 'Graph' }],
      viewStates: { k: 2 },
      windowSize: { w: 1024, h: 768 },
      windowFullscreen: false,
      contextSplit: true,
    };
    const storage = createMemoryStorage(stored);
    const model = mockModel();
    const vs = { dump: vi.fn(), restore: vi.fn() };
    const ws = createWorkspacePersistence({ storage, model: model as any, viewStates: vs, report: noReport });

    await ws.load();

    expect(model.applyLayout).toHaveBeenCalledWith({ root: stored.root, items: stored.items, contextSplit: true, contextWebSplit: false, tagsSeeded: false });
    expect(vs.restore).toHaveBeenCalledWith({ k: 2 });
    expect(model.setWindowSize).toHaveBeenCalledWith(1024, 768);
    expect(model.setWindowFullscreen).toHaveBeenCalledWith(false);
  });

  it('load RESETS to the default layout when storage is empty (new vault)', async () => {
    // regression: an empty storage.read() early-returned, so switching to a vault
    // with no multiplex.json left the PREVIOUS vault's tabs/panes in place. Now it
    // resets the layout + clears view states instead.
    const storage = createMemoryStorage(null);
    const model = mockModel();
    const vs = { dump: vi.fn(), restore: vi.fn() };
    const ws = createWorkspacePersistence({ storage, model: model as any, viewStates: vs, report: noReport });

    await ws.load();

    expect(model.resetLayout).toHaveBeenCalledOnce();
    expect(vs.restore).toHaveBeenCalledWith({});
    expect(model.applyLayout).not.toHaveBeenCalled();   // default came from resetLayout, not a saved cache
    expect(model.setWindowSize).not.toHaveBeenCalled(); // window pref is NOT reset on vault switch
  });

});

describe('createWorkspacePersistence — round-trip with the real model', () => {

  it('save then load into a fresh model preserves the layout + window', async () => {
    const storage = createMemoryStorage();
    const a = createMultiplexStore((): void => {});
    a.setWindowSize(900, 700);
    const wsA = createWorkspacePersistence({ storage, model: a, viewStates: noViewStates, report: noReport });
    await wsA.save();

    const b = createMultiplexStore((): void => {});
    const wsB = createWorkspacePersistence({ storage, model: b, viewStates: noViewStates, report: noReport });
    await wsB.load();

    expect(b.snapshotLayout().root).toEqual(a.snapshotLayout().root);
    expect(b.getWindowSize()).toEqual({ w: 900, h: 700 });
  });

  it('switching to a vault with NO saved layout resets to default (no leak)', async () => {
    const model = createMultiplexStore((): void => {});
    const pristine = model.snapshotLayout().root;   // default layout

    // vault A: load a custom saved layout
    const vaultA = createMemoryStorage({
      root: { type: 'root', id: 'root', name: 'Root',
        children: [{ type: 'view', id: 'v', name: 'View', children: [], activeItemId: 'g', itemIds: ['g'] }] },
      items: [{ id: 'g', type: 'Graph' }],
      viewStates: {}, windowSize: null, windowFullscreen: false, contextSplit: true,
    });
    await createWorkspacePersistence({ storage: vaultA, model, viewStates: noViewStates, report: noReport }).load();
    expect(model.snapshotLayout().root).not.toEqual(pristine);   // custom layout is live

    // vault B: no saved multiplex.json → must reset, NOT keep vault A's layout
    const vaultB = createMemoryStorage(null);
    await createWorkspacePersistence({ storage: vaultB, model, viewStates: noViewStates, report: noReport }).load();
    expect(model.snapshotLayout().root).toEqual(pristine);       // back to default
  });

});
