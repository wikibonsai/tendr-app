import { describe, it, expect } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import TreeGuides from '$lib/gui/tools/tree/TreeGuides.svelte';

/**
 * shared per-row guide-lines. Pins the count (= depth) and the horizontal geometry
 * (offset + step): both align to the caret glyph via the shared component — file tree
 * 29/16 (its caret sits one .label pad deeper), knowtree 25/14. Identical markup otherwise
 */

interface Mounted {
  guides: HTMLElement[];
  destroy: () => void;
}

function mountGuides(props: { depth: number; offset?: number; step?: number }): Mounted {
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const instance = mount(TreeGuides, { target, props });
  flushSync();
  const guides = Array.from(target.querySelectorAll('.tree-guide')) as HTMLElement[];
  return { guides, destroy: () => { unmount(instance); target.remove(); } };
}

describe('TreeGuides', () => {

  it('renders one guide per depth level', () => {
    const h = mountGuides({ depth: 3 });
    expect(h.guides).toHaveLength(3);
    h.destroy();
  });

  it('renders nothing at depth 0 (root-level rows have no ancestor lines)', () => {
    const h = mountGuides({ depth: 0 });
    expect(h.guides).toHaveLength(0);
    h.destroy();
  });

  it('positions file-tree geometry (offset 29, step 16)', () => {
    const h = mountGuides({ depth: 3, offset: 29, step: 16 });
    expect(h.guides.map(g => g.style.left)).toEqual(['29px', '45px', '61px']);
    h.destroy();
  });

  it('positions knowtree geometry (offset 25, step 14)', () => {
    const h = mountGuides({ depth: 3, offset: 25, step: 14 });
    expect(h.guides.map(g => g.style.left)).toEqual(['25px', '39px', '53px']);
    h.destroy();
  });

});
