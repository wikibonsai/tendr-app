/**
 * confirm store — edge + failure coverage beyond the basics spec
 * (src/test/unit/gui/confirm.spec.ts): superseded asks, host calls with no
 * pending request, empty action lists, the explicit `proceed` override vs
 * the remember-silence check, and throwing deps
 */
import { describe, it, expect, vi } from 'vitest';
import { get } from 'svelte/store';
import { createConfirm, namesList, type ConfirmDeps, type ConfirmRequest } from '$lib/gui/interact/confirm';

const REQ: ConfirmRequest = {
  type: 'file-delete',
  title: 'Delete?',
  message: 'Delete this file?',
  actions: [
    { label: 'Delete', value: 'delete', variant: 'danger' },
    { label: 'Cancel', value: 'cancel' },
  ],
};

function make(deps: Partial<ConfirmDeps> = {}) {
  const setSilenced = vi.fn();
  const confirm = createConfirm({
    isSilenced: deps.isSilenced ?? ((): boolean => false),
    setSilenced: deps.setSilenced ?? setSilenced,
  });
  return { confirm, setSilenced };
}

describe('createConfirm — superseded asks', () => {

  it('a second ask supersedes the first: the stale promise resolves to ITS dismiss value', async () => {
    const { confirm } = make();
    const first = confirm.ask(REQ);
    const second = confirm.ask({ ...REQ, type: 'dup-create', title: 'Exists' });
    // the stale ask settled immediately, to the FIRST request's dismiss (last action)
    await expect(first).resolves.toBe('cancel');
    // the modal now shows the second request, still pending
    expect(get(confirm).open).toBe(true);
    expect(get(confirm).request?.type).toBe('dup-create');
    confirm.choose('delete', false);
    await expect(second).resolves.toBe('delete');
  });

});

describe('createConfirm — host calls with no pending request', () => {

  it('dismiss with nothing open is harmless (stays closed, no throw)', () => {
    const { confirm, setSilenced } = make();
    expect(() => confirm.dismiss()).not.toThrow();
    expect(get(confirm).open).toBe(false);
    expect(setSilenced).not.toHaveBeenCalled();
  });

  it('choose with nothing pending is harmless and never silences', () => {
    const { confirm, setSilenced } = make();
    expect(() => confirm.choose('delete', true)).not.toThrow();
    expect(setSilenced).not.toHaveBeenCalled();
  });

});

describe('createConfirm — degenerate action lists', () => {

  // call sites always provide actions; these pin the '' fallbacks so a future
  // empty-actions caller fails visibly in ITS tests, not silently here.
  it('a silenced ask with NO actions auto-resolves to the empty string', async () => {
    const { confirm } = make({ isSilenced: (): boolean => true });
    await expect(confirm.ask({ ...REQ, actions: [] })).resolves.toBe('');
  });

  it('dismissing a request with NO actions resolves the empty string', async () => {
    const { confirm } = make();
    const p = confirm.ask({ ...REQ, actions: [] });
    confirm.dismiss();
    await expect(p).resolves.toBe('');
  });

});

describe('createConfirm — explicit proceed override vs remember-silence', () => {

  const OVERRIDE: ConfirmRequest = {
    type: 'file-ext-change',
    title: 'Change type?',
    message: 'Retype this file?',
    proceed: 'open',   // NOT actions[0]
    actions: [
      { label: 'Replace', value: 'replace' },
      { label: 'Open', value: 'open', variant: 'primary' },
      { label: 'Abort', value: 'abort' },
    ],
  };

  it('remembering while choosing the OVERRIDDEN proceed value silences the type', async () => {
    const { confirm, setSilenced } = make();
    const p = confirm.ask(OVERRIDE);
    confirm.choose('open', true);
    await p;
    expect(setSilenced).toHaveBeenCalledWith('file-ext-change', true);
  });

  it('remembering while choosing actions[0] does NOT silence when proceed points elsewhere', async () => {
    const { confirm, setSilenced } = make();
    const p = confirm.ask(OVERRIDE);
    confirm.choose('replace', true);   // first action, but not the proceed value
    await p;
    expect(setSilenced).not.toHaveBeenCalled();
  });

});

