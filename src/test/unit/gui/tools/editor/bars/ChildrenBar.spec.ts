import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import ChildrenBar from '$lib/gui/tools/editor/bars/ChildrenBar.svelte';

// ChildrenBar renders the knowtree children as a wrapping row of tokens with a
// ROW-based clamp (clampRows, tested separately). Row measurement needs layout
// (absent in jsdom → everything on one row, nothing hidden), so here we lock the
// measurement-INDEPENDENT behavior: all children render as tokens joined by `•`,
// and each token activates (modifier-aware) / hovers / greys.

class StubResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', StubResizeObserver);
});

let comp: ReturnType<typeof mount> | null = null;
let target: HTMLDivElement | null = null;

interface RenderOpts {
  children: string[];
  expanded?: boolean;
  zombieOf?: (n: string) => boolean;
  styleOf?: (n: string) => string;
  labelOf?: (n: string) => string;
  onactivate?: (e: MouseEvent, f: string) => void;
  onhover?: (d: unknown) => void;
}

function render(opts: RenderOpts): HTMLElement {
  target = document.createElement('div');
  document.body.appendChild(target);
  comp = mount(ChildrenBar, {
    target,
    props: {
      zombieOf: () => false,
      styleOf: () => '',
      onactivate: () => {},
      onhover: () => {},
      ...opts,
    },
  });
  flushSync();
  return target.querySelector('.editor-children-bar') as HTMLElement;
}

const labels = (bar: HTMLElement): string[] =>
  Array.from(bar.querySelectorAll('.bar-link')).map((el) => el.textContent ?? '');

afterEach(() => {
  if (comp) { unmount(comp); comp = null; }
  if (target) { target.remove(); target = null; }
});

describe('ChildrenBar', () => {

  it('renders every child as a token, joined by bullet separators', () => {
    const bar = render({ children: ['one', 'two', 'three'] });
    expect(labels(bar)).toEqual(['one', 'two', 'three']);
    // n children → n-1 separators between them
    expect(bar.querySelectorAll('.child-sep').length).toBe(2);
  });

  it('activates modifier-aware: passes the click event AND the filename', () => {
    const calls: Array<[boolean, string]> = [];
    const bar = render({ children: ['a', 'b'], onactivate: (e, f) => calls.push([e.metaKey, f]) });
    const links = bar.querySelectorAll('.bar-link');
    (links[1] as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
    expect(calls).toEqual([[true, 'b']]);
  });

  it('forwards hover detail for the hovered child', () => {
    const seen: unknown[] = [];
    const bar = render({ children: ['a', 'b'], onhover: (d) => seen.push(d) });
    (bar.querySelectorAll('.bar-link')[0] as HTMLElement)
      .dispatchEvent(new MouseEvent('mouseenter', { clientX: 9, clientY: 8 }));
    expect(seen).toEqual([{ filename: 'a', x: 9, y: 8 }]);
  });

  it('labels children via labelOf (e.g. titles) while activate/hover use the filename', () => {
    const calls: Array<[boolean, string]> = []; const seen: unknown[] = [];
    const titles: Record<string, string> = { a: 'Alpha', b: 'Beta' };
    const bar = render({ children: ['a', 'b'], labelOf: (n) => titles[n] ?? n,
      onactivate: (e, f) => calls.push([e.metaKey, f]), onhover: (d) => seen.push(d) });
    expect(labels(bar)).toEqual(['Alpha', 'Beta']);
    const links = bar.querySelectorAll('.bar-link');
    (links[1] as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
    (links[0] as HTMLElement).dispatchEvent(new MouseEvent('mouseenter', { clientX: 9, clientY: 8 }));
    expect(calls).toEqual([[true, 'b']]);
    expect(seen).toEqual([{ filename: 'a', x: 9, y: 8 }]);
  });

  it('greys children the zombieOf predicate flags', () => {
    const bar = render({ children: ['live', 'dead'], zombieOf: (n) => n === 'dead' });
    const links = Array.from(bar.querySelectorAll('.bar-link'));
    expect((links[0] as HTMLElement).classList.contains('zombie')).toBe(false);
    expect((links[1] as HTMLElement).classList.contains('zombie')).toBe(true);
  });

});
