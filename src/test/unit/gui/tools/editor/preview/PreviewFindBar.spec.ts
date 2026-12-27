/**
 * `PreviewFindBar`: typing searches the preview, Enter / Shift+Enter step through
 * matches, a DOM change underneath re-runs the search, and the matches paint through
 * the CSS Custom Highlight API (stubbed here: jsdom has none)
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

const logMock = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock('$lib/system/logger', () => ({ log: { scope: () => logMock } }));

import PreviewFindBar from '$lib/gui/tools/editor/preview/PreviewFindBar.svelte';

class FakeHighlight {
  ranges: Range[];
  constructor(...ranges: Range[]) {
    this.ranges = ranges;
  }
}

interface Mounted {
  root: HTMLElement;
  input: HTMLInputElement;
  count: () => string;
  bar: { step: (dir: 1 | -1) => void; focus: () => void };
  onclose: ReturnType<typeof vi.fn>;
  destroy: () => void;
}

function mountBar(html: string): Mounted {
  const root: HTMLElement = document.createElement('div');
  root.innerHTML = html;
  root.scrollTo = vi.fn() as unknown as HTMLElement['scrollTo'];
  const target: HTMLElement = document.createElement('div');
  document.body.append(root, target);
  const onclose = vi.fn();
  const bar = mount(PreviewFindBar, { target, props: { root, nextLabel: '⌘G', prevLabel: '⇧⌘G', onclose } }) as unknown as Mounted['bar'];
  flushSync();
  const input: HTMLInputElement = target.querySelector('input') as HTMLInputElement;
  return {
    root,
    input,
    count: (): string => target.querySelector('.preview-find-count')?.textContent?.trim() ?? '',
    bar,
    onclose,
    destroy: (): void => { unmount(bar as unknown as Record<string, unknown>); root.remove(); target.remove(); },
  };
}

async function type(h: Mounted, query: string): Promise<void> {
  h.input.value = query;
  h.input.dispatchEvent(new Event('input', { bubbles: true }));
  await tick();
  await tick();
  flushSync();
}

function press(h: Mounted, shiftKey: boolean = false): void {
  h.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey, bubbles: true }));
  flushSync();
}

function painted(name: string): string[] {
  const hl: FakeHighlight | undefined = (CSS as unknown as { highlights: Map<string, FakeHighlight> }).highlights.get(name);
  return hl ? hl.ranges.map((r: Range): string => r.toString()) : [];
}

const HTML: string = '<p>a tree</p><p>another <em>tree</em></p>';

describe('PreviewFindBar', () => {

  beforeEach(() => {
    logMock.error.mockClear();
    vi.stubGlobal('CSS', { highlights: new Map<string, FakeHighlight>() });
    vi.stubGlobal('Highlight', FakeHighlight);
    Range.prototype.getBoundingClientRect = (): DOMRect => new DOMRect(0, 0, 0, 0);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('typing a query counts and paints every match, the first current', async () => {
    const h: Mounted = mountBar(HTML);
    await type(h, 'tree');
    expect(h.count()).toBe('1 of 2');
    expect(painted('preview-find')).toEqual(['tree', 'tree']);
    expect(painted('preview-find-current')).toEqual(['tree']);
    h.destroy();
  });

  it('Enter steps forward and wraps, Shift+Enter steps back', async () => {
    const h: Mounted = mountBar(HTML);
    await type(h, 'tree');
    press(h);
    expect(h.count()).toBe('2 of 2');
    press(h);
    expect(h.count()).toBe('1 of 2');
    press(h, true);
    expect(h.count()).toBe('2 of 2');
    h.destroy();
  });

  it('step (the Cmd+G route) moves the current match', async () => {
    const h: Mounted = mountBar(HTML);
    await type(h, 'tree');
    h.bar.step(1);
    flushSync();
    expect(h.count()).toBe('2 of 2');
    h.destroy();
  });

  it('EDGE: a DOM change under the preview re-runs the search', async () => {
    const h: Mounted = mountBar(HTML);
    await type(h, 'tree');
    h.root.insertAdjacentHTML('beforeend', '<p>a third tree</p>');
    await new Promise<void>((resolve: () => void): void => { requestAnimationFrame((): void => resolve()); });
    await new Promise<void>((resolve: () => void): void => { requestAnimationFrame((): void => resolve()); });
    flushSync();
    expect(h.count()).toBe('1 of 3');
    h.destroy();
  });

  it('the close button calls onclose; unmounting clears the paint', async () => {
    const h: Mounted = mountBar(HTML);
    await type(h, 'tree');
    (h.input.parentElement?.querySelector('.preview-find-close') as HTMLButtonElement).click();
    expect(h.onclose).toHaveBeenCalledOnce();
    h.destroy();
    expect(painted('preview-find')).toEqual([]);
  });

  it('FAILURE: no match reads "no results" and paints nothing', async () => {
    const h: Mounted = mountBar(HTML);
    await type(h, 'root');
    expect(h.count()).toBe('no results');
    expect(painted('preview-find')).toEqual([]);
    h.destroy();
  });

  it('FAILURE: without the Highlight API, the count still works and the loss logs once', async () => {
    vi.stubGlobal('CSS', {});
    const h: Mounted = mountBar(HTML);
    await type(h, 'tree');
    press(h);
    expect(h.count()).toBe('2 of 2');
    expect(logMock.error).toHaveBeenCalledOnce();
    expect(String(logMock.error.mock.calls[0][0])).toMatch(/Highlight API is unavailable/);
    h.destroy();
  });

});