describe('createConfirm — failure tier (deps able to fail)', () => {

  it('a throwing isSilenced escapes ask() synchronously (fail-fast, not swallowed)', () => {
    const { confirm } = make({ isSilenced: (): boolean => { throw new Error('settings unreadable'); } });
    expect(() => confirm.ask(REQ)).toThrow('settings unreadable');
    expect(get(confirm).open).toBe(false);   // modal never half-opened
  });

  it('a throwing setSilenced escapes choose() — and strands the ask', () => {
    const { confirm } = make({ setSilenced: (): void => { throw new Error('persist failed'); } });
    void confirm.ask(REQ);   // intentionally not awaited — see the todo below
    expect(() => confirm.choose('delete', true)).toThrow('persist failed');
    // the throw fired BEFORE the state reset + resolve: the modal is stuck open
    // and the ask() promise never settles.
    expect(get(confirm).open).toBe(true);
  });

  it.todo('a setSilenced failure should still settle the ask (resolve the choice, surface the persistence error separately) — today the caller awaits forever');

  describe('nameConflictDefault', () => {

    it('reads the wired setting', () => {
      const confirm = createConfirm({
        isSilenced: (): boolean => false,
        setSilenced: (): void => undefined,
        nameConflictDefault: (): string => 'overwrite',
      });
      expect(confirm.nameConflictDefault()).toBe('overwrite');
    });

    it('unwired, it asks', () => {
      expect(make().confirm.nameConflictDefault()).toBe('ask');
    });

  });

  describe('delDest', () => {

    it('reads the wired delete setting', () => {
      const confirm = createConfirm({
        isSilenced: (): boolean => false,
        setSilenced: (): void => undefined,
        delDest: (): 'trash' | 'rm' => 'rm',
      });
      expect(confirm.delDest()).toBe('rm');
    });

    it('unwired, it answers trash, the setting\'s own default', () => {
      expect(make().confirm.delDest()).toBe('trash');
    });

  });

  describe('askName', () => {

    it('opens with the value, and answers what was typed', async () => {
      const { confirm } = make();
      const answer = confirm.askName({ title: 'Pick a name', message: 'm', value: 'old', label: 'Create' });
      expect(get(confirm).request?.input).toBe('old');
      confirm.setInput('  new  ');
      confirm.choose('ok', false);
      expect(await answer).toBe('new');
    });

    it('the confirm button carries the caller\'s label, before Cancel', async () => {
      const { confirm } = make();
      const answer = confirm.askName({ title: 'Pick a name', message: 'm', value: 'old', label: 'Move' });
      expect(get(confirm).request?.actions).toEqual([
        { label: 'Move', value: 'ok', variant: 'primary' },
        { label: 'Cancel', value: 'cancel' },
      ]);
      confirm.choose('ok', false);
      expect(await answer).toBe('old');
    });

    it('a cancel or a dismiss answers null', async () => {
      const { confirm } = make();
      const dismissed = confirm.askName({ title: 'Pick a name', message: 'm', value: 'old', label: 'Create' });
      confirm.dismiss();
      expect(await dismissed).toBeNull();
    });

    it('an empty name answers null', async () => {
      const { confirm } = make();
      const answer = confirm.askName({ title: 'Pick a name', message: 'm', value: 'old', label: 'Create' });
      confirm.setInput('   ');
      confirm.choose('ok', false);
      expect(await answer).toBeNull();
    });

  });

});

describe('namesList — filenames as a confirm message lists them', () => {

  it('one name: quoted', () => {
    expect(namesList(['a.md'])).toBe('"a.md"');
  });

  it('two names: joined with and', () => {
    expect(namesList(['a.md', 'b.md'])).toBe('"a.md" and "b.md"');
  });

  it('three names: commas, then and before the last', () => {
    expect(namesList(['a.md', 'b.md', 'c.md'])).toBe('"a.md", "b.md" and "c.md"');
  });

});
