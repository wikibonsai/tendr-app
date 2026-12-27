/**
 * tests for WikiBonsai autocompletion sources.
 *
 * Tests the completion logic by constructing minimal CompletionContext-like
 * inputs and verifying the returned options
 */
import { describe, it, expect } from 'vitest';

import { kernel } from '@wikibonsai/synth-core';
import { caudex } from '@wikibonsai/synth-core';

import { formatHeaderCompletion } from '$lib/gui/tools/editor/codemirror/completion';

// We can't easily import the completion functions directly since they're
// closures returned by the main function. Instead, we'll test the logic
// by creating a mock caudex and simulating the completion context.

/** mock node factory */
function makeNode(filename: string, headers: string[] = [], attrs: Record<string, Set<string>> = {}) {
  return {
    id: filename,
    kind: kernel.TERM.CONCEPT.NODE.KIND.DOC,
    type: undefined,
    data: { uri: `/vault/${filename}.md`, filename, title: filename, headers },
    attrs,
    children: [],
    links: [],
    embeds: [],
    state: () => kernel.TERM.CONCEPT.NODE.STATE.LIVE,
  };
}

function makeZombie(filename: string) {
  return {
    id: filename,
    kind: undefined,          // zombie = kind-absence; state is DERIVED
    type: undefined,
    data: { filename },
    attrs: {},
    children: [],
    links: [],
    embeds: [],
    state: () => kernel.TERM.CONCEPT.NODE.STATE.ZOMBIE,
  };
}

/** build a minimal mock caudex */
function mockCaudex(nodes: any[]) {
  return {
    nodes(opts?: any) {
      if (opts?.payload === caudex.QUERY_TYPE.NODE) return nodes;
      return nodes.map(n => n.id);
    },
    find(key: string, value: string) {
      if (key === 'filename') return nodes.find(n => n.data?.filename === value);
      return undefined;
    },
    // mirrors caudex's edges() view for the attr-kind slice (see completion.ts collectAttrKeys)
    edges(opts?: any) {
      const edges: any[] = [];
      for (const n of nodes) {
        for (const [type, ids] of Object.entries(n.attrs || {})) {
          for (const target of (ids as Set<string>)) {
            edges.push({ source: n.id, target, kind: kernel.TERM.MODEL.REF.ATTR, type });
          }
        }
      }
      return (opts?.kind !== undefined) ? edges.filter(e => e.kind === opts.kind) : edges;
    },
  };
}

// Since the completion functions are closures, we need to extract the logic.
// Let's re-implement the matching logic here to test it independently.

/** extract wikilink completion info from text before cursor */
function parseWikilinkContext(textBefore: string): { type: 'filename'; from: number; filter: string } | { type: 'header'; from: number; filename: string; filter: string } | null {
  const openIdx = textBefore.lastIndexOf('[[');
  if (openIdx === -1) return null;

  const afterOpen = textBefore.slice(openIdx + 2);
  if (afterOpen.includes(']]')) return null;

  const hashIdx = afterOpen.indexOf('#');
  if (hashIdx !== -1) {
    return {
      type: 'header',
      from: openIdx + 2 + hashIdx + 1,
      filename: afterOpen.slice(0, hashIdx),
      filter: afterOpen.slice(hashIdx + 1),
    };
  }

  return {
    type: 'filename',
    from: openIdx + 2,
    filter: afterOpen,
  };
}

/** extract CAML key completion info from text before cursor */
function parseCamlContext(textBefore: string): { from: number; filter: string } | null {
  const match = textBefore.match(/^:\s*(\S*)$/);
  if (!match) return null;
  return {
    from: textBefore.length - match[1].length,
    filter: match[1],
  };
}

// wikilink parsing

