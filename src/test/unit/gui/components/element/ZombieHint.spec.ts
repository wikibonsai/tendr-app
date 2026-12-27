import { describe, it, expect, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import ZombieHint from '$lib/gui/components/element/ZombieHint.svelte';

/**
 * the "click to create" pill shown when hovering a zombie/missing wikilink. Pins:
 * conditional render on `visible`, the filename display, click passthrough, and the
 * cursor-relative positioning (prefer right of the cursor; flip left on horizontal
 * overflow; clamp vertically into the viewport)
 */

/** mirror the component's layout constants (see ZombieHint.svelte) */
const W = 240, H = 30, GAP = 6;

function mountHint(
  props: {
    visible?: boolean; x?: number; y?: number; filename?: string; onclick?: (e: MouseEvent) => void;
  },
): { hint: HTMLElement | null; destroy: () => void } {
  const target = document.createElement('div');
  document.body.appendChild(target);
  const instance = mount(ZombieHint, { target, props });
  flushSync();
  const hint = target.querySelector('.zombie-hint') as HTMLElement | null;
  return { hint, destroy: () => { unmount(instance); target.remove(); } };
}

describe('ZombieHint', () => {

  it('renders nothing when not visible', () => {
    const h = mountHint({ visible: false });
    expect(h.hint).toBeNull();
    h.destroy();
  });

  it('renders the filename as a button when visible', () => {
    const h = mountHint({ visible: true, filename: 'zombie-note' });
    expect(h.hint).not.toBeNull();
    expect(h.hint!.getAttribute('role')).toBe('button');
    expect(h.hint!.querySelector('.zh-name')?.textContent).toBe('zombie-note');
    h.destroy();
  });

  it('passes clicks through to onclick', () => {
    const onclick = vi.fn();
    const h = mountHint({ visible: true, filename: 'x', onclick });
    h.hint!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onclick).toHaveBeenCalledOnce();
    h.destroy();
  });

  it('sits to the RIGHT of the cursor when it fits', () => {
    const x = 10, y = 300;
    const h = mountHint({ visible: true, x, y, filename: 'x' });
    expect(h.hint!.style.left).toBe(`${x + GAP}px`);
    h.destroy();
  });

  it('FLIPS to the left of the cursor when it would overflow the right edge', () => {
    const x = window.innerWidth - 20;   // near the right edge → won't fit on the right
    const h = mountHint({ visible: true, x, y: 300, filename: 'x' });
    expect(h.hint!.style.left).toBe(`${Math.max(4, x - W - GAP)}px`);
    h.destroy();
  });

  it('clamps vertically into the viewport (centered on the cursor)', () => {
    const y = 300;
    const h = mountHint({ visible: true, x: 10, y, filename: 'x' });
    const expectedTop = Math.max(4, Math.min(y - H / 2, window.innerHeight - H - 4));
    expect(h.hint!.style.top).toBe(`${expectedTop}px`);
    h.destroy();
  });

});
