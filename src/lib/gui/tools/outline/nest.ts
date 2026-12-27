/**
 * outline nesting — build a nested tree from a flat, in-order list of level-bearing
 * entries (heading depth for markdown, dotted/indent depth for toml/yaml keys). Shared
 * by parse-headings + parse-keys so the Outline renders + jumps to lines identically.
 *
 * Outline-tool-local on purpose: the only consumers are this tool's two parsers, so it
 * stays here rather than in a base package (no cross-package reuse to justify that)
 */

export interface HeadingNode {
  level: number;
  text: string;
  line: number;
  /**
   * the heading within its document: its text and its ancestors' texts, each with its
   * occurrence among same-text siblings, so it holds when lines move (the outline's collapse key)
   */
  key: string;
  children: HeadingNode[];
}

/**
 * nest flat `(level, text, line)` entries into a tree: each node's parent is the nearest
 * prior entry with a strictly lower level (a leading deeper entry becomes a root)
 */
export function nestByLevel(flat: Array<{ level: number; text: string; line: number }>): HeadingNode[] {
  const roots: HeadingNode[] = [];
  const stack: HeadingNode[] = [];
  for (const entry of flat) {
    while (stack.length > 0 && stack[stack.length - 1].level >= entry.level) stack.pop();
    const parent: HeadingNode | undefined = stack[stack.length - 1];
    const siblings: HeadingNode[] = parent ? parent.children : roots;
    const occurrence: number = siblings.filter((s: HeadingNode): boolean => s.text === entry.text).length + 1;
    // one JSON segment per level, so no text can run into the next segment
    const key: string = (parent ? parent.key : '') + JSON.stringify([entry.text, occurrence]);
    const node: HeadingNode = { level: entry.level, text: entry.text, line: entry.line, key, children: [] };
    siblings.push(node);
    stack.push(node);
  }
  return roots;
}
