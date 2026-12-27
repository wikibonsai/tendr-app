/**
 * tests for the hover-highlight tints: filename → `--hover-doctype: <color>` and ref/attr
 * type → `--hover-reftype: <color>` inline styles (consumed by the `:hover { color:
 * var(--hover-*, <fallback>) }` rules on the tree / context / editor / wizard surfaces)
 */
import { describe, it, expect } from 'vitest';
import { almanac } from '@wikibonsai/synth-core';
import type { kernel } from '@wikibonsai/synth-core';
import { doctypeHoverStyle, reftypeHoverStyle } from '$lib/gui/interact/hover-highlight';

/**
 * config stub over the REAL motif functions (what createAlmanacAccessors wires): the
 * filename maps to a doctype, and resolveMotif runs the actual cascade — so this exercises
 * hover-highlight against real motif behavior (incl. the zombie short-circuit), not a fake
 */
function makeConfig(
  resolved: Record<string, string>,
  opts: almanac.DocOptsIndex,
) {
  return {
    resolveMotif: (filename: string, node: { state: kernel.NodeState }): almanac.Motif =>
      almanac.resolveMotif({ state: node.state, type: resolved[filename] ?? 'doc' }, opts),
  };
}

describe('doctypeHoverStyle', () => {

  const opts = {
    doc: { color: '#31AF31' },
    entry: { color: '#fb3f2b' },
    book: {}, // declares no color
  };

  it('emits the doctype color as --hover-doctype, nudged to the active theme (light darkens)', () => {
    const config = makeConfig({ 'my-entry': 'entry' }, opts);
    // #fb3f2b [251,63,43] darkened 15% → #d53625
    expect(doctypeHoverStyle(config, 'my-entry', false, false)).toBe('--hover-doctype: #d53625;');
  });

  it('nudges toward white on the dark theme', () => {
    const config = makeConfig({ 'my-entry': 'entry' }, opts);
    // #fb3f2b [251,63,43] lightened 10% → #fb5240
    expect(doctypeHoverStyle(config, 'my-entry', false, true)).toBe('--hover-doctype: #fb5240;');
  });

  it('falls back through resolveDocType default → its (theme-nudged) color', () => {
    const config = makeConfig({}, opts);
    // #31AF31 [49,175,49] darkened 15% → #2a952a
    expect(doctypeHoverStyle(config, 'whatever', false, false)).toBe('--hover-doctype: #2a952a;');
  });

  it('returns empty for a zombie (docstate precedes doctype)', () => {
    const config = makeConfig({ 'my-entry': 'entry' }, opts);
    expect(doctypeHoverStyle(config, 'my-entry', true)).toBe('');
  });

  it('returns empty when the resolved doctype declares no color', () => {
    const config = makeConfig({ 'a-book': 'book' }, opts);
    expect(doctypeHoverStyle(config, 'a-book')).toBe('');
  });

  it('returns empty when the doctype is unknown to docTypeOpts', () => {
    const config = makeConfig({ 'x': 'missing' }, opts);
    expect(doctypeHoverStyle(config, 'x')).toBe('');
  });

});

describe('reftypeHoverStyle', () => {

  const config = (map: almanac.AttrTypeData) => ({ resolveRefMotif: (reftype: string): almanac.Motif => almanac.resolveRefMotif(reftype, map) });

  it('emits the reftype color as --hover-reftype', () => {
    expect(reftypeHoverStyle(config({ cites: { color: '#7a5' } }), 'cites')).toBe('--hover-reftype: #7a5;');
  });

  it('returns empty when the type declares no color', () => {
    expect(reftypeHoverStyle(config({ cites: {} }), 'cites')).toBe('');
  });

  it('returns empty when the type is unknown', () => {
    expect(reftypeHoverStyle(config({ cites: { color: '#7a5' } }), 'mentions')).toBe('');
  });

});
