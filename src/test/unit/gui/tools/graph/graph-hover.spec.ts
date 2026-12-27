/**
 * tests for the graph node-hover → universal hover-card bridge (graph-hover.ts).
 * The handler is the treehouze onNodeHover callback: enter shows the shared card at
 * the node's viewport position; leave hides it
 */
import { describe, it, expect, vi } from 'vitest';
import { graphHoverPreviewEnabled, makeNodeHoverHandler, setGraphHoverPreview } from '$lib/gui/tools/graph/graph-hover';
import type { Tool } from '$lib/gui/tools/tool-contract';

/** the Graph tool entry: its hover default is 'on' in the registry */
const GRAPH: Tool = { id: 'Graph', title: 'Graph', tag: 'graph-view', icon: '', hover: 'on' };
/** the same tool under another id: proves no id is hard-coded */
const RENAMED: Tool = { ...GRAPH, id: 'Network' };

describe('makeNodeHoverHandler', () => {

  it('shows the hover card for the node filename at its viewport position on enter', () => {
    const show = vi.fn();
    const hide = vi.fn();
    const onHover = makeNodeHoverHandler({ show, hide }, 'Graph');

    onHover({ id: 'my-note' }, { x: 120, y: 48 });

    expect(show).toHaveBeenCalledWith('my-note', 120, 48, 'Graph');
    expect(hide).not.toHaveBeenCalled();
  });

  it('shows with the view id it was given', () => {
    const show = vi.fn();
    makeNodeHoverHandler({ show, hide: vi.fn() }, 'Network')({ id: 'my-note' }, { x: 1, y: 2 });
    expect(show).toHaveBeenCalledWith('my-note', 1, 2, 'Network');
  });

  it('with no view id the card shows ungated', () => {
    const show = vi.fn();
    makeNodeHoverHandler({ show, hide: vi.fn() }, undefined)({ id: 'my-note' }, { x: 1, y: 2 });
    expect(show).toHaveBeenCalledWith('my-note', 1, 2, undefined);
  });

  it('hides the hover card on leave (null node)', () => {
    const show = vi.fn();
    const hide = vi.fn();
    const onHover = makeNodeHoverHandler({ show, hide }, 'Graph');

    onHover(null, null);

    expect(hide).toHaveBeenCalledTimes(1);
    expect(show).not.toHaveBeenCalled();
  });

  it('hides rather than shows when a node arrives without a position', () => {
    const show = vi.fn();
    const hide = vi.fn();
    makeNodeHoverHandler({ show, hide }, 'Graph')({ id: 'x' }, null);

    expect(show).not.toHaveBeenCalled();
    expect(hide).toHaveBeenCalledTimes(1);
  });

});

// the graph pane's 'preview' toggle, the settings modal's Graph hover toggle, and the
// hover-service gate all share ONE persisted state: settings.views.hover.Graph.
describe('graphHoverPreviewEnabled', () => {

  it('defaults on when no per-view hover setting exists', () => {
    expect(graphHoverPreviewEnabled({} as Settings, GRAPH)).toBe(true);
    expect(graphHoverPreviewEnabled({ views: {} } as Settings, GRAPH)).toBe(true);
    expect(graphHoverPreviewEnabled({ views: { hover: {} } } as Settings, GRAPH)).toBe(true);
  });

  it('reads the persisted views.hover.Graph gate', () => {
    expect(graphHoverPreviewEnabled({ views: { hover: { Graph: false } } } as unknown as Settings, GRAPH,
    )).toBe(false);
    expect(graphHoverPreviewEnabled({ views: { hover: { Graph: true } } } as unknown as Settings, GRAPH,
    )).toBe(true);
  });

  it('the default comes from the Graph tool entry', () => {
    expect(graphHoverPreviewEnabled({} as Settings, { ...GRAPH, hover: 'off' })).toBe(false);
  });

  it('ignores other views’ gates', () => {
    expect(graphHoverPreviewEnabled({ views: { hover: { Editor: false } } } as unknown as Settings, GRAPH,
    )).toBe(true);
  });

  // the global master (wikilinks.hoverPreview) overrides per-view gates when off — same
  // rule as the hover service (it reads the master from settings) and the settings modal's greyed
  // per-view toggles. If the graph ignored it, a master-off state would suppress the
  // hover card but never engage treehouze's fallback node label: node hover shows
  // NOTHING while link hover keeps its native tooltip.
  it('the global hover-preview master OFF overrides the per-view gate', () => {
    expect(graphHoverPreviewEnabled({ wikilinks: { hoverPreview: false } } as Settings, GRAPH)).toBe(false);
    expect(graphHoverPreviewEnabled(
      { wikilinks: { hoverPreview: false }, views: { hover: { Graph: true } } } as unknown as Settings, GRAPH,
    )).toBe(false);
  });

  it('master ON (or absent) defers to the per-view gate', () => {
    expect(graphHoverPreviewEnabled({ wikilinks: { hoverPreview: true } } as Settings, GRAPH)).toBe(true);
    expect(graphHoverPreviewEnabled(
      { wikilinks: { hoverPreview: true }, views: { hover: { Graph: false } } } as unknown as Settings, GRAPH,
    )).toBe(false);
  });

});

describe('setGraphHoverPreview', () => {

  it('writes views.hover.Graph without touching other settings', () => {
    const before = {
      wikilinks: { hoverPreview: true },
      views: { graph: { kind: 'hybrid' }, hover: { Editor: false } },
    } as unknown as Settings;

    const after = setGraphHoverPreview(before, GRAPH, false);

    expect(after.views?.hover?.Graph).toBe(false);
    expect(after.views?.hover?.Editor).toBe(false);
    expect(after.views?.graph).toEqual({ kind: 'hybrid' });
    expect(after.wikilinks).toEqual({ hoverPreview: true });
    // immutably: the original settings object is untouched
    expect(before.views?.hover?.Graph).toBeUndefined();
  });

  it('creates the views.hover path when absent', () => {
    const after = setGraphHoverPreview({} as Settings, GRAPH, true);
    expect(after.views?.hover?.Graph).toBe(true);
  });

  it('writes under the tool id it was given', () => {
    const after = setGraphHoverPreview({} as Settings, RENAMED, false);
    expect(after.views?.hover).toEqual({ Network: false });
  });

});
