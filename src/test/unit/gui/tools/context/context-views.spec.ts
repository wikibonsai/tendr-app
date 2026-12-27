import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { deserializeViewStates, serializeViewStates, onViewStatePersistRequest } from '$lib/gui/tools/tool-state';
import ContextHarness, {
  type ContextHarnessApi,
  type CaudexFixture,
  type MockNode,
} from './fixtures/ContextHarness.svelte';

// fixture data

/**
 * active note = "alpha"; two forerefs (beta, gamma as links) + two attrs; two
 * backrefs (delta, epsilon) + a back attr; plus phase-view sets
 */
function node(id: string, filename: string, links: MockNode['links'] = [], embeds: MockNode['embeds'] = []): MockNode {
  return { id, data: { filename }, links, embeds, state: (): string => 'active' };
}

function makeFixture(): CaudexFixture {
  const alpha: MockNode = node('id-alpha', 'alpha', [
    { id: 'id-beta', type: undefined, position: 0 },
    { id: 'id-gamma', type: undefined, position: 10 },
  ]);
  const beta: MockNode = node('id-beta', 'beta');
  const gamma: MockNode = node('id-gamma', 'gamma');
  // back sources reference alpha via their own .links (backRefRows reads source .links)
  const delta: MockNode = node('id-delta', 'delta', [{ id: 'id-alpha', position: 5 }]);
  const epsilon: MockNode = node('id-epsilon', 'epsilon', [{ id: 'id-alpha', position: 7 }]);
  return {
    nodes: {
      alpha, beta, gamma, delta, epsilon,
    },
    // fore attrs: one type "author" with two values (render as non-virtualized
    // .attr-children — observable in jsdom, unlike the VirtualList link rows)
    foreattrs: { author: ['beta', 'gamma'] },
    // back attrs: one type "cites" with two values (delta, epsilon) — likewise
    // non-virtualized, so both rows + their collapse are observable in jsdom.
    backattrs: { cites: ['delta', 'epsilon'] },
    // link occurrences render through VirtualList; jsdom (no layout) windows them
    // to just the first row, so ref rows are NOT asserted through the DOM — the
    // characterization exercises the observable ATTR rows instead.
    backlinks: [],
    backembeds: [],
    spurs: ['spur-one', 'spur-two'],
    orphans: ['orphan-one'],
    isolates: ['isolate-one', 'isolate-two'],
    zombies: ['zombie-one'],
  };
}

/**
 * a valid active note ("alpha") with NO refs, attrs, or phase members —
 * for empty / placeholder-state coverage
 */
function makeEmptyFixture(): CaudexFixture {
  return {
    nodes: { alpha: node('id-alpha', 'alpha') },
    foreattrs: {},
    backattrs: {},
    backlinks: [],
    backembeds: [],
    spurs: [],
    orphans: [],
    isolates: [],
    zombies: [],
  };
}

// mount helpers

/**
 * deferredFocusItemId (read by ContextRefs for activeFilename) lags focusItemId by
 * one idle tick — setTimeout(0) in jsdom. Fake timers let us flush it deterministically
 */
interface Mounted {
  api: ContextHarnessApi;
  destroy: () => void;
}

function mountRefs(
  activeItemId: string,
  lens: 'fore' | 'back',
  fixture: CaudexFixture,
  activeFileId: string = 'id-alpha',
): Mounted {
  return mountHarness({ which: 'refs', activeItemId, activeFileId, lens, fixture });
}
function mountPhase(activeItemId: string, fixture: CaudexFixture): Mounted {
  return mountHarness({ which: 'phase', activeItemId, activeFileId: 'id-alpha', lens: 'back', fixture });
}

function mountHarness(
  props: {
    which: 'refs' | 'phase';
    activeItemId: string;
    activeFileId: string;
    lens: 'fore' | 'back';
    fixture: CaudexFixture;
  },
): Mounted {
  let api: ContextHarnessApi | undefined;
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const instance: Record<string, unknown> = mount(ContextHarness, {
    target,
    props: { ...props, onapi: (a: ContextHarnessApi): void => { api = a; } },
  });
  flushSync();
  // resolve the deferred focus store (setTimeout(0)) so activeFilename fills in
  vi.runAllTimers();
  flushSync();
  return {
    api: api!,
    destroy: (): void => { unmount(instance); target.remove(); },
  };
}

