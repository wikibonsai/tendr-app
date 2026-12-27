/**
 * wikilink pointer interactions for the editor — hit-testing plus the click /
 * hover / context-menu / mouseout DOM handlers, extracted from CodeMirrorEditor
 * so the component keeps only wiring. The context-menu target classification is a
 * pure function (testable off-DOM); the handlers are a factory over injected
 * callbacks (navigate / hover / context-action) so they read the live props
 */
import type { DOMEventHandlers, EditorView } from '@codemirror/view';
import { newTabForClick } from '$lib/gui/interact/wikilinks';
import { headingAtLine } from '$lib/gui/state/editor-jump';

/**
 * [[file]] | [[file#header]] | [[file|alias]] | ![[embed]] — group 2 is the file,
 * group 3 the (optional) #header fragment, group 4 the alias.
 * `g` so a single instance can scan a whole document; callers reset lastIndex
 */
export const WIKILINK_CLICK_RE = /(?:!)?(\[\[)([^\]|#]+)(?:#([^\]|]*))?((?:\|)[^\]]+)?(\]\])/g;

/**
 * a resolved wikilink target: the verbatim filename + the `#header` fragment (sans
 * `#`), or null when there is no fragment
 */
export interface WikilinkRef {
  filename: string;
  header: string | null;
}

/**
 * the wikilink whose source span contains `pos` (filename + optional header), or
 * null if `pos` is outside every wikilink. Span membership is INCLUSIVE of both
 * brackets. Values are verbatim (no trim); the alias is dropped, the leading `!`
 * of an embed is part of the span but not the name
 */
export function wikilinkRefAt(doc: string, pos: number): WikilinkRef | null {
  WIKILINK_CLICK_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = WIKILINK_CLICK_RE.exec(doc)) !== null) {
    const start: number = match.index;
    const end: number = start + match[0].length;
    if (pos >= start && pos <= end) {
      return match[2] ? { filename: match[2], header: match[3] || null } : null;
    }
  }
  return null;
}

/**
 * the target filename of the wikilink whose span contains `pos` (header/alias
 * dropped), or null. Thin wrapper over wikilinkRefAt for filename-only callers
 */
export function wikilinkTargetAt(doc: string, pos: number): string | null {
  return wikilinkRefAt(doc, pos)?.filename ?? null;
}

// types

/** a right-click target the editor surfaces to the host's context menu */
export interface EditorContextAction {
  type: 'wikilink' | 'header' | 'caml-key' | 'yaml-key';
  text: string;
  /** for header renames, the filename the header belongs to */
  filename?: string;
  x: number;
  y: number;
}

export interface HoverDetail {
  filename: string;
  /** optional `#header` fragment (sans `#`) — a header-level hover scrolls the preview */
  header?: string | null;
  x: number;
  y: number;
}

/**
 * callbacks the pointer handlers fire — thin wrappers over the component's live
 * props / navigate, so the once-built handlers still see current values
 */
export interface WikilinkPointerDeps {
  openByFilename: (filename: string, opts: { newTab: boolean; header?: string | null; createHeader?: boolean }) => void;
  onhover?: (detail: HoverDetail | null) => void;
  oncontextaction?: (action: EditorContextAction) => void;
  /**
   * the editing doc's own bare filename (no ext) — the owning file of a right-clicked
   * `# heading` line, so a heading rename scopes to this note's refs
   */
  getFilename?: () => string;
}

// pure classify

/**
 * the wiki DOM classes a click / hover treats as a followable target. the `#header`
 * FRAGMENT span is a SIBLING of the target span, so it must be a click target itself —
 * it's the natural click-point of a header-level (zombie) link
 */
const WIKI_TARGET_SELECTORS = '.cm-wikilink-target, .cm-wikilink-label, .cm-wikiembed, .cm-wikilink-header';
const HOVER_SELECTORS = '.cm-wikilink-target, .cm-wikilink-label, .cm-wikiembed, .cm-wikilink-header';
const MOUSEOUT_SELECTORS = '.cm-wikilink-target, .cm-wikiembed, .cm-wikilink-header';

/**
 * classify a right-click target into the context action the host menu expects, or
 * null when the target is not an actionable ref token. Checked in priority order:
 * wikilink target → header fragment → caml key → yaml key. `resolveHeaderFilename`
 * supplies the owning filename for a header (needs the doc position, so it's a
 * thunk the caller resolves from the view). Pure w.r.t. the passed element
 */
export function classifyContextTarget(
  target: HTMLElement,
  x: number,
  y: number,
  resolveHeaderFilename: () => string,
): EditorContextAction | null {
  const wikiEl: HTMLElement | null = target.closest('.cm-wikilink-target');
  if (wikiEl) {
    const text: string = wikiEl.textContent?.trim() || '';
    if (text) return { type: 'wikilink', text, x, y };
  }

  const headerEl: HTMLElement | null = target.closest('.cm-wikilink-header');
  if (headerEl) {
    const rawText: string = headerEl.textContent?.trim() || '';
    const headerText: string = rawText.startsWith('#') ? rawText.slice(1) : rawText;
    if (headerText) return { type: 'header', text: headerText, filename: resolveHeaderFilename(), x, y };
  }

  const camlEl: HTMLElement | null = target.closest('.cm-caml-key');
  if (camlEl) {
    const text: string = camlEl.textContent?.trim() || '';
    if (text) return { type: 'caml-key', text, x, y };
  }

  const yamlEl: HTMLElement | null = target.closest('.cm-yaml-key');
  if (yamlEl) {
    const text: string = yamlEl.textContent?.trim() || '';
    if (text) return { type: 'yaml-key', text, x, y };
  }

  return null;
}

// handler factory

export interface WikilinkPointerHandlers {
  /** CM domEventHandlers: click-to-follow, hover-preview, context-menu, hover-dismiss */
  domHandlers: DOMEventHandlers<unknown>;
  /**
   * capture-phase mousedown for table-cell wikilinks (widget DOM the bubble-phase
   * click never sees) — the caller adds/removes it on view.dom directly
   */
  handleTableWikilinkPress: (event: MouseEvent) => void;
}

/** the owning filename for a header at the pointer, from the doc hit-test */
function headerFilenameAt(view: EditorView, event: MouseEvent): string {
  const pos: number = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? -1;
  return pos >= 0 ? (wikilinkTargetAt(view.state.doc.toString(), pos) ?? '') : '';
}

/**
 * the actual `# heading` line under the pointer as a rename target, or null. The
 * right-click analogue of renaming a wikilink filename: the header's owning file is the
 * doc being edited (`filename`). Via headingAtLine (twine.getHeaders) — fence / setext /
 * indent aware, so a `#` inside a code fence is NOT a heading
 */
function headingActionAt(view: EditorView, event: MouseEvent, filename: string): EditorContextAction | null {
  const pos: number = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? -1;
  if (pos < 0) return null;
  const line0: number = view.state.doc.lineAt(pos).number - 1;   // getHeaders lines are 0-indexed
  const hit = headingAtLine(view.state.doc.toString(), line0);
  if (!hit || !hit.text) return null;
  return { type: 'header', text: hit.text, filename, x: event.clientX, y: event.clientY };
}

/**
 * correct a wikilink / header-fragment action's TEXT from the DOCUMENT source (reliable),
 * not the DOM span — which can be partial or wrong under title-display, live-preview
 * concealment, or multi-span syntax highlighting (a multi-word `#header` splits across
 * spans, so `.textContent` of the clicked one is just one word). Click + hover already
 * read the doc via wikilinkRefAt; the context menu now matches so a rename always carries
 * the full, verbatim name
 */
function refineWikiAction(action: EditorContextAction, view: EditorView, event: MouseEvent): EditorContextAction {
  if (action.type !== 'header' && action.type !== 'wikilink') return action;
  const pos: number = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? -1;
  if (pos < 0) return action;
  const ref: WikilinkRef | null = wikilinkRefAt(view.state.doc.toString(), pos);
  if (!ref) return action;
  if (action.type === 'header') {
    return ref.header ? { ...action, text: ref.header, filename: ref.filename } : action;
  }
  return { ...action, text: ref.filename };  // rename by the real filename, not the displayed label
}

export function createWikilinkPointerHandlers(deps: WikilinkPointerDeps): WikilinkPointerHandlers {
  const { openByFilename, onhover, oncontextaction, getFilename } = deps;

  const domHandlers: DOMEventHandlers<unknown> = {
    click(event: MouseEvent, view: EditorView): boolean {
      const target = event.target as HTMLElement;
      // (table-cell wikilinks are handled by the CAPTURE-phase handler below —
      //  bubble phase never sees them)
      if (!target.closest(WIKI_TARGET_SELECTORS)) return false;
      const pos: number = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? -1;
      if (pos < 0) return false;
      const ref: WikilinkRef | null = wikilinkRefAt(view.state.doc.toString(), pos);
      if (ref) {
        const newTab: boolean = newTabForClick(event);
        onhover?.(null); // dismiss preview on click
        // split-click: only a click ON the fragment span carries materialize intent —
        // a filename/alias click opens (+ scrolls when the heading exists), never appends
        const createHeader: boolean = !!target.closest('.cm-wikilink-header');
        openByFilename(ref.filename, { newTab, header: ref.header, createHeader });
        event.preventDefault();
        return true;
      }
      return false;
    },
    mouseover(event: MouseEvent, view: EditorView): boolean {
      const target = event.target as HTMLElement;
      // table-cell wikilinks: preview via the data attr (no doc position)
      const cellLink: HTMLElement | null = target.closest('[data-wiki-fname]');
      if (cellLink) {
        const fname: string = cellLink.dataset.wikiFname ?? '';
        if (fname) onhover?.({ filename: fname, x: event.clientX, y: event.clientY });
        return false;
      }
      if (!target.closest(HOVER_SELECTORS)) return false;
      const pos: number = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? -1;
      if (pos < 0) return false;
      const ref: WikilinkRef | null = wikilinkRefAt(view.state.doc.toString(), pos);
      if (ref) {
        onhover?.({ filename: ref.filename, header: ref.header, x: event.clientX, y: event.clientY });
      }
      return false;
    },
    contextmenu(event: MouseEvent, view: EditorView): boolean {
      onhover?.(null); // a right-click dismisses any open hover preview straight away
      if (!oncontextaction) return false;
      const target = event.target as HTMLElement;
      // a wiki token (link / header fragment / attr key) first; else fall back to an
      // actual `# heading` line (rename the header the cursor is on)
      const classified: EditorContextAction | null = classifyContextTarget(
        target, event.clientX, event.clientY, () => headerFilenameAt(view, event),
      );
      const action: EditorContextAction | null = classified
                                               ? refineWikiAction(classified, view, event)   // full text from the doc, not the DOM span
                                               : headingActionAt(view, event, getFilename?.() ?? '');
      if (action) {
        event.preventDefault();
        oncontextaction(action);
        return true;
      }
      return false;
    },
    mouseout(event: MouseEvent): boolean {
      const target = event.target as HTMLElement;
      const related = event.relatedTarget as HTMLElement | null;
      // only dismiss if leaving a wiki element and not entering another
      if (target.closest(MOUSEOUT_SELECTORS)) {
        if (!related?.closest(MOUSEOUT_SELECTORS)) {
          onhover?.(null);
        }
      }
      return false;
    },
  };

  function handleTableWikilinkPress(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    const cellLink: HTMLElement | null = target.closest('[data-wiki-fname]');
    if (!cellLink) return;
    const fname: string = cellLink.dataset.wikiFname ?? '';
    if (!fname) return;
    event.preventDefault();
    event.stopPropagation();
    onhover?.(null);
    openByFilename(fname, { newTab: newTabForClick(event) });
  }

  return { domHandlers, handleTableWikilinkPress };
}
