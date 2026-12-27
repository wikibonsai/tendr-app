/**
 * the delete setting: where a delete sends the file. `trash` (the default) is
 * recoverable, `rm` is gone for good. Every delete reads it at the call, so a change
 * applies at once. tendr-cli has the same choice as its `--del` flag. The destinations
 * themselves are synth-core's DEL_DESTS; this file only labels them
 */

import * as synthesis from '@wikibonsai/synth-core';

/** the Files settings choices, the default first */
export const DEL_DEST_OPTIONS: { value: synthesis.DelDest; label: string }[] = [
  { value: 'trash', label: 'Move to the trash' },
  { value: 'rm', label: 'Delete permanently' },
];

/** the question a delete confirm asks about `what` (a quoted name, "3 items"), as the setting answers it */
export function deleteQuestion(dest: synthesis.DelDest, what: string): string {
  return (dest === 'trash')
       ? `Move ${what} to the trash?`
       : `Delete ${what} permanently? This cannot be undone.`;
}

/** the delete confirm's button, as the setting answers it */
export function deleteLabel(dest: synthesis.DelDest): string {
  return (dest === 'trash') ? 'Move to trash' : 'Delete';
}

/** the stored setting; an unknown value throws rather than guess at a destination */
export function delDestOf(s: Settings): synthesis.DelDest {
  const stored: string = s.delDest ?? 'trash';
  const known: synthesis.DelDest | undefined = synthesis.DEL_DESTS.find((dest: synthesis.DelDest): boolean => dest === stored);
  if (known === undefined) throw new Error(`delete setting: unknown destination "${stored}"`);
  return known;
}