/** section-header title text (ContextPane renders .pane-title, uppercased via CSS) */
function paneTitles(root: HTMLElement): string[] {
  return Array.from(root.querySelectorAll('.pane-title')).map((el: Element): string => el.textContent ?? '');
}
function paneHeaders(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll('.pane-header')) as HTMLElement[];
}
function itemNames(root: HTMLElement): string[] {
  return Array.from(root.querySelectorAll('.item-name')).map((el: Element): string => (el.textContent ?? '').trim());
}
function setFilter(root: HTMLElement, text: string): void {
  const input = root.querySelector('input[type="text"]') as HTMLInputElement | null;
  if (!input) throw new Error('filter input not found');
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}
/** trimmed text of every element matching `sel` (placeholders, "none" sub-empties, …) */
function textsFor(root: HTMLElement, sel: string): string[] {
  return Array.from(root.querySelectorAll(sel)).map((el: Element): string => (el.textContent ?? '').trim());
}
/** the numeric count badges present (a section with 0 items renders NO .pane-count) */
function paneCounts(root: HTMLElement): number[] {
  return Array.from(root.querySelectorAll('.pane-count')).map((el: Element): number => Number(el.textContent));
}
function kindDividerTitles(root: HTMLElement): (string | null)[] {
  return Array.from(root.querySelectorAll('.kind-divider')).map((el: Element): string | null => el.getAttribute('title'));
}
function attrKeyHeader(root: HTMLElement, type: string): HTMLElement | undefined {
  return Array.from(root.querySelectorAll('.attr-key-header')).find(
    (el: Element): boolean => (el.textContent ?? '').includes(type),
  ) as HTMLElement | undefined;
}
function kindDivider(root: HTMLElement, title: string): HTMLElement | undefined {
  return Array.from(root.querySelectorAll('.kind-divider')).find(
    (el: Element): boolean => el.getAttribute('title') === title,
  ) as HTMLElement | undefined;
}

/** jsdom lacks ResizeObserver; Svelte's `bind:clientWidth` (ClearableInput) needs it */
class StubResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', StubResizeObserver);
  deserializeViewStates({});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  onViewStatePersistRequest(null);
});

describe('ContextRefs — fore lens', () => {

  it('renders the fore section set (Linked Mentions + Unlinked Mentions), NOT the back-only set', () => {
    const h = mountRefs('file-fore', 'fore', makeFixture());
    const titles = paneTitles(h.api.root);
    // fore lens panes = forerefs + unlinked-fore → both titled per getPaneProps
    expect(titles).toContain('Linked Mentions');
    expect(titles).toContain('Unlinked Mentions');
    // fore renders exactly two panes (forerefs, unlinked-fore)
    expect(titles.length).toBe(2);
    h.destroy();
  });

  it('the fore Linked Mentions section shows the fore refs (beta, gamma) as rows', () => {
    const h = mountRefs('file-fore', 'fore', makeFixture());
    const names = itemNames(h.api.root);
    expect(names).toContain('beta');
    expect(names).toContain('gamma');
    h.destroy();
  });

  it('the fore Linked Mentions count badge is nonzero (attrs + links counted)', () => {
    const h = mountRefs('file-fore', 'fore', makeFixture());
    const counts = Array.from(h.api.root.querySelectorAll('.pane-count'))
                        .map((el: Element): number => Number(el.textContent));
    expect(counts.some((c: number): boolean => c > 0)).toBe(true);
    h.destroy();
  });

});

