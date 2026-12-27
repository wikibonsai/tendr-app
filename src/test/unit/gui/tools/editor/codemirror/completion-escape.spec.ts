/**
 * end-to-end: Escape closes an OPEN completion popup — through the real event
 * chain (document capture-phase search handler → CM completion keymap).
 *
 * The document-capture handleSearchKeydown must YIELD Escape while a completion
 * is active; taking it (closeSearch) would keep CM's completion keymap from
 * running closeCompletion, so the [[ / : dropdown would never dismiss.
 *
 * The single assertion (popup closes) proves the yield: if the handler had
 * stopPropagation'd Escape in the capture phase, the event would never reach
 * CM's keymap and the popup would stay open
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { defaultKeymap } from '@codemirror/commands';
import {
  autocompletion,
  startCompletion,
  completionStatus,
  acceptCompletion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { handleSearchKeydown, type SearchKeyContext } from '$lib/gui/tools/editor/codemirror/cm-search-panel';

let view: EditorView;
let removeHandler: () => void;

/** a trivial always-on source so a popup actually opens in jsdom */
function alwaysSource(ctx: CompletionContext): CompletionResult | null {
  const word = ctx.matchBefore(/\w*/);
  if (!word) return null;
  return { from: word.from, options: [{ label: 'based-on' }, { label: 'based-off' }] };
}

function mountEditor(): void {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  view = new EditorView({
    parent,
    state: EditorState.create({
      doc: 'ba',
      selection: { anchor: 2 },
      extensions: [
        autocompletion({ override: [alwaysSource], defaultKeymap: true, activateOnTyping: true }),
        // mirrors CodeMirrorEditor.svelte:280 (Tab accepts completion, then defaults)
        keymap.of([{ key: 'Tab', run: acceptCompletion }, ...defaultKeymap]),
      ],
    }),
  });
  view.focus();

  // the REAL app handler at document capture phase, wired exactly as in
  // CodeMirrorEditor.svelte (isCompletionActive backed by completionStatus).
  const ctx: SearchKeyContext = {
    getView: () => view,
    getContainer: () => view.dom,
    isRecording: () => false,
    matchesEvent: (e: KeyboardEvent, combo: string): boolean => combo === 'Escape' && e.key === 'Escape',
    getKey: (id: string): string => (id === 'editor.closeSearch' ? 'Escape' : `__${id}__`),
    formatCombo: (k: string): string => k,
    isCompletionActive: () => completionStatus(view.state) !== null,
  };
  const onKeydown = (e: KeyboardEvent): void => handleSearchKeydown(e, ctx);
  document.addEventListener('keydown', onKeydown, true);
  removeHandler = () => document.removeEventListener('keydown', onKeydown, true);
}

function pressEscape(): void {
  view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
}

describe('Escape closes an open completion popup (end-to-end)', () => {

  beforeEach(() => mountEditor());
  afterEach(() => {
    removeHandler?.();
    view?.destroy();
    document.body.innerHTML = '';
  });

  it('opens a completion, then Escape closes it (search handler yields)', async () => {
    startCompletion(view);
    // let the (sync) source resolve into an active completion
    await new Promise(r => setTimeout(r, 80));
    expect(completionStatus(view.state)).not.toBeNull(); // popup is open

    pressEscape();
    await new Promise(r => setTimeout(r, 10));

    expect(completionStatus(view.state)).toBeNull();      // popup closed → Escape reached CM
  });

});
