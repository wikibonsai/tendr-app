/**
 * accent-surface contract.
 *
 * The app has ONE accent (`--wb-accent`, per-theme + user-overridable). Everything
 * that should track it — follow-active fills, open-section header icons, search /
 * context match highlights, zombie hover text — must colour FROM that variable so a
 * single accent change moves them all. The failure this guards is a surface silently
 * pointing at a neighbour token (`--wb-syntax-wiki`, `--wb-accent-color-light`,
 * `--wb-hover-bg`) instead.
 *
 * SOURCE contract (asserts the css rule references the var), not a computed-style test.
 * Transient HOVER surfaces stay OUT of ACCENT_SURFACES — they ride `--wb-hover-bg`, a
 * background offset, and are guarded by the inverse NEUTRAL_SURFACES list below
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface AccentSurface {
  what: string;
  file: string;
  selector: string; // the exact rule-opener (`selector {`) or a `--custom-prop:` decl
}

/** file paths factored out so the lists below read as aligned columns */
const F = {
  appCss:   'src/lib/gui/styles/app.css',
  knowtree:  'src/lib/gui/tools/tree/know/KnowtreeNode.svelte',
  fileTree: 'src/lib/gui/tools/tree/file/FileTreeNode.svelte',
  ctxPane:  'src/lib/gui/tools/context/ContextPane.svelte',
  ctxItem:  'src/lib/gui/components/widget/ContextItem.svelte',
  docItem:  'src/lib/gui/components/widget/DocItem.svelte',
  barLink:  'src/lib/gui/tools/editor/bars/BarLink.svelte',
};

/** SHOULD ride the accent — one row per rule that colours a current/open/matched state */
const ACCENT_SURFACES: AccentSurface[] = [
  // a hovered zombie (fileless) entry's name in the knowledge tree — no doctype colour to take
  { what: 'knowtree zombie hover text',    file: F.knowtree,  selector: '.tree-cell.selected .tree-name.zombie {' },
  // the chevron/icon on an EXPANDED section header in the context panel (closed = greyed)
  { what: 'context open-section icon',    file: F.ctxPane,  selector: '.pane-icon {' },
  // the highlighted matched term inside search results + context snippets
  { what: 'search/context match mark',    file: F.ctxItem,  selector: '.ref-mark {' },
  // a hovered zombie item in the doc-list widgets (backlinks / forerefs panes)
  { what: 'doc-item zombie hover text',   file: F.docItem,  selector: '.context-item.zombie:hover {' },
  // a hovered zombie link in the editor's context bars (ancestors / children rails)
  { what: 'bar-link zombie hover text',   file: F.barLink,  selector: '.bar-link.zombie:hover {' },
];

/**
 * SHOULD ride --wb-hover-bg — the neutral wash, NOT the app accent. Both the transient
 * cursor cells AND the open file's follow-active fill share this one wash, consistent on
 * every theme (--wb-background-accent-color sits near-invisible on the dark panes)
 */
const NEUTRAL_SURFACES: AccentSurface[] = [
  // the row the mouse/keyboard cursor sits on in the knowledge tree (follows the pointer)
  { what: 'knowtree hover/cursor cell',    file: F.knowtree,  selector: '.tree-cell.selected {' },
  // the row the mouse/keyboard cursor sits on in the file tree (follows the pointer)
  { what: 'file-tree hover/cursor cell',  file: F.fileTree, selector: '.node.focused::before {' },
  // the open file's cell in the knowledge (outline) tree when it auto-follows the editor
  { what: 'knowtree follow-active fill',   file: F.knowtree,  selector: '.tree-cell.active {' },
  // the open file's row in the file tree when it auto-follows the editor
  { what: 'file-tree follow-active fill', file: F.fileTree, selector: '.node.active::before {' },
];

/** the declaration block for a `selector {` rule, or the single `--prop:` line */
function ruleBlock(src: string, selector: string): string {
  const at: number = src.indexOf(selector);
  if (at === -1) { return ''; }
  if (selector.endsWith('{')) {
    const open: number = src.indexOf('{', at);
    const close: number = src.indexOf('}', open);
    return src.slice(open, close + 1);
  }
  const semi: number = src.indexOf(';', at);
  return src.slice(at, semi + 1);
}

/**
 * `var(--wb-accent)` / `var(--wb-accent,` are the real accent refs, NOT the look-alike
 * neighbours `--wb-accent-color-light/-dark`, `--wb-accent-text-color`, `--wb-accent-hover-bg`
 */
const REFERENCES_ACCENT: RegExp = /var\(--wb-accent[,)]/;
/** the neutral hover wash: cursor cells AND the open-file follow-active fill ride this */
const REFERENCES_HOVER_BG: RegExp = /var\(--wb-hover-bg[,)]/;

function read(file: string): string {
  return readFileSync(resolve(process.cwd(), file), 'utf8');
}

describe('accent-surface contract — these rules must colour from --wb-accent', () => {

  for (const { what, file, selector } of ACCENT_SURFACES) {
    it(`${what} rides --wb-accent (${file})`, () => {
      const src: string = read(file);
      expect(src.includes(selector), `rule not found: ${selector}`).toBe(true);
      expect(REFERENCES_ACCENT.test(ruleBlock(src, selector)),
        `${selector} must reference var(--wb-accent)`).toBe(true);
    });
  }

});

describe('neutral-surface guard — cursor cells + the open-file fill ride --wb-hover-bg, not the accent', () => {

  for (const { what, file, selector } of NEUTRAL_SURFACES) {
    it(`${what} rides --wb-hover-bg (${file})`, () => {
      const src: string = read(file);
      expect(src.includes(selector), `rule not found: ${selector}`).toBe(true);
      const block: string = ruleBlock(src, selector);
      expect(REFERENCES_HOVER_BG.test(block),
        `${selector} must reference var(--wb-hover-bg)`).toBe(true);
      expect(REFERENCES_ACCENT.test(block),
        `${selector} must NOT ride the app accent`).toBe(false);
    });
  }

});
