import { describe, it, expect } from 'vitest';
import { foreRefRows, backRefRows, allBackRefRows, backRefCount, type RefRow } from '$lib/gui/tools/context/ref-rows';

// mock caudex
// ref-rows takes an untyped `cdx` and reads only: get(id), backlinks(id),
// backembeds(id), backattrs(id). A plain object literal satisfies all of them.

interface MockOcc {
  id: string;
  position?: number;
  type?: string;
  header?: string;
}
interface MockNode {
  data: { filename: string };
  links?: MockOcc[];
  embeds?: MockOcc[];
}

function makeCdx(
  opts: {
    nodes?: Record<string, MockNode>;
    backlinks?: MockOcc[];
    backembeds?: MockOcc[];
    backattrs?: Record<string, string[] | Set<string>>;
  },
): unknown {
  return {
    get: (id: string): MockNode | undefined => opts.nodes?.[id],
    backlinks: (): MockOcc[] => opts.backlinks ?? [],
    backembeds: (): MockOcc[] => opts.backembeds ?? [],
    backattrs: (): Record<string, string[] | Set<string>> => opts.backattrs ?? {},
  };
}

function byName(rows: RefRow[], filename: string): RefRow | undefined {
  return rows.find((r: RefRow): boolean => r.filename === filename);
}

describe('ref-rows — foreRefRows (active node\'s own occurrences)', () => {

  it('one row per target file; multiple occurrences of the same target merge into one row', () => {
    const node = { links: [
      { id: 's-beta', position: 0, type: 'author' },
      { id: 's-beta', position: 5 },
      { id: 's-gamma', position: 10, header: 'Intro' },
    ] };
    const cdx = makeCdx({ nodes: {
      's-beta': { data: { filename: 'beta' } },
      's-gamma': { data: { filename: 'gamma' } },
    } });
    const rows = foreRefRows(cdx, node, 'alpha', 'links');
    expect(rows.map((r: RefRow): string => r.filename)).toEqual(['beta', 'gamma']);
    // beta: two occurrences collapsed onto one row
    expect(byName(rows, 'beta')!.refs.map((o) => o.position)).toEqual([0, 5]);
    // contentFilename is the ACTIVE file (fore occurrences live in the active note)
    expect(byName(rows, 'beta')!.contentFilename).toBe('alpha');
  });

  it('aggregates distinct reftype names into `types` and headers into `detail`', () => {
    const node = { links: [
      { id: 's-beta', position: 0, type: 'author' },
      { id: 's-gamma', position: 10, header: 'Intro' },
    ] };
    const cdx = makeCdx({ nodes: {
      's-beta': { data: { filename: 'beta' } },
      's-gamma': { data: { filename: 'gamma' } },
    } });
    const rows = foreRefRows(cdx, node, 'alpha', 'links');
    expect(byName(rows, 'beta')!.types).toEqual(['author']);
    expect(byName(rows, 'beta')!.detail).toBeUndefined();
    // a header ref carries no type → no `types`, and the header is `#`-prefixed
    expect(byName(rows, 'gamma')!.types).toBeUndefined();
    expect(byName(rows, 'gamma')!.detail).toBe('#Intro');
  });

  it('falls back to the occurrence id as the filename when the target node is missing', () => {
    const node = { links: [{ id: 'missing', position: 1 }] };
    const rows = foreRefRows(makeCdx({ nodes: {} }), node, 'alpha', 'links');
    expect(rows).toHaveLength(1);
    expect(rows[0].filename).toBe('missing');
  });

  it('reads the requested field (embeds independent of links)', () => {
    const node = {
      links: [{ id: 's-beta', position: 0 }],
      embeds: [{ id: 's-gamma', position: 3 }],
    };
    const cdx = makeCdx({ nodes: {
      's-beta': { data: { filename: 'beta' } },
      's-gamma': { data: { filename: 'gamma' } },
    } });
    expect(foreRefRows(cdx, node, 'alpha', 'embeds').map((r) => r.filename)).toEqual(['gamma']);
  });

});