describe('ContextRefs — back lens', () => {

  it('renders the back section set (Linked Mentions + Unlinked Mentions), differing from fore only in which refs fill them', () => {
    const h = mountRefs('file-back', 'back', makeFixture());
    const titles = paneTitles(h.api.root);
    expect(titles).toContain('Linked Mentions');
    expect(titles).toContain('Unlinked Mentions');   // = the back-side unlinked pane
    expect(titles.length).toBe(2);
    h.destroy();
  });

  it('the back Linked Mentions section shows the back refs (delta, epsilon) as rows', () => {
    // delta/epsilon are back ATTRS ("cites") — rendered as non-virtualized
    // .attr-children (VirtualList link rows aren't observable in jsdom; see fixture)
    const h = mountRefs('file-back', 'back', makeFixture());
    const names = itemNames(h.api.root);
    expect(names).toContain('delta');
    expect(names).toContain('epsilon');
    h.destroy();
  });

  it('lens changes WHICH refs render: fore shows beta/gamma, back shows delta/epsilon', () => {
    const hf = mountRefs('file-fore', 'fore', makeFixture());
    const foreNames = itemNames(hf.api.root);
    hf.destroy();
    const hb = mountRefs('file-back', 'back', makeFixture());
    const backNames = itemNames(hb.api.root);
    hb.destroy();
    expect(foreNames).toContain('beta');
    expect(foreNames).not.toContain('delta');
    expect(backNames).toContain('delta');
    expect(backNames).not.toContain('beta');
  });

});

describe('ContextRefs — toolbar', () => {

  it('renders a filter input + expand-all/collapse-all buttons', () => {
    const h = mountRefs('file-back', 'back', makeFixture());
    const input = h.api.root.querySelector('.context-toolbar input[type="text"]');
    const bulk = h.api.root.querySelectorAll('.context-toolbar .bulk-toggle');
    expect(input).not.toBeNull();
    expect(bulk.length).toBe(2);
    h.destroy();
  });

});

describe('ContextRefs — filter', () => {

  it('typing in the filter narrows the visible rows', () => {
    const h = mountRefs('file-back', 'back', makeFixture());
    expect(itemNames(h.api.root)).toEqual(expect.arrayContaining(['delta', 'epsilon']));
    setFilter(h.api.root, 'delta');
    const names = itemNames(h.api.root);
    expect(names).toContain('delta');
    expect(names).not.toContain('epsilon');
    h.destroy();
  });

  it('a filter matching nothing empties the rows', () => {
    const h = mountRefs('file-back', 'back', makeFixture());
    setFilter(h.api.root, 'zzzz-no-match');
    expect(itemNames(h.api.root).length).toBe(0);
    h.destroy();
  });

  it('a filter matching nothing KEEPS the mention headers + ::/[[]]/! subheaders (shown empty)', () => {
    // the section headers + kind dividers are stable landmarks: a filter that
    // matches nothing must leave them in place (rendered empty / "none"), never
    // collapse the panes away.
    const h = mountRefs('file-back', 'back', makeFixture());
    setFilter(h.api.root, 'zzzz-no-match');
    // both back-lens mention panes stay
    const titles = paneTitles(h.api.root);
    expect(titles).toContain('Linked Mentions');
    expect(titles).toContain('Unlinked Mentions');
    expect(titles.length).toBe(2);
    // the ::/[[]]/! kind subheaders stay (in the Linked Mentions pane)
    const dividers = Array.from(h.api.root.querySelectorAll('.kind-divider'))
                          .map((el: Element): string => el.getAttribute('title') ?? '');
    expect(dividers).toEqual(expect.arrayContaining(['attrs', 'links', 'embeds']));
    // rows themselves are empty
    expect(itemNames(h.api.root).length).toBe(0);
    h.destroy();
  });

});