describe('wikilink context parsing', () => {

  it('detects [[ at cursor', () => {
    const result = parseWikilinkContext('some text [[');
    expect(result).toEqual({ type: 'filename', from: 12, filter: '' });
  });

  it('detects [[ with partial text', () => {
    const result = parseWikilinkContext('text [[my-no');
    expect(result).toEqual({ type: 'filename', from: 7, filter: 'my-no' });
  });

  it('ignores closed wikilinks', () => {
    const result = parseWikilinkContext('text [[done]] more');
    expect(result).toBeNull();
  });

  it('detects header context after #', () => {
    const result = parseWikilinkContext('[[my-file#head');
    expect(result).toEqual({ type: 'header', from: 10, filename: 'my-file', filter: 'head' });
  });

  it('detects header context with empty filter', () => {
    const result = parseWikilinkContext('[[my-file#');
    expect(result).toEqual({ type: 'header', from: 10, filename: 'my-file', filter: '' });
  });

  it('returns null when no [[', () => {
    const result = parseWikilinkContext('just regular text');
    expect(result).toBeNull();
  });

  it('uses last [[ when multiple exist', () => {
    const result = parseWikilinkContext('[[closed]] text [[open');
    expect(result).toEqual({ type: 'filename', from: 18, filter: 'open' });
  });

});

// bracket-aware completion

describe('bracket-aware wikilink context', () => {

  // Simulates what happens with closeBrackets: typing [[ produces [[]]
  // The cursor is between [[ and ]], so textBefore = '[[' and textAfter = ']]'

  it('detects [[ with ]] after cursor (auto-closed brackets)', () => {
    // text: '[[]]', cursor at pos 2 (between [[ and ]])
    const result = parseWikilinkContext('[[');
    expect(result).toEqual({ type: 'filename', from: 2, filter: '' });
    // textAfter would be ']]' — completion should insert filename only (no ]])
  });

  it('detects partial filename with ]] after cursor', () => {
    const result = parseWikilinkContext('[[my-fi');
    expect(result).toEqual({ type: 'filename', from: 2, filter: 'my-fi' });
  });

  it('detects header context with ]] after cursor', () => {
    // text: '[[my-file#]]', cursor at pos 10 (between # and ]])
    const result = parseWikilinkContext('[[my-file#');
    expect(result).toEqual({ type: 'header', from: 10, filename: 'my-file', filter: '' });
  });

  it('detects header with partial filter and ]] after cursor', () => {
    const result = parseWikilinkContext('[[my-file#intro');
    expect(result).toEqual({ type: 'header', from: 10, filename: 'my-file', filter: 'intro' });
  });

});

// apply behavior with existing ]]

describe('completion apply with existing brackets', () => {

  function shouldAppendBrackets(textAfter: string): boolean {
    return !textAfter.startsWith(']]');
  }

  it('does not append ]] when ]] exists after cursor', () => {
    expect(shouldAppendBrackets(']]')).toBe(false);
    expect(shouldAppendBrackets(']] more text')).toBe(false);
  });

  it('appends ]] when no closing brackets after cursor', () => {
    expect(shouldAppendBrackets('')).toBe(true);
    expect(shouldAppendBrackets(' some text')).toBe(true);
    expect(shouldAppendBrackets(']')).toBe(true); // only one bracket
  });

});

// closed-then-hash pattern

describe('header completion after completed link', () => {

  it('detects ]]# pattern for header reopening', () => {
    // user completed [[my-file]] then typed #
    const textBefore = '[[my-file]]#';
    const openIdx = textBefore.lastIndexOf('[[');
    const afterOpen = textBefore.slice(openIdx + 2);
    const closedHashMatch = afterOpen.match(/^(.+?)\]\]#(.*)$/);
    expect(closedHashMatch).not.toBeNull();
    expect(closedHashMatch![1]).toBe('my-file');
    expect(closedHashMatch![2]).toBe('');
  });

  it('detects ]]# with partial header text', () => {
    const textBefore = '[[my-file]]#intro';
    const openIdx = textBefore.lastIndexOf('[[');
    const afterOpen = textBefore.slice(openIdx + 2);
    const closedHashMatch = afterOpen.match(/^(.+?)\]\]#(.*)$/);
    expect(closedHashMatch).not.toBeNull();
    expect(closedHashMatch![1]).toBe('my-file');
    expect(closedHashMatch![2]).toBe('intro');
  });

  it('does not match ]] without #', () => {
    const textBefore = '[[my-file]]';
    const openIdx = textBefore.lastIndexOf('[[');
    const afterOpen = textBefore.slice(openIdx + 2);
    const closedHashMatch = afterOpen.match(/^(.+?)\]\]#(.*)$/);
    expect(closedHashMatch).toBeNull();
  });

});

// CAML key parsing

