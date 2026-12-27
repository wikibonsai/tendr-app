import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import AncestorBar from '$lib/gui/tools/editor/bars/AncestorBar.svelte';

/** jsdom lacks ResizeObserver; the bar observes its own box for the width clamp */
class StubResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', StubResizeObserver);
});

// AncestorBar renders the breadcrumb trail (ancestors → current title) with a
// width-driven middle clamp. The clamp itself is measurement-driven (untestable
// in jsdom — no layout) and its logic is covered by clamp.spec's clampToWidth;
// here we lock the measurement-INDEPENDENT behavior: with expanded=true the trail
// always shows every node (no `…`), and the tokens navigate/hover.

let comp: ReturnType<typeof mount> | null = null;
let target: HTMLDivElement | null = null;

interface RenderOpts {
  ancestors: string[];
  current: string;
  expanded?: boolean;
  zombieOf?: (n: string) => boolean;
  styleOf?: (n: string) => string;
  labelOf?: (n: string) => string;
  onnavigate?: (f: string) => void;
  onhover?: (d: unknown) => void;
}

function render(opts: RenderOpts): HTMLElement {
  target = document.createElement('div');
  document.body.appendChild(target);
  comp = mount(AncestorBar, {
    target,
    props: {
      zombieOf: () => false,
      styleOf: () => '',
      onnavigate: () => {},
      onhover: () => {},
      ...opts,
    },
  });
  flushSync();
  return target.querySelector('.editor-ancestor-bar') as HTMLElement;
}

/** only the VISIBLE bar's tokens (the hidden measurer is scoped separately) */
function visibleLabels(bar: HTMLElement): string[] {
  const crumbs = bar.querySelector('.breadcrumbs:not(.breadcrumbs-measure)') as HTMLElement;
  return Array.from(crumbs.querySelectorAll('.bar-link')).map((el) => el.textContent ?? '');
}

afterEach(() => {
  if (comp) { unmount(comp); comp = null; }
  if (target) { target.remove(); target = null; }
});

describe('AncestorBar', () => {

  it('renders every ancestor + the current title when expanded (no ellipsis)', () => {
    const bar = render({ ancestors: ['root', 'mid', 'parent'], current: 'leaf', expanded: true });
    expect(visibleLabels(bar)).toEqual(['root', 'mid', 'parent']);
    expect(bar.querySelector('.breadcrumb-current')?.textContent).toBe('leaf');
    expect(bar.querySelector('.breadcrumbs:not(.breadcrumbs-measure) .bar-toggle')).toBeNull();
  });

  it('navigates (same-tab) with the ancestor filename on click', () => {
    const nav: string[] = [];
    const bar = render({ ancestors: ['root', 'parent'], current: 'leaf', expanded: true, onnavigate: (f) => nav.push(f) });
    const first = bar.querySelector('.breadcrumbs:not(.breadcrumbs-measure) .bar-link') as HTMLElement;
    first.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(nav).toEqual(['root']);
  });

  it('forwards hover detail for the hovered ancestor', () => {
    const seen: unknown[] = [];
    const bar = render({ ancestors: ['root', 'parent'], current: 'leaf', expanded: true, onhover: (d) => seen.push(d) });
    const links = bar.querySelectorAll('.breadcrumbs:not(.breadcrumbs-measure) .bar-link');
    (links[1] as HTMLElement).dispatchEvent(new MouseEvent('mouseenter', { clientX: 3, clientY: 4 }));
    expect(seen).toEqual([{ filename: 'parent', x: 3, y: 4 }]);
  });

  it('labels crumbs via labelOf (e.g. titles) while hover/nav still use the filename', () => {
    const nav: string[] = []; const seen: unknown[] = [];
    const titles: Record<string, string> = { root: 'Root Note', parent: 'Parent Note' };
    const bar = render({ ancestors: ['root', 'parent'], current: 'leaf', expanded: true,
      labelOf: (n) => titles[n] ?? n, onnavigate: (f) => nav.push(f), onhover: (d) => seen.push(d) });
    expect(visibleLabels(bar)).toEqual(['Root Note', 'Parent Note']);
    const links = bar.querySelectorAll('.breadcrumbs:not(.breadcrumbs-measure) .bar-link');
    (links[0] as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    (links[1] as HTMLElement).dispatchEvent(new MouseEvent('mouseenter', { clientX: 3, clientY: 4 }));
    expect(nav).toEqual(['root']);
    expect(seen).toEqual([{ filename: 'parent', x: 3, y: 4 }]);
  });

  it('greys ancestors the zombieOf predicate flags', () => {
    const bar = render({ ancestors: ['here', 'gone'], current: 'leaf', expanded: true, zombieOf: (n) => n === 'gone' });
    const links = Array.from(bar.querySelectorAll('.breadcrumbs:not(.breadcrumbs-measure) .bar-link'));
    expect((links[0] as HTMLElement).classList.contains('zombie')).toBe(false);
    expect((links[1] as HTMLElement).classList.contains('zombie')).toBe(true);
  });

});