describe('ContextRefs — collapse (kind divider) + bulk', () => {

  it('collapsing the attrs kind divider hides that kind\'s rows', () => {
    const h = mountRefs('back-collapse', 'back', makeFixture());
    // the attrs kind-divider (title="attrs") is clickable; collapsing hides the
    // whole attr section (its attr-key groups + children, incl. delta/epsilon)
    const attrsDivider = Array.from(h.api.root.querySelectorAll('.kind-divider'))
      .find((el: Element): boolean => el.getAttribute('title') === 'attrs') as HTMLElement | undefined;
    expect(attrsDivider).toBeDefined();
    expect(itemNames(h.api.root)).toContain('delta');
    attrsDivider!.click();
    flushSync();
    expect(itemNames(h.api.root)).not.toContain('delta');
    expect(itemNames(h.api.root)).not.toContain('epsilon');
    h.destroy();
  });

  it('collapse-all then expand-all round-trips the attr-key groups', () => {
    const h = mountRefs('back-bulk', 'back', makeFixture());
    // attr-key header for the back "cites" type is present + open (chevron open)
    const attrHeader = (): HTMLElement | undefined =>
      Array.from(h.api.root.querySelectorAll('.attr-key-header')).find(
        (el: Element): boolean => (el.textContent ?? '').includes('cites'),
      ) as HTMLElement | undefined;
    expect(attrHeader()).toBeDefined();
    // select the bulk toggles by title (order-independent — collapse/expand may sit either side)
    const bulk = Array.from(h.api.root.querySelectorAll('.context-toolbar .bulk-toggle')) as HTMLElement[];
    const collapseBtn = bulk.find((b: HTMLElement): boolean => b.title.startsWith('Collapse'))!;
    const expandBtn = bulk.find((b: HTMLElement): boolean => b.title.startsWith('Expand'))!;
    // collapse-all
    collapseBtn.click();
    flushSync();
    // the attr-children (delta under "cites") collapse away
    expect(h.api.root.querySelector('.attr-children')).toBeNull();
    // expand-all reopens them
    expandBtn.click();
    flushSync();
    expect(h.api.root.querySelector('.attr-children')).not.toBeNull();
    h.destroy();
  });

});

describe('ContextRefs — persist round-trip', () => {

  it('filter text persists through usePersistedViewState and restores on remount', () => {
    const h1 = mountRefs('persist-file', 'back', makeFixture());
    setFilter(h1.api.root, 'delta');
    // a reactive change requests a persist; a dump collects current state
    expect(serializeViewStates()['persist-file'].filterQuery).toBe('delta');
    h1.destroy();

    const h2 = mountRefs('persist-file', 'back', makeFixture());
    const input = h2.api.root.querySelector('input[type="text"]') as HTMLInputElement;
    expect(input.value).toBe('delta');
    // and the restored filter is actually APPLIED (epsilon filtered out)
    expect(itemNames(h2.api.root)).not.toContain('epsilon');
    h2.destroy();
  });

  it('collapsed kind sections persist (collapsedKinds round-trips)', () => {
    const h1 = mountRefs('persist-collapse', 'back', makeFixture());
    const attrsDivider = Array.from(h1.api.root.querySelectorAll('.kind-divider'))
      .find((el: Element): boolean => el.getAttribute('title') === 'attrs') as HTMLElement;
    attrsDivider.click();
    flushSync();
    const saved = serializeViewStates()['persist-collapse'];
    expect(saved.collapsedKinds).toContain('back:attrs');
    h1.destroy();

    const h2 = mountRefs('persist-collapse', 'back', makeFixture());
    // restored collapsed → attr rows hidden at mount
    expect(itemNames(h2.api.root)).not.toContain('delta');
    h2.destroy();
  });

});

describe('ContextPhase — phase sections', () => {

  it('renders all four phase sections (Spurs, Orphans, Isolates, Zombies)', () => {
    const h = mountPhase('phase-1', makeFixture());
    const titles = paneTitles(h.api.root);
    expect(titles).toEqual(expect.arrayContaining(['Spurs', 'Orphans', 'Isolates', 'Zombies']));
    expect(titles.length).toBe(4);
    h.destroy();
  });

  it('each phase section shows its fixture rows with nonzero counts', () => {
    const h = mountPhase('phase-1', makeFixture());
    const names = itemNames(h.api.root);
    expect(names).toEqual(expect.arrayContaining(['spur-one', 'spur-two', 'orphan-one', 'isolate-one', 'isolate-two', 'zombie-one']));
    const counts = Array.from(h.api.root.querySelectorAll('.pane-count'))
                        .map((el: Element): number => Number(el.textContent));
    expect(counts).toEqual(expect.arrayContaining([2, 1, 2, 1]));
    h.destroy();
  });

  it('renders a filter input + expand-all/collapse-all buttons', () => {
    const h = mountPhase('phase-1', makeFixture());
    expect(h.api.root.querySelector('.context-toolbar input[type="text"]')).not.toBeNull();
    expect(h.api.root.querySelectorAll('.context-toolbar .bulk-toggle').length).toBe(2);
    h.destroy();
  });

  it('derives the three phase panes from ONE phases() walk (not a walk per pane)', () => {
    const h = mountPhase('phase-1', makeFixture());
    expect(h.api.phasesCalls()).toBe(1);
    h.destroy();
  });

});

