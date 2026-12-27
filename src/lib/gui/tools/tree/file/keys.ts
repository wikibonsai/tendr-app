/**
 * file Tree keyboard navigation logic.
 *
 * Pure functions that determine what action to take based on key input.
 * The component calls these and applies the returned action
 */

import { twine } from '@wikibonsai/synth-core';

import type { FileSystemNode } from './types';
import { getTreeActivateAction } from '../tree-keys';

export type HotkeyAction =
  | { type: 'moveFocus'; path: string; name: string; nodeType: 'file' | 'folder' }
  | { type: 'expand'; path: string }
  | { type: 'collapse'; path: string }
  | { type: 'open'; path: string; name: string; newTab?: boolean }
  | { type: 'toggleFolder'; path: string }
  | { type: 'rename' }
  | { type: 'cancelMove' }
  | null;

/** determine the keyboard action for a given key press */
export function getKeyAction(
  key: string,
  currentIndex: number,
  visibleNodes: FileSystemNode[],
  rootPath: string,
  shift: boolean = false,
): HotkeyAction {
  switch (key) {
    case 'ArrowDown': {
      if (currentIndex < visibleNodes.length - 1) {
        const next = visibleNodes[currentIndex + 1];
        return { type: 'moveFocus', path: next.path, name: next.name, nodeType: next.type };
      } else if (currentIndex === -1 && visibleNodes.length > 0) {
        const first = visibleNodes[0];
        return { type: 'moveFocus', path: first.path, name: first.name, nodeType: first.type };
      }
      return null;
    }
    case 'ArrowUp': {
      if (currentIndex > 0) {
        const prev = visibleNodes[currentIndex - 1];
        return { type: 'moveFocus', path: prev.path, name: prev.name, nodeType: prev.type };
      }
      return null;
    }
    case 'ArrowRight': {
      if (currentIndex !== -1) {
        const node = visibleNodes[currentIndex];
        if (node.type === 'folder') {
          return { type: 'expand', path: node.path };
        }
      }
      return null;
    }
    case 'ArrowLeft': {
      if (currentIndex !== -1) {
        const node = visibleNodes[currentIndex];
        if (node.type === 'folder') {
          // if expanded, collapse it
          return { type: 'collapse', path: node.path };
        }
        // if file or collapsed folder, move to parent
        const parentPath = twine.dirname(node.path);
        if (parentPath && parentPath !== rootPath) {
          const parentIdx = visibleNodes.findIndex(n => n.path === parentPath);
          if (parentIdx !== -1) {
            const parent = visibleNodes[parentIdx];
            return { type: 'moveFocus', path: parent.path, name: parent.name, nodeType: parent.type };
          }
        }
      }
      return null;
    }
    case 'Enter':
    case 'F2':
    case ' ': {
      // activation semantics are shared with the knowtree (see tree-keys.ts): Enter/F2
      // edit the name; Space opens (Shift+Space → new tab); a folder toggles on Space.
      // Here we just map the shared action onto the file tree's path-based HotkeyAction.
      if (currentIndex === -1) return null;
      const node = visibleNodes[currentIndex];
      const act = getTreeActivateAction(key, { shift, isContainer: node.type === 'folder' });
      if (!act) return null;
      if (act.type === 'rename') return { type: 'rename' };
      if (act.type === 'toggle') return { type: 'toggleFolder', path: node.path };
      return { type: 'open', path: node.path, name: node.name, newTab: act.newTab };
    }
    case 'Escape': {
      return { type: 'cancelMove' };
    }
    default:
      return null;
  }
}
