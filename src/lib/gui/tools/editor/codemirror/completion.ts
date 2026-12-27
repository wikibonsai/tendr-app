/**
 * autocompletion sources for WikiBonsai syntax in CodeMirror 6.
 *
 * - `[[` triggers filename completion
 * - `[[filename#` triggers header completion for that file
 * - `: ` at line start triggers CAML attribute key completion
 */

import { autocompletion, type CompletionContext, type CompletionResult, type Completion } from '@codemirror/autocomplete';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

import { kernel } from '@wikibonsai/synth-core';
import { caudex } from '@wikibonsai/synth-core';
import { twine } from '@wikibonsai/synth-core';

type CaudexFn = () => caudex.Caudex | null;

/** what header completions INSERT (derived from trug `[lint].case_header`) */
export type HeaderFormat = 'html-id' | 'Markdown Text';
type HeaderFormatFn = () => HeaderFormat;

/**
 * shape a completed header per the configured format: the slugified html id
 * (`#header-text`, what anchors/urls use) or the markdown text verbatim.
 * wikirefs resolves header refs by slug OR raw text, so both stay navigable
 */
export function formatHeaderCompletion(header: string, fmt: HeaderFormat): string {
  return fmt === 'html-id' ? twine.slugify(header) : header;
}

/** collect all unique CAML attribute keys across the index (attr-edge types) */
function collectAttrKeys(cdx: caudex.Caudex): string[] {
  const keys = new Set<string>();
  for (const edge of cdx.edges({ kind: kernel.TERM.MODEL.REF.ATTR })) {
    if (edge.type) keys.add(edge.type);
  }
  return Array.from(keys).sort();
}

/** wikilink filename completion: triggered by `[[` */
function wikilinkCompletion(getCaudex: CaudexFn, getHeaderFormat: HeaderFormatFn): (ctx: CompletionContext) => CompletionResult | null {
  return (ctx: CompletionContext): CompletionResult | null => {
    const line = ctx.state.doc.lineAt(ctx.pos);
    const textBefore = line.text.slice(0, ctx.pos - line.from);
    const textAfter = line.text.slice(ctx.pos - line.from);

    // find the last `[[`
    const openIdx = textBefore.lastIndexOf('[[');
    if (openIdx === -1) return null;

    const afterOpen = textBefore.slice(openIdx + 2);

    // check for header completion: `[[filename#` with ]] either after cursor or before #
    const closedHashMatch = afterOpen.match(/^(.+?)\]\]#(.*)$/);
    if (closedHashMatch) {
      const targetFilename = closedHashMatch[1];
      const hashFrom = line.from + openIdx + 2 + closedHashMatch[1].length + 3;
      return headerCompletion(getCaudex, getHeaderFormat, targetFilename, hashFrom, ctx);
    }

    // check if ]] is after cursor (from closeBrackets) and # is before cursor
    const hashIdx = afterOpen.indexOf('#');
    if (hashIdx !== -1 && textAfter.startsWith(']]')) {
      return headerCompletion(getCaudex, getHeaderFormat, afterOpen.slice(0, hashIdx), line.from + openIdx + 2 + hashIdx + 1, ctx);
    }

    // already closed and cursor is past ]] — no completion
    if (afterOpen.includes(']]')) return null;

    // unclosed with #: `[[filename#partial`
    if (hashIdx !== -1) {
      return headerCompletion(getCaudex, getHeaderFormat, afterOpen.slice(0, hashIdx), line.from + openIdx + 2 + hashIdx + 1, ctx);
    }

    // filename completion
    const from = line.from + openIdx + 2;
    const filter = afterOpen.toLowerCase();
    // check if ]] already exists after cursor (from closeBrackets auto-pair)
    const hasClosing = textAfter.startsWith(']]');

    const cdx = getCaudex();
    if (!cdx) return null;

    const allNodes = cdx.nodes({ payload: caudex.QUERY_TYPE.NODE }) as caudex.Node[];
    const options: Completion[] = [];
    for (const node of allNodes) {
      if (node.state() === kernel.TERM.CONCEPT.NODE.STATE.ZOMBIE) continue;
      const fn: string = node.data?.filename ?? '';
      if (!fn) continue;
      if (filter && !fn.toLowerCase().includes(filter)) continue;
      options.push({
        label: fn,
        apply: hasClosing
          // ]] exists after cursor — just insert filename, cursor lands before ]]
             ? fn
             // no ]] — append it
             : fn + ']]',
      });
      if (options.length >= 50) break;
    }

    return { from, options, filter: false };
  };
}

