import { describe, it, expect } from 'vitest';
import { parser, GFM } from '@lezer/markdown';
import { tags, tagHighlighter, highlightTree } from '@lezer/highlight';
import { Highlight, Math, Callout, CriticMarkup, TaskListStyle, taskTag } from '$lib/gui/tools/editor/codemirror/lang/constructs/index';

/** parse `src` with the given extensions and collect the node-type names present */
function nodeNames(src: string, exts: Parameters<typeof parser.configure>[0]): Set<string> {
  const names = new Set<string>();
  parser.configure(exts).parse(src).iterate({ enter: (n) => { names.add(n.name); } });
  return names;
}

describe('wibomd lezer extensions', () => {

  it('highlight: ==x== → Highlight + HighlightMark', () => {
    const n = nodeNames('a ==hi== b', [Highlight]);
    expect(n.has('Highlight')).toBe(true);
    expect(n.has('HighlightMark')).toBe(true);
  });

  it('highlight: === does not start a highlight', () => {
    expect(nodeNames('a === b', [Highlight]).has('Highlight')).toBe(false);
  });

  it('math: $x^2$ → Math + MathMark; bare "$5 and $10" does not pair', () => {
    expect(nodeNames('e $x^2$ f', [Math]).has('Math')).toBe(true);
    expect(nodeNames('costs $5 and $10 total', [Math]).has('Math')).toBe(false);
  });

  it('math: $$block$$ parses', () => {
    expect(nodeNames('$$a+b$$', [Math]).has('Math')).toBe(true);
  });

  it('callout: known types → per-type nodes; unknown → generic; [!] → nothing', () => {
    expect(nodeNames(
      '> [!NOTE]\n'
    + '> body',
      [Callout],
    ).has('CalloutNote')).toBe(true);
    expect(nodeNames(
      '> [!WARNING]\n'
    + '> x',
      [Callout],
    ).has('CalloutWarning')).toBe(true);
    expect(nodeNames(
      '> [!CAUTION]\n'
    + '> x',
      [Callout],
    ).has('CalloutCaution')).toBe(true);
    expect(nodeNames(
      '> [!FOO]\n'
    + '> x',
      [Callout],
    ).has('CalloutMark')).toBe(true);   // unknown -> generic
    expect(nodeNames('a [!] b', [Callout]).has('CalloutMark')).toBe(false);        // needs [!WORD]
  });

  it('criticmarkup: each form → its own colored node', () => {
    expect(nodeNames('a {++x++} b', [CriticMarkup]).has('CriticInsert')).toBe(true);
    expect(nodeNames('a {--x--} b', [CriticMarkup]).has('CriticDelete')).toBe(true);
    expect(nodeNames('a {==x==} b', [CriticMarkup]).has('CriticHighlight')).toBe(true);
    expect(nodeNames('a {>>x<<} b', [CriticMarkup]).has('CriticComment')).toBe(true);
    expect(nodeNames('a {~~o~>n~~} b', [CriticMarkup]).has('CriticSubstitute')).toBe(true);
  });

  it('criticmarkup: {==x==} is consumed whole (Highlight does not also claim the inner ==)', () => {
    const n = nodeNames('a {==x==} b', [CriticMarkup, Highlight]);
    expect(n.has('CriticHighlight')).toBe(true);
    expect(n.has('Highlight')).toBe(false);
  });

  it('tasklist: whole [x] item re-tagged onto taskTag (off the CAML-teal tags.list); plain list untouched', () => {
    const src = '- [x] done\n'
              + '- plain';
    const tree = parser.configure([GFM, TaskListStyle]).parse(src);
    // taskTag listed first, so a span carrying it emits TASK (mirrors "later theme rule wins")
    const hl = tagHighlighter([{ tag: taskTag, class: 'TASK' }, { tag: tags.list, class: 'LIST' }]);
    const taskSpans: string[] = [];
    highlightTree(tree, hl, (f, t, c) => { if (c.includes('TASK')) taskSpans.push(src.slice(f, t)); });
    // ONLY the task item carries taskTag (declared after tags.list in cm-theme, so it wins ->
    // non-teal); the plain list item is untouched (still tags.list teal).
    expect(taskSpans).toEqual(['[x] done']);
  });

});
