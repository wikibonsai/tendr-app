/**
 * tests for createSession — the vault open/close coordinator behind +page.svelte.
 * The value here is the ORDER (a reorder breaks vault-open) + the guards: save
 * no-ops without a config path, and either phase funnels errors to onError without throwing.
 * The concrete steps are injected, so this exercises the sequence, not the subsystems.
 * The debounced snapshot saves between open and close are the second half: the session watches
 * the stores it is handed, documents.json follows a documents change within DOCUMENTS_SAVE_DELAY_MS,
 * the layout files follow a layout or settings change within LAYOUT_SAVE_DELAY_MS, and save() drops
 * whatever is pending
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { writable } from 'svelte/store';
import type { Writable } from 'svelte/store';
import { createSession, DOCUMENTS_SAVE_DELAY_MS, LAYOUT_SAVE_DELAY_MS, type Session, type SessionDeps } from '$lib/gui/state/session';

function tracked(configPath: string | undefined = '/cfg') {
  const calls: string[] = [];
  const rec = (name: string) => vi.fn(() => { calls.push(name); });
  const recA = (name: string) => vi.fn(async () => { calls.push(name); });
  const stores: { multiplex: Writable<object>; settings: Writable<object>; documents: Writable<object> } = {
    multiplex: writable({}),
    settings: writable({}),
    documents: writable({}),
  };
  const deps: SessionDeps = {
    getConfigPath: () => configPath,
    multiplex: stores.multiplex,
    settings: stores.settings,
    documents: stores.documents,
    loadSettings: recA('loadSettings'),
    restoreSubsystems: rec('restoreSubsystems'),
    hydrateDocuments: recA('hydrateDocuments'),
    loadWorkspace: recA('loadWorkspace'),
    loadActive: rec('loadActive'),
    applyTheme: rec('applyTheme'),
    indexVault: rec('indexVault'),
    saveSettings: recA('saveSettings'),
    persistDocuments: recA('persistDocuments'),
    saveWorkspace: recA('saveWorkspace'),
    saveActive: rec('saveActive'),
    onError: vi.fn(),
  };
  return { deps, calls, stores };
}

/** the session as the page runs it: watching from the page's init, before the config path is known, then opened */
function watched(deps: SessionDeps): Session {
  const configPath: SessionDeps['getConfigPath'] = deps.getConfigPath;
  deps.getConfigPath = () => undefined;
  const session: Session = createSession(deps);
  session.watch();
  deps.getConfigPath = configPath;
  return session;
}

describe('createSession', () => {

  it('load runs the steps in the fixed order', async () => {
    const { deps, calls } = tracked();
    await createSession(deps).load();
    expect(calls).toEqual([
      'loadSettings', 'restoreSubsystems', 'hydrateDocuments', 'loadWorkspace',
      'loadActive', 'applyTheme', 'indexVault',
    ]);
    expect(deps.loadSettings).toHaveBeenCalledWith('/cfg');
  });

  it('save runs the steps in the fixed order', async () => {
    const { deps, calls } = tracked();
    await createSession(deps).save();
    expect(calls).toEqual([
      'saveSettings', 'persistDocuments', 'saveWorkspace', 'saveActive',
    ]);
    expect(deps.saveSettings).toHaveBeenCalledWith('/cfg');
  });

  it('save no-ops (no steps, no error) when there is no config path', async () => {
    const { deps, calls } = tracked();
    deps.getConfigPath = () => undefined;
    await createSession(deps).save();
    expect(calls).toEqual([]);
    expect(deps.onError).not.toHaveBeenCalled();
  });

  it('a load-step failure funnels to onError and stops the sequence (no throw)', async () => {
    const { deps, calls } = tracked();
    (deps.hydrateDocuments as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('boom'));
    await expect(createSession(deps).load()).resolves.toBeUndefined();
    expect(calls).toEqual(['loadSettings', 'restoreSubsystems']);   // stopped at the throw
    expect(deps.loadActive).not.toHaveBeenCalled();
    expect(deps.onError).toHaveBeenCalledWith('load', expect.any(Error));
  });

  it('a save-step failure funnels to onError (no throw)', async () => {
    const { deps } = tracked();
    (deps.saveSettings as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('nope'));
    await expect(createSession(deps).save()).resolves.toBeUndefined();
    expect(deps.saveWorkspace).not.toHaveBeenCalled();
    expect(deps.onError).toHaveBeenCalledWith('save', expect.any(Error));
  });

});