/** header completion: returns header options for a target file */
function headerCompletion(
  getCaudex: CaudexFn,
  getHeaderFormat: HeaderFormatFn,
  targetFilename: string,
  from: number,
  ctx: CompletionContext,
): CompletionResult | null {
  const cdx = getCaudex();
  if (!cdx) return null;

  const node = cdx.find('filename', targetFilename);
  if (!node || !node.data?.headers) return null;

  const headers: string[] = node.data.headers;
  if (headers.length === 0) return null;

  const partial = ctx.state.doc.sliceString(from, ctx.pos).toLowerCase();

  // check if there's a `]]` after cursor
  const textAfter = ctx.state.doc.sliceString(ctx.pos, Math.min(ctx.pos + 2, ctx.state.doc.length));
  const hasClosing = textAfter.startsWith(']]');

  const options: Completion[] = headers.filter((h: string) => !partial || h.toLowerCase().includes(partial))
                                       .map((h: string) => {
                                         // label shows the readable header text; what's INSERTED follows the
                                         // configured trug [format] header (html-id slug vs markdown text)
                                         const insert: string = formatHeaderCompletion(h, getHeaderFormat());
                                         return {
                                           label: h,
                                           detail: insert === h ? undefined : insert,
                                           // ]] exists after cursor — just insert header, cursor lands before ]]
                                           apply: hasClosing ? insert : insert + ']]',
                                         };
                                       });

  return { from, options, filter: false };
}

/** CAML attribute key completion: triggered by `: ` at line start */
function camlKeyCompletion(getCaudex: CaudexFn): (ctx: CompletionContext) => CompletionResult | null {
  return (ctx: CompletionContext): CompletionResult | null => {
    const line = ctx.state.doc.lineAt(ctx.pos);
    const textBefore = line.text.slice(0, ctx.pos - line.from);

    // match `: partial` at the start of a line (CAML key pattern)
    const match = textBefore.match(/^:\s*(\S*)$/);
    if (!match) return null;

    const partial = match[1].toLowerCase();
    const from = line.from + textBefore.length - match[1].length;

    const cdx = getCaudex();
    if (!cdx) return null;

    const keys = collectAttrKeys(cdx);
    const options: Completion[] = keys.filter(k => !partial || k.toLowerCase().includes(partial))
                                      .map(k => ({
                                        label: k,
                                        apply: k + ' :: ',
                                      }));

    return { from, options, filter: false };
  };
}

const completionTheme = EditorView.baseTheme({
  // the tooltip is reparented to document.body (see wikiCompletion) so it escapes
  // the multiplex pane containers; --z-topmost lifts it above every pane/menu
  // (see the z-index scale in app.css) so a menu that opens near an editor's
  // bottom edge is never obscured by adjacent multiplex chrome.
  '.cm-tooltip.cm-tooltip-autocomplete': {
    zIndex: 'var(--z-topmost)',
  },
  '.cm-tooltip-autocomplete': {
    backgroundColor: 'var(--wb-background-color) !important',
    border: '1px solid var(--wb-accent-color-light) !important',
    borderRadius: '6px !important',
    boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)',
    overflow: 'hidden',
  },
  '.cm-tooltip-autocomplete ul': {
    fontFamily: 'inherit',
    fontSize: '0.9em',
  },
  '.cm-tooltip-autocomplete ul li': {
    padding: '4px 8px !important',
    color: 'var(--wb-text-color)',
  },
  '.cm-tooltip-autocomplete ul li[aria-selected]': {
    backgroundColor: 'var(--wb-accent-color-light) !important',
    color: 'var(--wb-text-color) !important',
  },
  '.cm-completionIcon': {
    display: 'none',
  },
});

/** create the WikiBonsai autocompletion extension */
export function wikiCompletion(getCaudex: CaudexFn, getHeaderFormat: HeaderFormatFn = () => 'html-id'): Extension {
  return [
    autocompletion({
      override: [
        wikilinkCompletion(getCaudex, getHeaderFormat),
        camlKeyCompletion(getCaudex),
      ],
      activateOnTyping: true,
      defaultKeymap: true,
    }),
    // Tooltip positioning: CM's DEFAULT (in-editor, absolute relative to the editor).
    // We deliberately do NOT reparent to document.body with position:'fixed' — a
    // fixed-positioned tooltip flips to `absolute` and lands off-screen whenever an
    // ancestor multiplex pane gets a CSS transform during an app re-render (the
    // caudexRevision-storm reflow), which tore the popup out mid-type. The in-editor
    // tooltip moves with the editor and is immune. CM flips it above/below the cursor
    // to keep it in the editor's viewport, so it isn't clipped by adjacent panes.
    completionTheme,
  ];
}