describe('ContextPhase — collapse + filter + persist', () => {

  it('collapsing a section (bind:collapsed) hides its body', () => {
    const h = mountPhase('phase-collapse', makeFixture());
    // find the Spurs pane header + its body
    const spursHeader = paneHeaders(h.api.root).find(
      (el: HTMLElement): boolean => (el.textContent ?? '').includes('Spurs'),
    ) as HTMLElement;
    expect(spursHeader).toBeDefined();
    // body present before collapse: spur-one row is visible
    expect(itemNames(h.api.root)).toContain('spur-one');
    spursHeader.click();
    flushSync();
    // the spurs body (spur rows) is gone; orphan/isolate/zombie remain
    expect(itemNames(h.api.root)).not.toContain('spur-one');
    expect(itemNames(h.api.root)).toContain('orphan-one');
    h.destroy();
  });

  it('typing in the filter narrows the visible rows across sections', () => {
    const h = mountPhase('phase-filter', makeFixture());
    setFilter(h.api.root, 'spur');
    const names = itemNames(h.api.root);
    expect(names).toEqual(expect.arrayContaining(['spur-one', 'spur-two']));
    expect(names).not.toContain('orphan-one');
    h.destroy();
  });

  it('collapsed-pane state (collapsedPanes) persists and restores on remount', () => {
    const h1 = mountPhase('phase-persist', makeFixture());
    const spursHeader = paneHeaders(h1.api.root).find(
      (el: HTMLElement): boolean => (el.textContent ?? '').includes('Spurs'),
    ) as HTMLElement;
    spursHeader.click();
    flushSync();
    expect(serializeViewStates()['phase-persist'].collapsedPanes).toMatchObject({ spurs: true });
    h1.destroy();

    const h2 = mountPhase('phase-persist', makeFixture());
    // spurs restored collapsed → spur rows hidden
    expect(itemNames(h2.api.root)).not.toContain('spur-one');
    h2.destroy();
  });

});

describe('ContextView — shared shell (both views)', () => {

  it('ContextRefs renders one toolbar (filter + 2 bulk toggles) over one content column', () => {
    const h = mountRefs('shell-refs', 'back', makeFixture());
    const root = h.api.root;
    expect(root.querySelectorAll('.context-view').length).toBe(1);
    expect(root.querySelectorAll('.context-toolbar').length).toBe(1);
    expect(root.querySelectorAll('.context-content').length).toBe(1);
    expect(root.querySelector('.context-toolbar input[type="text"]')).not.toBeNull();
    expect(root.querySelectorAll('.context-toolbar .bulk-toggle').length).toBe(2);
    h.destroy();
  });

  it('ContextPhase renders the same shell', () => {
    const h = mountPhase('shell-phase', makeFixture());
    const root = h.api.root;
    expect(root.querySelectorAll('.context-view').length).toBe(1);
    expect(root.querySelectorAll('.context-toolbar').length).toBe(1);
    expect(root.querySelectorAll('.context-content').length).toBe(1);
    expect(root.querySelectorAll('.context-toolbar .bulk-toggle').length).toBe(2);
    h.destroy();
  });

  it('both views wire the content column as a drag zone (shared pane reorder)', () => {
    const hp = mountPhase('dz-phase', makeFixture());
    expect(hp.api.root.querySelector('.context-content')?.getAttribute('data-drag-zone'))
      .toBe('context-phase:dz-phase');
    hp.destroy();

    const hr = mountRefs('dz-refs', 'back', makeFixture());
    expect(hr.api.root.querySelector('.context-content')?.getAttribute('data-drag-zone'))
      .toBe('context-refs:dz-refs:back');
    hr.destroy();
  });

});

