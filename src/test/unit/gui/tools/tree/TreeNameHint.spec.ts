import { describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import TreeNameHint from '$lib/gui/tools/tree/TreeNameHint.svelte';

const RECT: DOMRect = { left: 40, bottom: 100, top: 80 } as DOMRect;

function show(rect: DOMRect | null): { hint: HTMLElement; destroy: () => void } {
  const target: HTMLElement = document.body.appendChild(document.createElement('div'));
  const instance: Record<string, unknown> = mount(TreeNameHint, { target, props: { text: 'taken', rect } });
  flushSync();
  return {
    hint: document.body.querySelector('[role="status"]') as HTMLElement,
    destroy: (): void => { void unmount(instance); target.remove(); },
  };
}

describe('TreeNameHint', () => {

  it('lives on document.body, under the rect', () => {
    const h = show(RECT);
    expect(h.hint.parentElement).toBe(document.body);
    expect(h.hint.style.left).toBe('40px');
    expect(h.hint.style.top).toBe('104px');
    h.destroy();
  });

  it('flips above a rect at the bottom of the window', () => {
    const h = show({ left: 40, bottom: window.innerHeight - 2, top: window.innerHeight - 22 } as DOMRect);
    expect(parseFloat(h.hint.style.top)).toBeLessThan(window.innerHeight - 22);
    h.destroy();
  });

  it('removes itself on destroy', () => {
    const h = show(RECT);
    h.destroy();
    expect(document.body.querySelector('[role="status"]')).toBeNull();
  });

  it('failure: with no rect it still shows, rather than vanish', () => {
    const h = show(null);
    expect(h.hint.textContent).toBe('taken');
    h.destroy();
  });

});