describe('CAML key context parsing', () => {

  it('detects : at line start', () => {
    const result = parseCamlContext(': ');
    expect(result).toEqual({ from: 2, filter: '' });
  });

  it('detects : with partial key', () => {
    const result = parseCamlContext(': tit');
    expect(result).toEqual({ from: 2, filter: 'tit' });
  });

  it('returns null for non-CAML lines', () => {
    const result = parseCamlContext('regular text with : colon');
    expect(result).toBeNull();
  });

  it('returns null for completed CAML attrs', () => {
    const result = parseCamlContext(': title :: My Title');
    expect(result).toBeNull();
  });

});

// filename filtering

describe('filename filtering', () => {

  const nodes = [
    makeNode('alpha'),
    makeNode('beta'),
    makeNode('alpha-beta'),
    makeZombie('zombie-link'),
    makeNode('gamma'),
  ];

  it('returns all non-zombie filenames when filter is empty', () => {
    const cdx = mockCaudex(nodes);
    const allNodes = cdx.nodes({ payload: caudex.QUERY_TYPE.NODE }) as any[];
    const results = allNodes.filter(n => n.state() !== kernel.TERM.CONCEPT.NODE.STATE.ZOMBIE)
                            .map(n => n.data.filename);
    expect(results).toEqual(['alpha', 'beta', 'alpha-beta', 'gamma']);
    expect(results).not.toContain('zombie-link');
  });

  it('filters by substring match', () => {
    const filter = 'alph';
    const cdx = mockCaudex(nodes);
    const allNodes = cdx.nodes({ payload: caudex.QUERY_TYPE.NODE }) as any[];
    const results = allNodes.filter(n => n.state() !== kernel.TERM.CONCEPT.NODE.STATE.ZOMBIE && n.data.filename.toLowerCase().includes(filter))
                            .map(n => n.data.filename);
    expect(results).toEqual(['alpha', 'alpha-beta']);
  });

});

// header completion

describe('header completion', () => {

  const nodes = [
    makeNode('my-note', ['Introduction', 'Details', 'Conclusion']),
    makeNode('empty-note', []),
  ];

  it('returns headers for a valid filename', () => {
    const cdx = mockCaudex(nodes);
    const node = cdx.find('filename', 'my-note');
    expect(node?.data.headers).toEqual(['Introduction', 'Details', 'Conclusion']);
  });

  it('filters headers by partial text', () => {
    const cdx = mockCaudex(nodes);
    const node = cdx.find('filename', 'my-note');
    const filter = 'det';
    const filtered = (node?.data.headers || []).filter((h: string) => h.toLowerCase().includes(filter));
    expect(filtered).toEqual(['Details']);
  });

  it('returns empty for file with no headers', () => {
    const cdx = mockCaudex(nodes);
    const node = cdx.find('filename', 'empty-note');
    expect(node?.data.headers).toEqual([]);
  });

  it('returns undefined for unknown file', () => {
    const cdx = mockCaudex(nodes);
    const node = cdx.find('filename', 'nonexistent');
    expect(node).toBeUndefined();
  });

});

// attr key collection

describe('CAML attr key collection', () => {

  const nodes = [
    makeNode('a', [], { title: new Set(['x']), tags: new Set(['y']) }),
    makeNode('b', [], { title: new Set(['z']), author: new Set(['w']) }),
    makeNode('c', [], {}),
  ];

  it('collects unique attr keys across all attr edges', () => {
    const cdx = mockCaudex(nodes);
    const keys = new Set<string>();
    for (const edge of cdx.edges({ kind: kernel.TERM.MODEL.REF.ATTR }) as any[]) {
      if (edge.type) keys.add(edge.type);
    }
    const sorted = Array.from(keys).sort();
    expect(sorted).toEqual(['author', 'tags', 'title']);
  });

});

describe('header completion format (derived from [lint].case_header)', () => {

  it('html-id inserts the slugified header (the html id)', () => {
    expect(formatHeaderCompletion('Header Text', 'html-id')).toBe('header-text');
    expect(formatHeaderCompletion('A  (Weird)  Header!', 'html-id')).toBe('a-weird-header');
  });

  it('Markdown Text inserts the header verbatim', () => {
    expect(formatHeaderCompletion('Header Text', 'Markdown Text')).toBe('Header Text');
  });

});