describe('ContextRefs — empty + placeholder states', () => {

  it('no active file shows the "No file selected" placeholder and no panes', () => {
    // a focus id with no matching document → activeFilename resolves empty
    const h = mountRefs('no-file', 'back', makeFixture(), 'id-missing');
    expect(textsFor(h.api.root, '.placeholder')).toContain('No file selected');
    expect(paneTitles(h.api.root).length).toBe(0);
    h.destroy();
  });

  it('an active file with no refs still renders both panes, with empty kind sections', () => {
    const h = mountRefs('empty-refs', 'back', makeEmptyFixture());
    const titles = paneTitles(h.api.root);
    expect(titles).toContain('Linked Mentions');
    expect(titles).toContain('Unlinked Mentions');
    // attrs/links/embeds all empty → three "none" sub-empties in the Linked pane
    expect(textsFor(h.api.root, '.sub-empty')).toEqual(['none', 'none', 'none']);
    // the unlinked pane shows its own placeholder
    expect(textsFor(h.api.root, '.placeholder')).toContain('No unlinked mentions');
    // no rows, and no count badges (every section is empty)
    expect(itemNames(h.api.root).length).toBe(0);
    expect(paneCounts(h.api.root)).toEqual([]);
    h.destroy();
  });

});

describe('ContextRefs — kind dividers (:: [[]] !)', () => {

  it('the Linked Mentions pane carries all three sigil dividers in order', () => {
    const h = mountRefs('kinds', 'back', makeFixture());
    expect(kindDividerTitles(h.api.root)).toEqual(['attrs', 'links', 'embeds']);
    h.destroy();
  });

  it('empty link + embed kinds each render a "none" sub-empty (attrs populated)', () => {
    // back fixture has "cites" attrs (delta/epsilon) but no back links/embeds
    const h = mountRefs('kinds-none', 'back', makeFixture());
    expect(textsFor(h.api.root, '.sub-empty')).toEqual(['none', 'none']);
    h.destroy();
  });

  it('collapsing the links divider hides just that kind section', () => {
    const h = mountRefs('kinds-collapse', 'back', makeFixture());
    // before: links "none" + embeds "none" (attrs populated with delta/epsilon)
    expect(textsFor(h.api.root, '.sub-empty')).toEqual(['none', 'none']);
    kindDivider(h.api.root, 'links')!.click();
    flushSync();
    // the links section (its "none") is gone; embeds' "none" remains; attrs intact
    expect(textsFor(h.api.root, '.sub-empty')).toEqual(['none']);
    expect(itemNames(h.api.root)).toContain('delta');
    h.destroy();
  });

});

describe('ContextRefs — attr-key group collapse + persist', () => {

  it('clicking an attr-key header collapses just that group (round-trips)', () => {
    const h = mountRefs('attrkey', 'back', makeFixture());
    const header = attrKeyHeader(h.api.root, 'cites')!;
    expect(h.api.root.querySelector('.attr-children')).not.toBeNull();
    expect(itemNames(h.api.root)).toContain('delta');
    header.click();
    flushSync();
    expect(h.api.root.querySelector('.attr-children')).toBeNull();
    expect(itemNames(h.api.root)).not.toContain('delta');
    header.click();
    flushSync();
    expect(itemNames(h.api.root)).toContain('delta');
    h.destroy();
  });

  it('collapsed attr-key groups persist (collapsedAttrKeys round-trips)', () => {
    const h1 = mountRefs('attrkey-persist', 'back', makeFixture());
    attrKeyHeader(h1.api.root, 'cites')!.click();
    flushSync();
    expect(serializeViewStates()['attrkey-persist'].collapsedAttrKeys).toContain('back:cites');
    h1.destroy();

    const h2 = mountRefs('attrkey-persist', 'back', makeFixture());
    // restored collapsed → the cites values are hidden at mount
    expect(itemNames(h2.api.root)).not.toContain('delta');
    h2.destroy();
  });

});

