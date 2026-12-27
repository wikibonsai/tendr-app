/** what an activation key does to a tree row; null when the key activates nothing */
export type TreeActivateAction =
  | { type: 'rename' }
  | { type: 'open'; newTab: boolean }
  | { type: 'toggle' }
  | null;

/**
 * the tree ACTIVATION action for `key`, shared by the file tree and the knowtree.
 *
 * Navigation (arrows) differs per tree (path vs knowtree ancestry) and stays local to
 * each. Activation is the same everywhere, so it lives here:
 *   - Enter / F2 → rename (edit the name in place)
 *   - Space      → open the focused row, plain, or in a NEW tab with Shift — mirroring
 *                  the wikiref open convention (a modifier opens a second view). A
 *                  CONTAINER (a file-tree folder) toggles collapse instead of opening.
 *
 * The knowtree treats every node as openable (branches are index FILES, and collapse
 * is already on the arrow keys), so it passes isContainer=false
 */
export function getTreeActivateAction(
  key: string,
  opts: { shift: boolean; isContainer: boolean },
): TreeActivateAction {
  switch (key) {
    case 'Enter':
    case 'F2':
      return { type: 'rename' };
    case ' ':
      return opts.isContainer ? { type: 'toggle' } : { type: 'open', newTab: opts.shift };
    default:
      return null;
  }
}
