/**
 * tests for WikiLink's hover wiring: the host view (a pane, or zen) supplies the view
 * id, so the hover service can apply that view's per-view toggle. No view declares
 * its own id. Tags has no hover toggle, so its links stay ungated
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { get, writable } from 'svelte/store';
import { CTX } from '$lib/gui/context';
import { createHoverService, type HoverCaudex, type HoverService } from '$lib/gui/interact/hover';
import type { Tool } from '$lib/gui/tools/tool-contract';
import WikiLinkHarness from './fixtures/WikiLinkHarness.svelte';
import { VIEW_TOOLS } from '../../tools/fixtures/view-tools';

const caudex: HoverCaudex = {
  describeRef: (f: string) => ({
    name: f, state: 'live' as const, type: undefined, uri: `uri:${f}`, title: null, creatable: false,
  }),
  fileContents: (): Record<string, string> => ({ 'uri:note': '# Note' }),
};

interface Mounted {
  link: HTMLElement;
  destroy: () => void;
}

function mountLink(opts: { viewType: string | null; hover: Partial<HoverService>; inHoverPreview?: boolean }): Mounted {
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const instance = mount(WikiLinkHarness, {
    target,
    props: { viewType: opts.viewType, filename: 'note', inHoverPreview: opts.inHoverPreview ?? false },
    context: new Map<string, unknown>([
      [CTX.HOVER, opts.hover],
      [CTX.NAVIGATE, { openByFilename: vi.fn() }],
    ]),
  });
  flushSync();
  const link: HTMLElement = target.querySelector('.smart-link') as HTMLElement;
  return { link, destroy: () => { unmount(instance); target.remove(); } };
}

function enter(link: HTMLElement): void {
  link.dispatchEvent(new MouseEvent('mouseenter', { clientX: 10, clientY: 20 }));
}

describe('WikiLink — hover view id comes from the host view', () => {

  it('a link in a ContextFore view shows with the ContextFore view id', () => {
    const show = vi.fn();
    const m = mountLink({ viewType: 'ContextFore', hover: { show, hide: vi.fn() } });
    enter(m.link);
    expect(show).toHaveBeenCalledWith('note', 10, 20, 'ContextFore');
    m.destroy();
  });

  it('outside a host view the link shows with no view id', () => {
    const show = vi.fn();
    const m = mountLink({ viewType: null, hover: { show, hide: vi.fn() } });
    enter(m.link);
    expect(show).toHaveBeenCalledWith('note', 10, 20, undefined);
    m.destroy();
  });

  it('inside a hover preview the link never drives the hover service', () => {
    const show = vi.fn();
    const m = mountLink({ viewType: 'ContextFore', hover: { show, hide: vi.fn() }, inHoverPreview: true });
    enter(m.link);
    expect(show).not.toHaveBeenCalled();
    m.destroy();
  });

});

describe('WikiLink — per-view gates through the real hover service', () => {

  // every per-view toggle OFF; the global master stays on
  const ALL_VIEWS_OFF: Settings = {
    views: { hover: Object.fromEntries(VIEW_TOOLS.filter(t => t.hover).map(t => [t.id, false])) },
  } as unknown as Settings;

  // the hover service reads those settings and looks views up in the fixture registry
  function allViewsOff(): HoverService {
    return createHoverService({
      caudex,
      settings: writable(ALL_VIEWS_OFF),
      tool: (id: string): Tool | undefined => VIEW_TOOLS.find((t: Tool): boolean => t.id === id),
    });
  }

  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('a ContextFore link is gated by the ContextFore toggle', () => {
    const hover: HoverService = allViewsOff();
    const m = mountLink({ viewType: 'ContextFore', hover });
    enter(m.link);
    vi.advanceTimersByTime(400);
    expect(get(hover).visible).toBe(false);
    m.destroy();
  });

  it('a Tags link stays ungated: Tags has no hover toggle', () => {
    const hover: HoverService = allViewsOff();
    const m = mountLink({ viewType: 'Tags', hover });
    enter(m.link);
    vi.advanceTimersByTime(400);
    expect(get(hover)).toMatchObject({ visible: true, filename: 'note' });
    m.destroy();
  });

});
