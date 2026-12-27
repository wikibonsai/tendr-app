/**
 * a file dropped on the editor leaves the note as it is and says where files go; a text drag
 * still drops as text. CodeMirror's own drop reads each dropped file as text and inserts it,
 * which pasted a dropped note's contents into the open one
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { EditorState } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { refuseFileDrops } from '$lib/gui/tools/editor/codemirror/cm-file-drop';

type Notify = (title: string, detail: string) => void;

const views: EditorView[] = [];

afterEach(() => {
  for (const view of views.splice(0)) {
    view.destroy();
    view.dom.remove();
  }
});

/** `after` handles the drop after refuseFileDrops, before CodeMirror's own drop */
function editor(doc: string, notify: Notify, after: Extension[] = []): EditorView {
  const parent: HTMLElement = document.createElement('div');
  document.body.appendChild(parent);
  const view: EditorView = new EditorView({ parent, state: EditorState.create({ doc, extensions: [refuseFileDrops(notify), ...after] }) });
  views.push(view);
  return view;
}

/** a drop on the editor whose drag carries `types`, with a dropped note when 'Files' is one */
function drop(view: EditorView, types: string[], text: string = ''): Event {
  const event: Event = new Event('drop', { bubbles: true, cancelable: true });
  const files: File[] = types.includes('Files') ? [new File(['# dropped\n'], 'dropped.md', { type: 'text/markdown' })] : [];
  Object.defineProperty(event, 'dataTransfer', { value: { types, files, getData: (): string => text } });
  view.contentDOM.dispatchEvent(event);
  return event;
}

/** let a FileReader the drop started finish */
async function settle(): Promise<void> {
  await new Promise<void>((resolve: () => void): void => { setTimeout(resolve, 20); });
}

describe('refuseFileDrops', () => {

  it('happy path: a file dropped on the editor leaves the note as it is', async () => {
    const view: EditorView = editor('open note\n', vi.fn<Notify>());
    drop(view, ['Files']);
    await settle();
    expect(view.state.doc.toString()).toBe('open note\n');
  });

  it('happy path: a file drop tells the user where files go', () => {
    const notify = vi.fn<Notify>();
    drop(editor('open note\n', notify), ['Files']);
    expect(notify.mock.calls).toEqual([["Files can't be dropped on the editor yet", 'Drop them on the file tree to copy them into the vault.']]);
  });

  it('happy path: a file drop keeps the webview from opening the file', () => {
    expect(drop(editor('open note\n', vi.fn<Notify>()), ['Files']).defaultPrevented).toBe(true);
  });

  it('edge case: a text drag says nothing and is left to the editor', () => {
    const notify = vi.fn<Notify>();
    const reached = vi.fn<() => boolean>((): boolean => true);
    drop(editor('open note\n', notify, [EditorView.domEventHandlers({ drop: reached })]), ['text/plain'], 'dragged');
    expect(notify).not.toHaveBeenCalled();
    expect(reached).toHaveBeenCalledOnce();
  });

});
