import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import BarLink from '$lib/gui/tools/editor/bars/BarLink.svelte';
import type { BarLinkHover, BarLinkProps } from '$lib/gui/tools/editor/bars/BarLink.svelte';

// BarLink is the shared node-link token for the editor's ancestor + children
// bars: a label that navigates on click, previews on hover, and greys when its
// target is a zombie (creatable/missing). Click behavior differs per bar, so the
// activation is a caller-supplied handler; everything else is shared here.

let comp: ReturnType<typeof mount> | null = null;
let target: HTMLDivElement | null = null;

function render(props: BarLinkProps): HTMLElement {
  target = document.createElement('div');
  document.body.appendChild(target);
  comp = mount(BarLink, { target, props });
  flushSync();
  return target.querySelector('.bar-link') as HTMLElement;
}

afterEach(() => {
  if (comp) { unmount(comp); comp = null; }
  if (target) { target.remove(); target = null; }
});

describe('BarLink', () => {

  const noop = (): void => {};

  it('renders the label text', () => {
    const el = render({ label: 'the-art-of-reading', onactivate: noop, onhover: noop });
    expect(el.textContent).toBe('the-art-of-reading');
  });

  it('calls onactivate with the click event', () => {
    const clicks: MouseEvent[] = [];
    const el = render({ label: 'alpha', onactivate: (e: MouseEvent) => clicks.push(e), onhover: noop });
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clicks.length).toBe(1);
    expect(clicks[0].type).toBe('click');
  });

  it('emits the hover detail (filename + coords) on enter, and null on leave', () => {
    const seen: (BarLinkHover | null)[] = [];
    const el = render({ label: 'beta', onactivate: noop, onhover: (d: BarLinkHover | null) => seen.push(d) });
    el.dispatchEvent(new MouseEvent('mouseenter', { clientX: 12, clientY: 34 }));
    el.dispatchEvent(new MouseEvent('mouseleave'));
    expect(seen).toEqual([{ filename: 'beta', x: 12, y: 34 }, null]);
  });

  it('shows the label but hovers the distinct filename (title label → real file)', () => {
    const seen: (BarLinkHover | null)[] = [];
    const el = render({ label: 'The Art of Reading', filename: 'the-art-of-reading',
      onactivate: noop, onhover: (d: BarLinkHover | null) => seen.push(d) });
    expect(el.textContent).toBe('The Art of Reading');
    el.dispatchEvent(new MouseEvent('mouseenter', { clientX: 1, clientY: 2 }));
    expect(seen[0]).toEqual({ filename: 'the-art-of-reading', x: 1, y: 2 });
  });

  it('applies the zombie class only when zombie is true', () => {
    const el = render({ label: 'gone', zombie: true, onactivate: noop, onhover: noop });
    expect(el.classList.contains('zombie')).toBe(true);
  });

  it('omits the zombie class by default', () => {
    const el = render({ label: 'here', onactivate: noop, onhover: noop });
    expect(el.classList.contains('zombie')).toBe(false);
  });

  it('applies the passed doctype style string', () => {
    const el = render({ label: 'typed', style: 'color: rgb(1, 2, 3);', onactivate: noop, onhover: noop });
    expect(el.getAttribute('style')).toContain('color: rgb(1, 2, 3)');
  });

});