describe('createSession: the debounced snapshot saves', () => {

  afterEach(() => { vi.useRealTimers(); });

  it('a documents change writes documents.json alone, once the documents delay passes', async () => {
    vi.useFakeTimers();
    const { deps, calls, stores } = tracked();
    watched(deps);
    stores.documents.set({});
    await vi.advanceTimersByTimeAsync(DOCUMENTS_SAVE_DELAY_MS - 1);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual(['persistDocuments']);
    expect(deps.persistDocuments).toHaveBeenCalledWith('/cfg');
  });

  it('layoutChanged writes the layout files alone, once the layout delay passes', async () => {
    vi.useFakeTimers();
    const { deps, calls } = tracked();
    createSession(deps).layoutChanged();
    await vi.advanceTimersByTimeAsync(LAYOUT_SAVE_DELAY_MS - 1);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual(['saveSettings', 'saveWorkspace', 'saveActive']);
    expect(deps.persistDocuments).not.toHaveBeenCalled();
  });

  it('a multiplex change writes the layout files alone, once the layout delay passes', async () => {
    vi.useFakeTimers();
    const { deps, calls, stores } = tracked();
    watched(deps);
    stores.multiplex.set({});
    await vi.advanceTimersByTimeAsync(LAYOUT_SAVE_DELAY_MS - 1);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual(['saveSettings', 'saveWorkspace', 'saveActive']);
    expect(deps.persistDocuments).not.toHaveBeenCalled();
  });

  it('a settings change writes the layout files alone, once the layout delay passes', async () => {
    vi.useFakeTimers();
    const { deps, calls, stores } = tracked();
    watched(deps);
    stores.settings.set({});
    await vi.advanceTimersByTimeAsync(LAYOUT_SAVE_DELAY_MS - 1);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual(['saveSettings', 'saveWorkspace', 'saveActive']);
    expect(deps.persistDocuments).not.toHaveBeenCalled();
  });

  it('a store change before the config path is known schedules nothing, even once it is known', async () => {
    vi.useFakeTimers();
    const { deps, calls, stores } = tracked();
    deps.getConfigPath = () => undefined;
    createSession(deps).watch();
    stores.multiplex.set({});
    stores.settings.set({});
    stores.documents.set({});
    deps.getConfigPath = () => '/cfg';
    await vi.advanceTimersByTimeAsync(LAYOUT_SAVE_DELAY_MS * 2);
    expect(calls).toEqual([]);
  });

  it('a store change after watching stops schedules nothing', async () => {
    vi.useFakeTimers();
    const { deps, calls, stores } = tracked();
    deps.getConfigPath = () => undefined;
    const stop: () => void = createSession(deps).watch();
    deps.getConfigPath = () => '/cfg';
    stop();
    stores.multiplex.set({});
    stores.settings.set({});
    stores.documents.set({});
    await vi.advanceTimersByTimeAsync(LAYOUT_SAVE_DELAY_MS * 2);
    expect(calls).toEqual([]);
  });

  it('changes within the window fold into one write after the last of them, and nothing follows it', async () => {
    vi.useFakeTimers();
    const { deps, calls, stores } = tracked();
    watched(deps);
    stores.documents.set({});
    await vi.advanceTimersByTimeAsync(DOCUMENTS_SAVE_DELAY_MS - 100);
    stores.documents.set({});
    await vi.advanceTimersByTimeAsync(DOCUMENTS_SAVE_DELAY_MS - 100);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toEqual(['persistDocuments']);
    await vi.advanceTimersByTimeAsync(LAYOUT_SAVE_DELAY_MS * 3);
    expect(calls).toEqual(['persistDocuments']);
  });

  it('save() drops the pending debounced saves and writes the whole snapshot once', async () => {
    vi.useFakeTimers();
    const { deps, calls, stores } = tracked();
    const session: Session = watched(deps);
    stores.documents.set({});
    session.layoutChanged();
    await session.save();
    await vi.advanceTimersByTimeAsync(LAYOUT_SAVE_DELAY_MS * 2);
    expect(calls).toEqual([
      'saveSettings', 'persistDocuments', 'saveWorkspace', 'saveActive',
    ]);
  });

  it('a change with no config path writes nothing', async () => {
    vi.useFakeTimers();
    const { deps, calls, stores } = tracked();
    deps.getConfigPath = () => undefined;
    const session: Session = watched(deps);
    stores.documents.set({});
    session.layoutChanged();
    await vi.advanceTimersByTimeAsync(LAYOUT_SAVE_DELAY_MS * 2);
    expect(calls).toEqual([]);
    expect(deps.onError).not.toHaveBeenCalled();
  });

  it('a failed debounced save funnels to onError (no throw)', async () => {
    vi.useFakeTimers();
    const { deps, stores } = tracked();
    (deps.persistDocuments as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('nope'));
    watched(deps);
    stores.documents.set({});
    await vi.advanceTimersByTimeAsync(DOCUMENTS_SAVE_DELAY_MS);
    expect(deps.onError).toHaveBeenCalledWith('save', expect.any(Error));
  });

});