describe('ContextRefs — fore lens collapse + persist parity', () => {

  it('collapsing the fore attrs divider hides the fore rows + persists as fore:attrs', () => {
    // drop the active note's links so the fore rows come ONLY from attrs
    // (VirtualList link rows aren't observable in jsdom — see fixture note)
    const fx = makeFixture();
    fx.nodes.alpha.links = [];
    const h1 = mountRefs('fore-collapse', 'fore', fx);
    expect(itemNames(h1.api.root)).toEqual(expect.arrayContaining(['beta', 'gamma']));
    kindDivider(h1.api.root, 'attrs')!.click();
    flushSync();
    expect(itemNames(h1.api.root)).not.toContain('beta');
    expect(itemNames(h1.api.root)).not.toContain('gamma');
    expect(serializeViewStates()['fore-collapse'].collapsedKinds).toContain('fore:attrs');
    h1.destroy();

    const fx2 = makeFixture();
    fx2.nodes.alpha.links = [];
    const h2 = mountRefs('fore-collapse', 'fore', fx2);
    expect(itemNames(h2.api.root)).not.toContain('beta');
    h2.destroy();
  });

});

describe('ContextRefs — filter matches attr type names', () => {

  it('filtering by the attr TYPE keeps that group\'s values', () => {
    const h = mountRefs('filter-type', 'back', makeFixture());
    setFilter(h.api.root, 'cites');   // the type name, not a value name
    const names = itemNames(h.api.root);
    expect(names).toContain('delta');
    expect(names).toContain('epsilon');
    h.destroy();
  });

});

describe('ContextPhase — order, independent collapse, filter behavior', () => {

  it('renders sections in the default order: zombies → isolates → orphans → spurs', () => {
    const h = mountPhase('order', makeFixture());
    expect(paneTitles(h.api.root)).toEqual(['Zombies', 'Isolates', 'Orphans', 'Spurs']);
    h.destroy();
  });

  it('collapsing one section leaves the others open', () => {
    const h = mountPhase('indep', makeFixture());
    const orphansHeader = paneHeaders(h.api.root).find(
      (el: HTMLElement): boolean => (el.textContent ?? '').includes('Orphans'),
    ) as HTMLElement;
    orphansHeader.click();
    flushSync();
    expect(itemNames(h.api.root)).not.toContain('orphan-one');
    expect(itemNames(h.api.root)).toEqual(expect.arrayContaining(['spur-one', 'isolate-one', 'zombie-one']));
    h.destroy();
  });

  it('a filter DROPS non-matching sections (unlike the ref views, which keep their headers)', () => {
    // characterizes the intentional divergence: the phase view hides empty
    // sections under a filter; the ref views keep them (see the filter block above)
    const h = mountPhase('phase-filter-hide', makeFixture());
    setFilter(h.api.root, 'spur');
    expect(paneTitles(h.api.root)).toEqual(['Spurs']);
    h.destroy();
  });

});

describe('ContextPhase — empty sections', () => {

  it('renders all four sections with placeholders + no count badges when empty', () => {
    const h = mountPhase('phase-empty', makeEmptyFixture());
    expect(paneTitles(h.api.root)).toEqual(['Zombies', 'Isolates', 'Orphans', 'Spurs']);
    expect(paneCounts(h.api.root)).toEqual([]);
    expect(textsFor(h.api.root, '.placeholder')).toEqual(
      expect.arrayContaining(['No spurs', 'No orphaned files', 'No isolated files', 'No zombie links']),
    );
    h.destroy();
  });

});

describe('U4 — context section headers fill their background (opaque, not translucent)', () => {

  // The file tree and knowtree row headers wear an OPAQUE fill (var(--wb-hover-bg) /
  // var(--wb-accent-color-light)); the ContextPane header must match — a solid
  // accent, NOT `color-mix(..., transparent)`. jsdom can't resolve color-mix()
  // to rgb, so we assert on the inline background string: no `transparent`.
  function assertOpaqueHeaders(root: HTMLElement): void {
    const headers = paneHeaders(root);
    expect(headers.length).toBeGreaterThan(0);
    for (const header of headers) {
      const bg: string = header.style.backgroundColor || getComputedStyle(header).backgroundColor;
      expect(bg).not.toContain('transparent');
      expect(bg.length).toBeGreaterThan(0);
    }
  }

  it('ContextPhase headers are opaque', () => {
    const h = mountPhase('u4-phase', makeFixture());
    assertOpaqueHeaders(h.api.root);
    h.destroy();
  });

  it('ContextRefs headers are opaque', () => {
    const h = mountRefs('u4-refs', 'back', makeFixture());
    assertOpaqueHeaders(h.api.root);
    h.destroy();
  });

});
