import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { mount, unmount, flushSync } from 'svelte';
import { get } from 'svelte/store';
import ConfirmDialog from '$lib/gui/components/widget/ConfirmDialog.svelte';
import { createConfirm, type ConfirmController, type ConfirmRequest } from '$lib/gui/interact/confirm';
import { askNameConflict, type NameConflict } from '$lib/gui/interact/name-conflict';
import { createSettingsOpenReq } from '$lib/gui/state/settings-open';
import type { SettingsOpenReq } from '$lib/gui/state/settings-open';
import { CTX } from '$lib/gui/context';

/**
 * the single app-wide confirmation host. Driven by the shared confirm controller from
 * context (`getConfirm()`); callers `ask({...})` and the host renders N action buttons
 * + an optional "don't show again" checkbox. Pins: request rendering, action → resolve,
 * backdrop/Escape dismiss, Enter → primary-only, and the silence checkbox.
 *
 * Uses the REAL controller with fake silencing deps, so the ask→choose promise round-trip
 * is exercised end-to-end (not a hand-rolled store double). CTX key 'confirm' = CTX.CONFIRM
 */

const REQ: ConfirmRequest = {
  type: 'file-delete',
  title: 'Delete',
  message: 'Delete "notes.md"?',
  actions: [
    { label: 'Delete', value: 'delete', variant: 'danger' },
    { label: 'Keep', value: 'keep', variant: 'primary' },
  ],
};

const DIALOG_SOURCE: string = readFileSync('src/lib/gui/components/widget/ConfirmDialog.svelte', 'utf8');
const TREE_INPUT_SOURCE: string = readFileSync('src/lib/gui/tools/tree/TreeRenameInput.svelte', 'utf8');

/** the declarations of the style rule whose selector is exactly `selector`, one per entry */
function declarations(source: string, selector: string): string[] {
  const body: string | undefined = source.match(new RegExp(`\\n\\s*${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`))?.[1];
  return (body ?? '').split(';').map((d: string): string => d.trim()).filter((d: string): boolean => d !== '');
}

function setup(): {
  confirm: ConfirmController;
  setSilenced: ReturnType<typeof vi.fn>;
  settingsOpenReq: SettingsOpenReq;
  dialog: () => HTMLElement | null;
  backdrop: () => HTMLElement | null;
  buttons: () => HTMLButtonElement[];
  settingsBtn: () => HTMLButtonElement | null;
  checkbox: () => HTMLInputElement | null;
  destroy: () => void;
} {
  const setSilenced = vi.fn();
  const confirm = createConfirm({ isSilenced: () => false, setSilenced });
  const target = document.createElement('div');
  document.body.appendChild(target);
  const settingsOpenReq: SettingsOpenReq = createSettingsOpenReq();
  const instance = mount(ConfirmDialog, { target, context: new Map<string, unknown>([[CTX.CONFIRM, confirm], [CTX.SETTINGS_OPEN_REQ, settingsOpenReq]]) });
  flushSync();
  return {
    confirm,
    setSilenced,
    settingsOpenReq,
    dialog: () => target.querySelector('.confirm-dialog') as HTMLElement | null,
    backdrop: () => target.querySelector('.confirm-backdrop') as HTMLElement | null,
    // action buttons only (`.btn`) — the settings escape hatch shares the row but isn't an action
    buttons: () => Array.from(target.querySelectorAll('.confirm-actions button.btn')) as HTMLButtonElement[],
    settingsBtn: () => target.querySelector('.confirm-settings-btn') as HTMLButtonElement | null,
    checkbox: () => target.querySelector('.confirm-dontask input') as HTMLInputElement | null,
    destroy: () => { unmount(instance); target.remove(); },
  };
}

