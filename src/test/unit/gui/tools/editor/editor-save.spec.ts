/**
 * the editor's Save, the view menu's action, takes the save path the ⌘S hotkey takes
 * (close-tab.ts saveTab): a tab flagged deleted saves a copy, any other tab saves through
 * the store, and a copy that cannot land is told to the user. The editor is a component the
 * suite does not mount, so its wiring is read from its source
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const EDITOR_SOURCE: string = readFileSync('src/lib/gui/tools/editor/Editor.svelte', 'utf8');

/** the body of handleSave, the function the view menu's Save runs */
function handleSaveBody(): string {
  const match: RegExpMatchArray | null = EDITOR_SOURCE.match(/function handleSave\(\): Promise<void> \{\n([\s\S]*?)\n {2}\}/);
  if (!match) throw new Error('Editor.svelte declares no handleSave(): Promise<void>');
  return match[1];
}

describe('the editor menu\'s Save', () => {

  it('saves the active tab through saveTab, as the ⌘S hotkey does', () => {
    expect(handleSaveBody()).toContain('saveTab(activeItemId, closeGuardDocs(documents), platform,');
  });

  it('a copy inside the vault lands through file ops at the vault root', () => {
    expect(handleSaveBody()).toContain('{ root: ($settings as Settings).path, create: fileOps.create }');
  });

  it('a copy that cannot land is told to the user', () => {
    expect(handleSaveBody()).toContain("toasts.fail('Could not save the copy', error)");
  });

  it('no save reaches the store around saveTab', () => {
    expect(handleSaveBody()).not.toContain('documents.save(');
  });

});
