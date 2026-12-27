/**
 * the app initializer (gui/init.ts): initApp creates every service with the injected
 * platform, cross-wires them, and context-registers them — ONE synth instance for the
 * whole consumer. Mounted through a harness component because setContext only works
 * during component init (the same constraint +layout satisfies by calling it at the
 * top of its script)
 */
import { describe, it, expect, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { get } from 'svelte/store';

import InitAppHarness from './fixtures/InitAppHarness.svelte';
import type { AppServices } from '$lib/gui/init';
import { askNameConflict } from '$lib/gui/interact/name-conflict';
import type { NameConflictChoice } from '$lib/gui/interact/name-conflict';
import { createMarkDeleted } from '$lib/gui/state/auto-close';
import { createMockPlatform } from '../host/mock';
import type { MockPlatform } from '../host/mock';

function initViaHarness(platform: MockPlatform = createMockPlatform([])): { app: AppServices; ctx: Record<string, unknown>; destroy: () => void } {
  let app: AppServices | null = null;
  let ctx: Record<string, unknown> | null = null;
  const target: HTMLDivElement = document.createElement('div');
  document.body.appendChild(target);
  const instance = mount(InitAppHarness, {
    target,
    props: { platform, onready: (a: AppServices, c: Record<string, unknown>) => { app = a; ctx = c; } },
  });
  flushSync();
  if (!app || !ctx) throw new Error('initApp harness never reported back');
  return { app, ctx, destroy: (): void => { unmount(instance); target.remove(); } };
}

describe('initApp — the composition root initializer', () => {

  it('builds ONE synth core and every consumer service', () => {
    const { app, destroy } = initViaHarness();
    try {
      expect(typeof app.core.synth.cmd.add).toBe('function');
      expect(typeof app.core.synth.file.update).toBe('function');
      // the consumer surface wraps the SAME instance (spread + adapters, not a second core)
      expect(app.appFileOps.create).toBe(app.core.synth.file.create);
      expect(typeof app.appFileOps.createDoc).toBe('function');
      expect(typeof app.navigate).toBe('object');
      expect(typeof app.hover.subscribe).toBe('function');
    } finally { destroy(); }
  });

  it('context-registers the same instances it returns (consumers see layout\'s world)', () => {
    const { app, ctx, destroy } = initViaHarness();
    try {
      expect(ctx.caudex).toBe(app.caudex);
      expect(ctx.documents).toBe(app.documents);
      expect(ctx.settings).toBe(app.settings);
      expect(ctx.stateFiles).toBe(app.stateFiles);
      expect(ctx.vaultConfig).toBe(app.vaultConfig);
      expect(ctx.fileOps).toBe(app.appFileOps);
      expect(ctx.toolAdapter).toBe(app.core.toolAdapter);
      expect(ctx.navigate).toBe(app.navigate);
      expect(ctx.hover).toBe(app.hover);
      expect(ctx.confirm).toBe(app.confirm);
      expect(ctx.focusItem).toBe(app.focusItem);
      expect(app.sidebars).toBeDefined();
      expect(ctx.sidebars).toBe(app.sidebars);
      expect(app.indexLogReveal).toBeDefined();
      expect(ctx.indexLogReveal).toBe(app.indexLogReveal);
      expect(app.knowtreeLogReveal).toBeDefined();
      expect(ctx.knowtreeLogReveal).toBe(app.knowtreeLogReveal);
      expect(app.fsChanged).toBeDefined();
      expect(ctx.fsChanged).toBe(app.fsChanged);
      expect(app.fileConflicts).toBeDefined();
      expect(ctx.fileConflicts).toBe(app.fileConflicts);
      expect(app.syncError).toBeDefined();
      expect(ctx.syncError).toBe(app.syncError);
      expect(app.fileOpBusy).toBeDefined();
      expect(ctx.fileOpBusy).toBe(app.fileOpBusy);
      expect(app.theme).toBeDefined();
      expect(ctx.theme).toBe(app.theme);
      expect(app.isDark).toBeDefined();
      expect(ctx.isDark).toBe(app.isDark);
      expect(app.activeNodeId).toBeDefined();
      expect(ctx.activeNodeId).toBe(app.activeNodeId);
      expect(app.activeNodeIdWithEditor).toBeDefined();
      expect(ctx.activeNodeIdWithEditor).toBe(app.activeNodeIdWithEditor);
      expect(app.searchFocusReq).toBeDefined();
      expect(ctx.searchFocusReq).toBe(app.searchFocusReq);
      expect(app.editorSearchHighlights).toBeDefined();
      expect(ctx.editorSearchHighlights).toBe(app.editorSearchHighlights);
      expect(app.editorStatus).toBeDefined();
      expect(ctx.editorStatus).toBe(app.editorStatus);
      expect(app.globalEditorMode).toBeDefined();
      expect(ctx.globalEditorMode).toBe(app.globalEditorMode);
      expect(app.dragDropIndicator).toBeDefined();
      expect(ctx.dragDropIndicator).toBe(app.dragDropIndicator);
      expect(app.openViewMenu).toBeDefined();
      expect(ctx.openViewMenu).toBe(app.openViewMenu);
      expect(app.customViewActions).toBeDefined();
      expect(ctx.customViewActions).toBe(app.customViewActions);
      expect(app.consoleOpen).toBeDefined();
      expect(ctx.consoleOpen).toBe(app.consoleOpen);
      expect(app.settingsOpenReq).toBeDefined();
      expect(ctx.settingsOpenReq).toBe(app.settingsOpenReq);
      expect(typeof app.vaultSwitch).toBe('function');
      expect(ctx.vaultSwitch).toBe(app.vaultSwitch);
    } finally { destroy(); }
  });

  it('openViewMenu defaults to null and is settable', () => {
    const { app, destroy } = initViaHarness();
    try {
      expect(get(app.openViewMenu)).toBeNull();
      app.openViewMenu.set('menu-1');
      expect(get(app.openViewMenu)).toBe('menu-1');
    } finally { destroy(); }
  });

  it('the focus item follows the layout\'s active editor pane, with nothing between', () => {
    const { app, destroy } = initViaHarness();
    try {
      const main: MultiplexNode = get(app.multiplex).children[1].children[0];
      app.multiplex.addItem(main.id, 'doc-a', 'Editor', 'a.md');
      app.activeNodeIdWithEditor.set(main.id);
      expect(get(app.focusItem.focusItemId)).toBe('doc-a');
      app.multiplex.addItem(main.id, 'doc-b', 'Editor', 'b.md');
      expect(get(app.focusItem.focusItemId)).toBe('doc-b');
    } finally { destroy(); }
  });

  it('the documents store reads Auto save from the settings store at each call, with nothing between', () => {
    const { app, destroy } = initViaHarness();
    try {
      app.documents.openMkdn({ path: '/vault/a.md', filename: 'a.md', mkdn: 'edited', isDirty: true, lastModified: 0, lastSaved: 0 });
      expect(app.documents.isAutoSave()).toBe(true);
      expect(app.documents.unsavedAt('/vault/a.md')).toEqual([]);
      app.settings.set({ ...(get(app.settings) as Settings), autoSave: false });
      expect(app.documents.isAutoSave()).toBe(false);
      expect(app.documents.unsavedAt('/vault/a.md')).toEqual(['/vault/a.md']);
      app.settings.set({ ...(get(app.settings) as Settings), autoSave: true });
      expect(app.documents.isAutoSave()).toBe(true);
    } finally { destroy(); }
  });

  it('a launch restores unsaved edits under the settings it loaded: Auto save off there, no tick writes them', async () => {
    vi.useFakeTimers();
    const platform: MockPlatform = createMockPlatform([
      { path: '/vault/a.md', content: 'a\n', isFolder: false },
      { path: '/vault/.tendr/settings.json', content: JSON.stringify({ path: '/vault', autoSave: false }), isFolder: false },
      { path: '/vault/.tendr/documents.json', content: JSON.stringify({ x: { path: '/vault/a.md', filename: 'a.md', mkdn: 'a edited\n', base: 'a\n', isDirty: true, lastModified: 0, lastSaved: 0 } }), isFolder: false },
    ]);
    const { app, destroy } = initViaHarness(platform);
    const write = vi.fn((_path: string, content: string): Promise<string> => Promise.resolve(content));
    app.documents.setFileWrite(write);
    try {
      expect(app.documents.isAutoSave()).toBe(true);
      await app.settings.load('/vault/.tendr');
      await app.documents.hydrate('/vault/.tendr');
      await vi.advanceTimersByTimeAsync(10_000);
      expect(write).not.toHaveBeenCalled();
      expect(get(app.documents).x).toMatchObject({ mkdn: 'a edited\n', isDirty: true });
    } finally { destroy(); vi.useRealTimers(); }
  });

  it('each call builds its OWN world (no module-level singletons)', () => {
    const a = initViaHarness();
    const b = initViaHarness();
    try {
      expect(a.app.core.synth).not.toBe(b.app.core.synth);
      expect(a.app.caudex).not.toBe(b.app.caudex);
      expect(a.app.indexLogReveal).not.toBe(b.app.indexLogReveal);
      expect(a.app.knowtreeLogReveal).not.toBe(b.app.knowtreeLogReveal);
      expect(a.app.fsChanged).not.toBe(b.app.fsChanged);
      expect(a.app.fileConflicts).not.toBe(b.app.fileConflicts);
      expect(a.app.syncError).not.toBe(b.app.syncError);
      expect(a.app.fileOpBusy).not.toBe(b.app.fileOpBusy);
      expect(a.app.theme).not.toBe(b.app.theme);
      expect(a.app.isDark).not.toBe(b.app.isDark);
      expect(a.app.activeNodeId).not.toBe(b.app.activeNodeId);
      expect(a.app.activeNodeIdWithEditor).not.toBe(b.app.activeNodeIdWithEditor);
      expect(a.app.searchFocusReq).not.toBe(b.app.searchFocusReq);
      expect(a.app.editorSearchHighlights).not.toBe(b.app.editorSearchHighlights);
      expect(a.app.editorStatus).not.toBe(b.app.editorStatus);
      expect(a.app.globalEditorMode).not.toBe(b.app.globalEditorMode);
      expect(a.app.dragDropIndicator).not.toBe(b.app.dragDropIndicator);
      expect(a.app.openViewMenu).not.toBe(b.app.openViewMenu);
      expect(a.app.customViewActions).not.toBe(b.app.customViewActions);
      expect(a.app.consoleOpen).not.toBe(b.app.consoleOpen);
      expect(a.app.settingsOpenReq).not.toBe(b.app.settingsOpenReq);
      expect(a.app.navigate.pendingJump).toBeDefined();
      expect(a.app.navigate.pendingJump).not.toBe(b.app.navigate.pendingJump);
      expect(a.app.navigate.editorFocusReq).toBeDefined();
      expect(a.app.navigate.editorFocusReq).not.toBe(b.app.navigate.editorFocusReq);
    } finally { a.destroy(); b.destroy(); }
  });

  it('isDark follows the theme: a dark palette theme reads dark, a light one does not', () => {
    const { app, destroy } = initViaHarness();
    try {
      app.theme.set('dark-forest');
      expect(get(app.isDark)).toBe(true);
      app.theme.set('day-garden');
      expect(get(app.isDark)).toBe(false);
    } finally { destroy(); }
  });

  it('the confirmation master switch off skips a listed confirmation: a file delete proceeds with no dialog', async () => {
    const { app, destroy } = initViaHarness();
    try {
      app.settings.set({ ...(get(app.settings) as Settings), confirmsEnabled: false });
      const asked: Promise<string> = app.confirm.ask({
        type: 'file-delete',
        title: 'Delete "a.md"?',
        message: 'This moves the file to the trash.',
        actions: [
          { label: 'Delete', value: 'delete', variant: 'danger' },
          { label: 'Cancel', value: 'cancel' },
        ],
      });
      expect(get(app.confirm).open).toBe(false);
      await expect(asked).resolves.toBe('delete');
    } finally { destroy(); }
  });

  it('closing a tab flagged deleted whose text is saved lets its doc go: nothing to reopen, the entry leaves the store', () => {
    const { app, destroy } = initViaHarness();
    try {
      const main: MultiplexNode = get(app.multiplex).children[1].children[0];
      const id: string = app.documents.openMkdn({ path: '/vault/gone.md', filename: 'gone.md', mkdn: 'text', isDirty: false, isDeleted: true, lastModified: 0, lastSaved: 0 });
      app.multiplex.addItem(main.id, id, 'Editor', 'gone.md');
      app.multiplex.rmItem(main.id, id);
      expect(get(app.documents)[id]).toBeUndefined();
      expect(app.multiplex.reopenLastClosed()).toBeNull();
    } finally { destroy(); }
  });

  it('closing a tab flagged deleted with unsaved edits keeps its doc, and the tab can reopen', () => {
    const { app, destroy } = initViaHarness();
    try {
      const main: MultiplexNode = get(app.multiplex).children[1].children[0];
      const id: string = app.documents.openMkdn({ path: '/vault/gone.md', filename: 'gone.md', mkdn: 'text edited', base: 'text', isDirty: true, isDeleted: true, lastModified: 0, lastSaved: 0 });
      app.multiplex.addItem(main.id, id, 'Editor', 'gone.md');
      app.multiplex.rmItem(main.id, id);
      expect(get(app.documents)[id]).toMatchObject({ path: '/vault/gone.md', isDirty: true });
      expect(app.multiplex.reopenLastClosed()?.itemId).toBe(id);
    } finally { destroy(); }
  });

  it('a tab closed while its file existed, whose file is deleted later, leaves no entry: its doc is released, nothing to reopen', () => {
    const { app, destroy } = initViaHarness();
    try {
      const main: MultiplexNode = get(app.multiplex).children[1].children[0];
      const id: string = app.documents.openMkdn({ path: '/vault/a.md', filename: 'a.md', mkdn: 'text', isDirty: false, lastModified: 0, lastSaved: 0 });
      app.multiplex.addItem(main.id, id, 'Editor', 'a.md');
      app.multiplex.rmItem(main.id, id);
      expect(get(app.documents)[id]).toBeDefined();
      createMarkDeleted({ documents: app.documents, multiplex: app.multiplex, settings: app.settings })('/vault/a.md');
      expect(get(app.documents)[id]).toBeUndefined();
      expect(app.multiplex.reopenLastClosed()).toBeNull();
    } finally { destroy(); }
  });

  it('a tab closed with unsaved edits, whose file is deleted later, keeps its doc flagged deleted, and the tab can reopen', () => {
    const { app, destroy } = initViaHarness();
    try {
      const main: MultiplexNode = get(app.multiplex).children[1].children[0];
      const id: string = app.documents.openMkdn({ path: '/vault/a.md', filename: 'a.md', mkdn: 'text edited', base: 'text', isDirty: true, lastModified: 0, lastSaved: 0 });
      app.multiplex.addItem(main.id, id, 'Editor', 'a.md');
      app.multiplex.rmItem(main.id, id);
      createMarkDeleted({ documents: app.documents, multiplex: app.multiplex, settings: app.settings })('/vault/a.md');
      expect(get(app.documents)[id]).toMatchObject({ path: '/vault/a.md', isDeleted: true, isDirty: true });
      expect(app.multiplex.reopenLastClosed()?.itemId).toBe(id);
    } finally { destroy(); }
  });

  it('closing a tab on a live file keeps its doc, and the tab can reopen', () => {
    const { app, destroy } = initViaHarness();
    try {
      const main: MultiplexNode = get(app.multiplex).children[1].children[0];
      const id: string = app.documents.openMkdn({ path: '/vault/a.md', filename: 'a.md', mkdn: 'text', isDirty: false, lastModified: 0, lastSaved: 0 });
      app.multiplex.addItem(main.id, id, 'Editor', 'a.md');
      app.multiplex.rmItem(main.id, id);
      expect(get(app.documents)[id]).toMatchObject({ path: '/vault/a.md' });
      expect(app.multiplex.reopenLastClosed()?.itemId).toBe(id);
    } finally { destroy(); }
  });

  it('the name-in-use dialog asks with the confirmation master switch off: its own setting decides', async () => {
    const { app, destroy } = initViaHarness();
    try {
      app.settings.set({ ...(get(app.settings) as Settings), confirmsEnabled: false });
      const asked: Promise<NameConflictChoice> = askNameConflict(app.confirm, { filename: 'a', existingUri: '/vault/a.md' });
      expect(get(app.confirm).open).toBe(true);
      expect(get(app.confirm).request?.title).toBe('Name already in use');
      app.confirm.dismiss();
      await expect(asked).resolves.toBe('abort');
    } finally { destroy(); }
  });

  it('the Pick another name prompt asks with the confirmation master switch off: it follows the name-in-use dialog', async () => {
    const { app, destroy } = initViaHarness();
    try {
      app.settings.set({ ...(get(app.settings) as Settings), confirmsEnabled: false });
      const asked: Promise<string | null> = app.confirm.askName({
        title: 'Pick another name',
        message: 'The link stays [[a]] until you edit it.',
        value: 'a',
        label: 'Create',
      });
      expect(get(app.confirm).open).toBe(true);
      expect(get(app.confirm).request?.type).toBe('name-input');
      app.confirm.setInput('b');
      app.confirm.choose('ok', false);
      await expect(asked).resolves.toBe('b');
    } finally { destroy(); }
  });

});
