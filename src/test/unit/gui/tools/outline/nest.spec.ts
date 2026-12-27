import { describe, it, expect } from 'vitest';

import { nestByLevel, type HeadingNode } from '$lib/gui/tools/outline/nest';

describe('nestByLevel', () => {

  it('nests siblings/children by level', () => {
    const tree = nestByLevel([
      { level: 1, text: 'A', line: 0 },
      { level: 2, text: 'A1', line: 1 },
      { level: 2, text: 'A2', line: 2 },
      { level: 1, text: 'B', line: 3 },
    ]);
    expect(tree.length).toBe(2);
    expect(tree[0].text).toBe('A');
    expect(tree[0].children.map((c) => c.text)).toEqual(['A1', 'A2']);
    expect(tree[1].children).toEqual([]);
  });

  it('deepens then pops back up', () => {
    const tree = nestByLevel([
      { level: 1, text: 'A', line: 0 },
      { level: 2, text: 'B', line: 1 },
      { level: 3, text: 'C', line: 2 },
      { level: 2, text: 'D', line: 3 },
    ]);
    expect(tree[0].children.map((c) => c.text)).toEqual(['B', 'D']);
    expect(tree[0].children[0].children.map((c) => c.text)).toEqual(['C']);
  });

  it('treats a leading deeper level as a root', () => {
    const tree = nestByLevel([{ level: 2, text: 'X', line: 0 }, { level: 3, text: 'Y', line: 1 }]);
    expect(tree.length).toBe(1);
    expect(tree[0].text).toBe('X');
    expect(tree[0].children.map((c) => c.text)).toEqual(['Y']);
  });

  it('empty in -> empty out', () => {
    expect(nestByLevel([])).toEqual([]);
  });

});

describe('outline/nest: heading keys', () => {

  it('a heading keeps its key when lines are added above it', () => {
    const before: HeadingNode[] = nestByLevel([
      { level: 1, text: 'A', line: 0 },
      { level: 2, text: 'A1', line: 2 },
    ]);
    const after: HeadingNode[] = nestByLevel([
      { level: 1, text: 'A', line: 4 },
      { level: 2, text: 'A1', line: 6 },
    ]);
    expect(before[0].key).toBeTypeOf('string');
    expect(after[0].key).toBe(before[0].key);
    expect(after[0].children[0].key).toBe(before[0].children[0].key);
  });

  it('the same text under different parents gets different keys', () => {
    const tree: HeadingNode[] = nestByLevel([
      { level: 1, text: 'A', line: 0 },
      { level: 2, text: 'Notes', line: 1 },
      { level: 1, text: 'B', line: 2 },
      { level: 2, text: 'Notes', line: 3 },
    ]);
    expect(tree[0].children[0].key).not.toBe(tree[1].children[0].key);
  });

  it('EDGE: a repeated sibling text gets its own key', () => {
    const tree: HeadingNode[] = nestByLevel([
      { level: 1, text: 'A', line: 0 },
      { level: 2, text: 'Notes', line: 1 },
      { level: 2, text: 'Notes', line: 2 },
    ]);
    expect(tree[0].children[0].key).not.toBe(tree[0].children[1].key);
  });

  it('EDGE: a parent and child with joinable texts do not share a key', () => {
    const tree: HeadingNode[] = nestByLevel([
      { level: 1, text: 'A', line: 0 },
      { level: 2, text: 'B', line: 1 },
      { level: 1, text: 'A B', line: 2 },
    ]);
    expect(tree[0].children[0].key).not.toBe(tree[1].key);
  });

});
