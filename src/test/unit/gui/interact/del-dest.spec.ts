import { describe, it, expect } from 'vitest';
import * as synthesis from '@wikibonsai/synth-core';

import { DEL_DEST_OPTIONS, delDestOf, deleteLabel, deleteQuestion } from '$lib/gui/interact/del-dest';

describe('delDestOf', () => {

  it('no setting: the trash (recoverable by default)', () => {
    expect(delDestOf({} as Settings)).toBe('trash');
  });

  it('the setting picks the destination', () => {
    expect(delDestOf({ delDest: 'trash' } as Settings)).toBe('trash');
    expect(delDestOf({ delDest: 'rm' } as Settings)).toBe('rm');
  });

  it('failure: an unknown stored value throws, naming it (never a silent permanent delete)', () => {
    expect(() => delDestOf({ delDest: 'shred' } as Settings)).toThrow(/"shred"/);
  });

});

describe('deleteQuestion', () => {

  it('the trash: the question says the item moves to the trash', () => {
    expect(deleteQuestion('trash', '"notes.md"')).toBe('Move "notes.md" to the trash?');
  });

  it('rm: the question says the delete is permanent and cannot be undone', () => {
    expect(deleteQuestion('rm', '"notes.md"')).toBe('Delete "notes.md" permanently? This cannot be undone.');
  });

});

describe('deleteLabel', () => {

  it('the trash: the button reads Move to trash', () => {
    expect(deleteLabel('trash')).toBe('Move to trash');
  });

  it('rm: the button reads Delete', () => {
    expect(deleteLabel('rm')).toBe('Delete');
  });

});

describe('DEL_DEST_OPTIONS', () => {

  it('the settings list offers the trash first, then rm', () => {
    expect(DEL_DEST_OPTIONS.map((o: { value: string }): string => o.value)).toEqual(['trash', 'rm']);
  });

  it("labels every synth-core destination, in synth-core's order", () => {
    expect(DEL_DEST_OPTIONS.map((o: { value: string }): string => o.value)).toEqual([...synthesis.DEL_DESTS]);
  });

});