describe('ref-rows — backRefRows (sources via the inverse index)', () => {

  it('one row per SOURCE file, deduped even if the source appears twice in the index', () => {
    const cdx = makeCdx({
      backlinks: [{ id: 'src-delta' }, { id: 'src-epsilon' }, { id: 'src-delta' }],
      nodes: {
        'src-delta': { data: { filename: 'delta' }, links: [
          { id: 'target', position: 3, type: 'cites' },
          { id: 'other', position: 9 },
        ] },
        'src-epsilon': { data: { filename: 'epsilon' }, links: [
          { id: 'target', position: 7 },
        ] },
      },
    });
    const rows = backRefRows(cdx, 'target', 'links');
    // delta appears twice in the index → still one row
    expect(rows.map((r: RefRow): string => r.filename)).toEqual(['delta', 'epsilon']);
    // only the occurrences pointing at THIS target count ('other' is dropped)
    const delta = byName(rows, 'delta')!;
    expect(delta.refs.map((o) => o.position)).toEqual([3]);
    expect(delta.types).toEqual(['cites']);
    // contentFilename is the SOURCE file (the reference lives in the source's text)
    expect(delta.contentFilename).toBe('delta');
  });

  it('skips index entries whose source node has been removed', () => {
    const cdx = makeCdx({
      backlinks: [{ id: 'gone' }, { id: 'src-delta' }],
      nodes: { 'src-delta': { data: { filename: 'delta' }, links: [{ id: 'target', position: 1 }] } },
    });
    expect(backRefRows(cdx, 'target', 'links').map((r) => r.filename)).toEqual(['delta']);
  });

});

describe('ref-rows — allBackRefRows (all referencing sources, merged)', () => {

  it('merges a source\'s link + embed occurrences into a single row', () => {
    const cdx = makeCdx({
      backlinks: [{ id: 'src-a' }],
      backembeds: [{ id: 'src-a' }],
      nodes: {
        'src-a': {
          data: { filename: 'aaa' },
          links: [{ id: 'target', position: 1, type: 'link-type' }],
          embeds: [{ id: 'target', position: 2 }],
        },
      },
    });
    const rows = allBackRefRows(cdx, 'target');
    const aaa = byName(rows, 'aaa')!;
    expect(aaa.refs.map((o) => o.position).sort()).toEqual([1, 2]);
    expect(aaa.types).toEqual(['link-type']);
  });

  it('includes attr-only sources (no positioned refs) with their attr type', () => {
    const cdx = makeCdx({
      backlinks: [],
      backembeds: [],
      backattrs: { cites: ['bbb'] },
    });
    const rows = allBackRefRows(cdx, 'target');
    const bbb = byName(rows, 'bbb')!;
    expect(bbb).toBeDefined();
    expect(bbb.refs).toHaveLength(0);
    // attr type surfaces through `types` (attrTypes fold into types on finish)
    expect(bbb.types).toEqual(['cites']);
  });

  it('a source that both links AND is an attr-source keeps its refs and gains the attr type', () => {
    const cdx = makeCdx({
      backlinks: [{ id: 'src-a' }],
      nodes: { 'src-a': { data: { filename: 'aaa' }, links: [{ id: 'target', position: 4, type: 'link-type' }] } },
      backattrs: { cites: ['aaa'] },
    });
    const aaa = byName(allBackRefRows(cdx, 'target'), 'aaa')!;
    expect(aaa.refs.map((o) => o.position)).toEqual([4]);
    expect(new Set(aaa.types)).toEqual(new Set(['link-type', 'cites']));
  });

});

describe('ref-rows — backRefCount (index-backed tally)', () => {

  it('sums links + embeds + attr values (array attrs)', () => {
    const cdx = makeCdx({
      backlinks: [{ id: 'x' }, { id: 'y' }],
      backembeds: [{ id: 'z' }],
      backattrs: { a: ['p', 'q'] },
    });
    expect(backRefCount(cdx, 'target')).toBe(2 + 1 + 2);
  });

  it('counts Set-valued attrs by their size', () => {
    const cdx = makeCdx({ backattrs: { a: new Set(['r', 's']), b: ['t'] } });
    expect(backRefCount(cdx, 'target')).toBe(3);
  });

  it('is zero for a target with no back-references', () => {
    expect(backRefCount(makeCdx({}), 'target')).toBe(0);
  });

});
