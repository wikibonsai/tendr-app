import { describe, it, expect, vi } from 'vitest';
import { get } from 'svelte/store';
import { createConfirm, type ConfirmRequest } from '$lib/gui/interact/confirm';

const REQ: ConfirmRequest = {
  type: 'file-delete',
  title: 'Delete?',
  message: 'Delete this file?',
  actions: [
    { label: 'Delete', value: 'delete', variant: 'danger' },   // proceed = actions[0]
    { label: 'Cancel', value: 'cancel' },
  ],
};

/** deps model a per-type "show?" flag (false = silenced); absent = show (default on) */
function make(silenced: Record<string, boolean> = {}) {
  const show: Record<string, boolean> = {};
  for (const [t, s] of Object.entries(silenced)) show[t] = !s;   // silenced:true → show:false
  const setSilenced = vi.fn((type: string, s: boolean) => { show[type] = !s; });
  const isSilenced = (t: string): boolean => show[t] === false;
  const confirm = createConfirm({ isSilenced, setSilenced });
  return { confirm, setSilenced, show };
}

describe('createConfirm', () => {

  it('opens the modal and stays pending until the user chooses', async () => {
    const { confirm } = make();
    const p = confirm.ask(REQ);
    expect(get(confirm).open).toBe(true);
    expect(get(confirm).request?.type).toBe('file-delete');
    confirm.choose('delete', false);
    await expect(p).resolves.toBe('delete');
    expect(get(confirm).open).toBe(false);   // closed after choosing
  });

  it('choose without "don\'t show again" does NOT silence', async () => {
    const { confirm, setSilenced } = make();
    const p = confirm.ask(REQ);
    confirm.choose('delete', false);
    await p;
    expect(setSilenced).not.toHaveBeenCalled();
  });

  it('choosing the PROCEED action WITH "don\'t show again" silences the type', async () => {
    const { confirm, setSilenced } = make();
    const p = confirm.ask(REQ);
    confirm.choose('delete', true);   // 'delete' is actions[0] = the proceed action
    await p;
    expect(setSilenced).toHaveBeenCalledWith('file-delete', true);
  });

  it('checking "don\'t show again" while CANCELLING does NOT silence (never arms auto-proceed)', async () => {
    const { confirm, setSilenced } = make();
    const p = confirm.ask(REQ);
    confirm.choose('cancel', true);   // cancel is not the proceed action
    await p;
    expect(setSilenced).not.toHaveBeenCalled();
  });

  it('a silenced type resolves immediately to the PROCEED action, WITHOUT opening the modal', async () => {
    const { confirm } = make({ 'file-delete': true });
    const p = confirm.ask(REQ);
    expect(get(confirm).open).toBe(false);       // never opened
    await expect(p).resolves.toBe('delete');     // auto-proceeds with actions[0]
  });

  it('a silenced type honors an explicit `proceed` override', async () => {
    const { confirm } = make({ 'dup-create': true });
    const p = confirm.ask({
      type: 'dup-create',
      title: 'Exists',
      message: 'Open it?',
      proceed: 'open',
      actions: [{ label: 'Open existing', value: 'open', variant: 'primary' }, { label: 'Abort', value: 'abort' }],
    });
    expect(get(confirm).open).toBe(false);
    await expect(p).resolves.toBe('open');
  });

  it('silencing is per-type (silencing delete does not affect another type)', async () => {
    const { confirm } = make({ 'file-delete': true });
    const other: ConfirmRequest = { ...REQ, type: 'dup-create' };
    const p = confirm.ask(other);
    expect(get(confirm).open).toBe(true);    // dup-create not silenced → still asks
    confirm.dismiss();
    await p;
  });

  it('dismiss resolves the last action (cancel) and never silences', async () => {
    const { confirm, setSilenced } = make();
    const p = confirm.ask(REQ);
    confirm.dismiss();
    await expect(p).resolves.toBe('cancel');   // last action
    expect(setSilenced).not.toHaveBeenCalled();
  });

  it('dismiss honors an explicit `dismiss` value', async () => {
    const { confirm } = make();
    const p = confirm.ask({ ...REQ, dismiss: 'abort',
      actions: [{ label: 'Replace', value: 'replace' }, { label: 'Open', value: 'open' }, { label: 'Abort', value: 'abort' }] });
    confirm.dismiss();
    await expect(p).resolves.toBe('abort');
  });

});
