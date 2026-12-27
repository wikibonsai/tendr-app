/**
 * tests for buildGraphColors — assembles treehouze's color config from theme CSS vars
 * (injected cssVar) + the vault config's doctype/attr maps. The real logic is the
 * filtering: node.type takes only doctypes carrying a color; link.type takes only
 * `type = "wiki"` attrs (color or '' to fall through). Pure, so it's testable without
 * a DOM. linkColorOrigins lists each link color that is set with where it is set: a wiki
 * attr in t.attr.toml or a theme variable
 */
import { describe, it, expect } from 'vitest';
import { buildGraphColors, linkColorOrigins, type GraphColorsDeps, type LinkColorOrigin } from '$lib/gui/tools/graph/graph-colors';

function deps(over: Partial<GraphColorsDeps> = {}): GraphColorsDeps {
  return {
    cssVar: (): string => '',        // default: everything falls back
    docTypeOpts: () => ({}),
    attrTypeMap: () => ({}),
    dark: false,                     // default: light theme (declared colors darken)
    ...over,
  };
}

describe('buildGraphColors', () => {

  it('reads theme CSS vars, falling back to defaults when a var is empty', () => {
    const vars: Record<string, string> = {
      '--wb-text-color': '#111',
      '--wb-node-doc': '#abc',
      // '--wb-node-current' intentionally absent → fallback
    };
    const c = buildGraphColors(deps({ cssVar: (n) => vars[n] ?? '' }));
    expect(c.colors.text).toBe('#111');            // from var
    expect(c.colors.current).toBe('#f0c61f');      // fallback
    expect(c.node.kind.doc).toBe('#abc');          // from var
    expect(c.node.kind.media).toBe('#26a69a');     // fallback
    expect(c.node.state.zombie).toBe('#959DA5');   // fallback
  });

  it('carries the full treehouze palette, incl. the light/dark backgrounds', () => {
    const c = buildGraphColors(deps());
    expect(Object.keys(c.colors).sort()).toEqual([
      'background', 'backgroundDark', 'backgroundLight', 'band', 'current', 'link', 'particle', 'text',
    ]);
    expect(c.colors.backgroundLight).toBe('#f7f6eb');
    expect(c.colors.backgroundDark).toBe('#171718');
  });

  it('node.type includes only doctypes that carry a string color, nudged to the theme (light darkens)', () => {
    const c = buildGraphColors(deps({
      docTypeOpts: () => ({
        essay: { color: '#f00' },
        note: {},                    // no color → excluded
        idea: { color: '#0f0' },
      }),
    }));
    // declared colors are theme-nudged (see doctype-colors.spec): #f00→#d90000, #0f0→#00d900 on light
    expect(c.node.type).toEqual({ essay: '#d90000', idea: '#00d900' });
  });

  it('node.type nudges toward white on the dark theme', () => {
    const c = buildGraphColors(deps({
      dark: true,
      docTypeOpts: () => ({ essay: { color: '#f00' } }),
    }));
    // #f00 [255,0,0] lightened 10% → #ff1a1a
    expect(c.node.type).toEqual({ essay: '#ff1a1a' });
  });

  it('link.type includes only wiki attrs — color, or "" to fall through to the kind color', () => {
    const c = buildGraphColors(deps({
      attrTypeMap: () => ({
        cites:  { type: 'wiki', color: '#00f' },
        author: { type: 'wiki' },                 // wiki, no color → ''
        rating: { type: 'string', color: '#333' },// not wiki → excluded
      }),
    }));
    expect(c.link.type).toEqual({ cites: '#00f', author: '' });
  });

  it('builds the link.kind axes (fam empty, ref reads the --wb-link-* vars)', () => {
    const vars: Record<string, string> = { '--wb-link-attr': '#a', '--wb-link-embed': '#e' };
    const c = buildGraphColors(deps({ cssVar: (n) => vars[n] ?? '' }));
    expect(c.link.kind.fam).toEqual({});
    expect(c.link.kind.ref).toEqual({ attr: '#a', link: '', embed: '#e' });
  });

});

describe('linkColorOrigins', () => {

  it('names where each set link color comes from: wiki attrs in t.attr.toml, then the theme variables', () => {
    const vars: Record<string, string> = {
      '--wb-link-attr': 'red; x: y',
      '--wb-link-embed': '#e',
      '--wb-accent-color-light': '#l',
    };
    const origins: LinkColorOrigin[] = linkColorOrigins(deps({
      cssVar: (n: string): string => vars[n] ?? '',
      attrTypeMap: () => ({
        cites:  { type: 'wiki', color: '#zz0000' },
        author: { type: 'wiki' },
        rating: { type: 'string', color: '#333' },
      }),
    }));
    expect(origins).toEqual([
      { color: '#zz0000', origin: 'the color of the "cites" attr in t.attr.toml' },
      { color: 'red; x: y', origin: 'the theme\'s --wb-link-attr color' },
      { color: '#e', origin: 'the theme\'s --wb-link-embed color' },
      { color: '#l', origin: 'the theme\'s --wb-accent-color-light color' },
    ]);
  });

  it('names nothing when no link color is set (the built-in defaults have no origin)', () => {
    expect(linkColorOrigins(deps({ attrTypeMap: () => ({ author: { type: 'wiki' } }) }))).toEqual([]);
  });

});
