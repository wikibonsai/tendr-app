/**
 * tests for caudexToGraphNodes — the caudex -> treehouze InputNode[] extraction. Uses
 * hand-built mock caudex nodes (real KIND/STATE enum constants) so the domain half of
 * the graph pipeline is verified without a Svelte mount
 */
import { describe, it, expect, vi } from 'vitest';
import { kernel } from '@wikibonsai/synth-core';
import { caudex } from '@wikibonsai/synth-core';
import { caudexToGraphNodes } from '$lib/gui/tools/graph/graph-data';
import { setLogLevel } from '$lib/system/logger';
import { logged } from '../../../fixtures/logged';

interface MockNodeOpts {
  id: string;
  filename?: string;
  uri?: string;
  kind?: string;
  zombie?: boolean;
  phase?: string;
  throwPhase?: boolean;
  children?: string[];
  attrs?: Record<string, Set<string>>;
  links?: { id: string; type?: string }[];
  embeds?: { id: string }[];
}

function mockNode(o: MockNodeOpts): caudex.Node {
  return {
    id: o.id,
    kind: o.kind ?? 'doc',
    data: { filename: o.filename, uri: o.uri },
    children: o.children,
    attrs: o.attrs,
    links: o.links,
    embeds: o.embeds,
    state: (): string => (o.zombie ? kernel.TERM.CONCEPT.NODE.STATE.ZOMBIE : 'live'),
    phase: o.throwPhase
         ? (): string => { throw new Error('unbound'); }
         : (): string | undefined => o.phase,
  } as unknown as caudex.Node;
}

function mockCdx(nodes: caudex.Node[]): caudex.Caudex {
  return { nodes: (): caudex.Node[] => nodes } as unknown as caudex.Caudex;
}

const noType = (): undefined => undefined;

describe('caudexToGraphNodes', () => {

  it('returns [] for a null caudex', () => {
    expect(caudexToGraphNodes(null, noType)).toEqual([]);
  });

  it('returns [] when the index has no nodes', () => {
    expect(caudexToGraphNodes(mockCdx([]), noType)).toEqual([]);
  });

  // filtering
  it('skips stray non-markdown non-media nodes (config files) but keeps .md + media', () => {
    const cdx = mockCdx([
      mockNode({ id: '1', filename: 'note', uri: '/note.md' }),
      mockNode({ id: '2', filename: 't.doc', uri: '/t.doc.toml' }),                              // dropped
      mockNode({ id: '3', filename: 'pic', uri: '/pic.png', kind: kernel.TERM.CONCEPT.NODE.KIND.MEDIA }),      // kept
    ]);
    expect(caudexToGraphNodes(cdx, noType).map((n) => n.label)).toEqual(['note', 'pic']);
  });

  // field mapping
  it('maps kind -> doc | media', () => {
    const cdx = mockCdx([
      mockNode({ id: '1', filename: 'd', uri: '/d.md' }),
      mockNode({ id: '3', filename: 'm', uri: '/m.png', kind: kernel.TERM.CONCEPT.NODE.KIND.MEDIA }),
    ]);
    expect(caudexToGraphNodes(cdx, noType).map((n) => n.kind)).toEqual(['doc', 'media']);
  });

  it('resolves doctype for live nodes (via the resolver) with filename + uri', () => {
    const resolve = vi.fn().mockReturnValue('note');
    const cdx = mockCdx([mockNode({ id: '1', filename: 'alpha', uri: '/alpha.md' })]);
    const [node] = caudexToGraphNodes(cdx, resolve);
    expect(node).toMatchObject({ state: 'live', type: 'note' });
    expect(resolve).toHaveBeenCalledWith('alpha', '/alpha.md');
  });

  it('marks zombies (no uri) as state=zombie with no doctype, never calling the resolver', () => {
    const resolve = vi.fn().mockReturnValue('note');
    const cdx = mockCdx([mockNode({ id: 'z', filename: 'zombie', zombie: true })]);
    const [node] = caudexToGraphNodes(cdx, resolve);
    expect(node).toMatchObject({ label: 'zombie', state: 'zombie' });
    expect(node.type).toBeUndefined();
    expect(resolve).not.toHaveBeenCalled();
  });

  it('falls back to the node id for the label when there is no filename', () => {
    const cdx = mockCdx([mockNode({ id: 'raw-id' })]); // no filename, no uri (zombie-ish)
    expect(caudexToGraphNodes(cdx, noType)[0].label).toBe('raw-id');
  });

  // edges
  it('extracts fam / attr / link / embed edges as raw target ids with kinds + types', () => {
    const cdx = mockCdx([
      mockNode({
        id: 'a', filename: 'a', uri: '/a.md',
        children: ['c1'],
        attrs: { tags: new Set(['t1']) },
        links: [{ id: 'l1', type: 'cite' }],
        embeds: [{ id: 'e1' }],
      }),
    ]);
    expect(caudexToGraphNodes(cdx, noType)[0].edges).toEqual([
      { target: 'c1', kind: 'fam' },
      { target: 't1', kind: 'attr', type: 'tags' },
      { target: 'l1', kind: 'link', type: 'cite' },
      { target: 'e1', kind: 'embed' },
    ]);
  });

  it('emits no edges when the node has none', () => {
    const cdx = mockCdx([mockNode({ id: 'a', filename: 'a', uri: '/a.md' })]);
    expect(caudexToGraphNodes(cdx, noType)[0].edges).toEqual([]);
  });

  // phase (safe)
  it('passes phase through', () => {
    const cdx = mockCdx([mockNode({ id: 'a', filename: 'a', uri: '/a.md', phase: 'integrated' })]);
    expect(caudexToGraphNodes(cdx, noType)[0].phase).toBe('integrated');
  });

  it('a throwing phase() (unbound node) -> undefined, reported at debug', () => {
    setLogLevel('debug');
    try {
      const cdx = mockCdx([mockNode({ id: 'a', filename: 'a', uri: '/a.md', throwPhase: true })]);
      expect(caudexToGraphNodes(cdx, noType)[0].phase).toBeUndefined();
      expect(logged('debug')).toContainEqual(expect.objectContaining({
        tag: '[graph]', args: [expect.stringContaining("phase unavailable for 'a'"), expect.any(Error)],
      }));
    } finally { setLogLevel('info'); }
  });

});
