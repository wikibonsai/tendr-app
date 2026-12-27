/**
 * files dropped on the editor. The editor opens only vault files, so a drop that carries files
 * leaves the note as it is and says where files go: the file tree copies them into the vault.
 * A text drag, inside the editor or from another app, carries no files and drops as text
 */
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

/** refuse a file drop before CodeMirror's own drop reads the files as text into the note */
export function refuseFileDrops(notify: (title: string, detail: string) => void): Extension {
  return EditorView.domEventHandlers({
    drop(event: DragEvent): boolean {
      // a drag from Finder or the desktop carries files; a text drag does not
      if (!(event.dataTransfer?.types.includes('Files') ?? false)) return false;
      event.preventDefault();
      notify('Files can\'t be dropped on the editor yet', 'Drop them on the file tree to copy them into the vault.');
      return true;
    },
  });
}