describe('ConfirmDialog', () => {

  it('renders nothing until a request is opened', () => {
    const h = setup();
    expect(h.dialog()).toBeNull();
    h.destroy();
  });

  it('renders the request title, message, and one button per action', () => {
    const h = setup();
    h.confirm.ask(REQ);
    flushSync();
    expect(h.dialog()).not.toBeNull();
    expect(h.dialog()!.querySelector('.confirm-title')?.textContent).toBe('Delete');
    expect(h.dialog()!.querySelector('.confirm-message')?.textContent).toContain('notes.md');
    expect(h.buttons().map(b => b.textContent?.trim())).toEqual(['Delete', 'Keep']);
    h.destroy();
  });

  it('clicking an action resolves ask() to that value and closes', async () => {
    const h = setup();
    const p = h.confirm.ask(REQ);
    flushSync();
    h.buttons()[0].click();   // "Delete"
    await expect(p).resolves.toBe('delete');
    flushSync();
    expect(h.dialog()).toBeNull();
    h.destroy();
  });

  it('Escape dismisses (resolves to the dismiss value = last action)', async () => {
    const h = setup();
    const p = h.confirm.ask(REQ);
    flushSync();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await expect(p).resolves.toBe('keep');
    h.destroy();
  });

  it('backdrop click dismisses', async () => {
    const h = setup();
    const p = h.confirm.ask(REQ);
    flushSync();
    h.backdrop()!.click();
    await expect(p).resolves.toBe('keep');
    h.destroy();
  });

  it('Enter fires ONLY the primary action (never a bare/destructive one)', async () => {
    const h = setup();
    const p = h.confirm.ask(REQ);
    flushSync();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await expect(p).resolves.toBe('keep');   // 'keep' is variant:'primary'
    h.destroy();
  });

  it('"don\'t show again" + an action silences that type', async () => {
    const h = setup();
    const p = h.confirm.ask(REQ);
    flushSync();
    const cb = h.checkbox()!;
    cb.checked = true;
    cb.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    h.buttons()[0].click();
    await p;
    expect(h.setSilenced).toHaveBeenCalledWith('file-delete', true);
    h.destroy();
  });

  it('settings button dismisses (never proceeds) and requests the Files settings page', async () => {
    const h = setup();
    const before: number = get(h.settingsOpenReq)?.n ?? 0;
    const p = h.confirm.ask(REQ);
    flushSync();
    h.settingsBtn()!.click();
    await expect(p).resolves.toBe('keep');   // dismiss value, NOT the destructive 'delete'
    flushSync();
    expect(h.dialog()).toBeNull();
    const req = get(h.settingsOpenReq)!;
    expect(req.page).toBe('files');
    expect(req.scrollTo).toBe('confirm-master');
    expect(req.n).toBe(before + 1);
    h.destroy();
  });

  // macOS alert layout: the checkbox gets a row of its own, so the buttons never share or wrap a row with it
  it('happy path: the "don\'t show again" checkbox sits on its own row, above the buttons', () => {
    const h = setup();
    h.confirm.ask(REQ);
    flushSync();
    const label: HTMLElement | null = h.dialog()!.querySelector('.confirm-dontask');
    const actions: HTMLElement | null = h.dialog()!.querySelector('.confirm-actions');
    expect(actions?.contains(label)).toBe(false);
    expect(label?.nextElementSibling).toBe(actions);
    h.destroy();
  });

  it('happy path: the buttons stay on one row', () => {
    expect(declarations(DIALOG_SOURCE, '.confirm-actions')).not.toContain('flex-wrap: wrap');
  });

  it('omits the checkbox when remember is false', () => {
    const h = setup();
    h.confirm.ask({ ...REQ, remember: false });
    flushSync();
    expect(h.checkbox()).toBeNull();
    h.destroy();
  });

  // the name input is a text box like the tree's name input, so it reads the same theme tokens
  it('happy path: the name input reads every theme token the tree\'s name input reads', () => {
    const themed: string[] = declarations(TREE_INPUT_SOURCE, '.tree-rename-input').filter((d: string): boolean => d.includes('var(--wb-'));
    expect(themed.length).toBeGreaterThan(0);
    expect(declarations(DIALOG_SOURCE, '.confirm-input')).toEqual(expect.arrayContaining(themed));
  });

  it('happy path: the name input keeps the message\'s gap above the buttons', () => {
    const gap: string | undefined = declarations(DIALOG_SOURCE, '.confirm-message').find((d: string): boolean => d.startsWith('margin-bottom'));
    expect(gap).toBeDefined();
    expect(declarations(DIALOG_SOURCE, '.confirm-input')).toContain(gap);
  });

  // the taken name dialog is the one that shows a full path. Both kinds put it in the text of
  // the same .confirm-message element, so one wrap rule on that element covers them both
  it('happy path: a taken note name and a taken folder name render the path as the text of the same .confirm-message element', async () => {
    const h = setup();
    const note: NameConflict = { filename: 'keeper', existingUri: '/vault/deep/nested/dir/keeper.md' };
    const folder: NameConflict = { filename: 'archive', existingUri: '/vault/deep/nested/dir/archive', folder: true };

    const noteAsk: Promise<string> = askNameConflict(h.confirm, note);
    flushSync();
    const noteMessage: HTMLElement | null = h.dialog()!.querySelector('.confirm-message');
    expect(noteMessage?.textContent).toContain(note.existingUri);
    expect(noteMessage?.children.length).toBe(0);
    h.confirm.dismiss();
    await expect(noteAsk).resolves.toBe('abort');

    const folderAsk: Promise<string> = askNameConflict(h.confirm, folder);
    flushSync();
    const folderMessage: HTMLElement | null = h.dialog()!.querySelector('.confirm-message');
    expect(folderMessage?.textContent).toContain(folder.existingUri);
    expect(folderMessage?.children.length).toBe(0);
    expect(folderMessage?.className).toBe(noteMessage?.className);
    h.confirm.dismiss();
    await expect(folderAsk).resolves.toBe('abort');
    h.destroy();
  });

});
