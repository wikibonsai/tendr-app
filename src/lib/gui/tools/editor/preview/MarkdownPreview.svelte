<script lang="ts">
  /**
   * The rendered-markdown preview pane — the view counterpart to CodeMirrorEditor. The host
   * (Editor.svelte) owns HTML production (./render) + caching (./cache) and feeds
   * it as `html`; this component owns the display: the {@html} surface, wikilink click/hover,
   * the attrbox fold, and scroll sync with the editor (a 0..1 fraction in shared ViewState).
   */
  import { onDestroy, tick } from 'svelte';
  import { get } from 'svelte/store';
  import type { Readable, Writable } from 'svelte/store';
  import 'katex/dist/katex.min.css';   // math styling for the katex-rendered $...$ / $$...$$
  import { getNavigate, getHover, getTheme } from '$lib/gui/context';
  import { useHost } from '$lib/gui/tools/tool-view-state.svelte';
  import { renderMermaidBlocks } from './mermaid-blocks';
  import { highlightCodeToHtml } from './highlight-code';
  import { activateLink } from '$lib/gui/interact/wikilinks';
  import { useExternalLinks, type ExternalLinks } from '$lib/gui/interact/external-link';
  import { previewLinkRef, type PreviewLinkRef } from '$lib/gui/wikilink';
  import { getViewState, setViewState } from '$lib/gui/tools/tool-state';
  import { createDebounced } from '$lib/gui/reactive/debounced';
  import type { PendingJump } from '$lib/gui/state';
  import { hotkeys, matchesEvent, formatCombo, isRecording } from '$lib/gui/interact/hotkeys';
  import { log } from '$lib/system/logger';
  import PreviewFindBar from './PreviewFindBar.svelte';

  interface Props {
    /** rendered preview HTML — the host owns production (./render) + caching (./cache). */
    html: string;
    /** the file-key `html` reflects — restore waits for this === fileKey so an async render for
     *  the OUTGOING tab can't clobber the incoming tab's scroll. */
    htmlKey: string;
    /** shared per-file scroll key (ViewState) — the same key CodeMirror uses, so edit/view keep position. */
    fileKey: string;
    /** this pane's editor item: a targeted jump (pendingJump) only scrolls the matching
     *  surface, so another pane's preview doesn't take it. */
    itemId: string;
  }
  let { html, htmlKey, fileKey, itemId }: Props = $props();

  const externalLinks: ExternalLinks = useExternalLinks();
  const navigate = getNavigate();
  const pendingJump: Readable<PendingJump | null> = navigate.pendingJump;
  const hover = getHover();
  const theme: Writable<string> = getTheme();
  // the host's tool id picks its per-view hover toggle
  const hoverView: string | undefined = useHost()?.tool.id;

  let previewEl: HTMLDivElement | undefined = $state();
  // restore the attrbox fold per-file (like scroll). Re-reads when the file changes;
  // reads ViewState only (never attrsCollapsed itself), so a user toggle WITHIN a file
  // doesn't re-trigger this and clobber it.
  let attrsCollapsed: boolean = $derived(getViewState(fileKey).attrsCollapsed ?? false);
  const scrollSave = createDebounced(300);
  // the offset our own restore last wrote — lets onScroll tell a programmatic restore (and the
  // browser's scroll-to-0 on an {@html} re-render) apart from a genuine user scroll.
  let lastRestoredTop: number = -1;

  // persist the current 0..1 scroll fraction under a given key. CodeMirror restores from the same
  // key + fraction, so edit/view + tab-switches keep the relative position across content heights.
  function persistScroll(key: string): void {
    if (!previewEl || !key) return;
    const maxScroll: number = previewEl.scrollHeight - previewEl.clientHeight;
    const scrollFraction: number = maxScroll > 0 ? previewEl.scrollTop / maxScroll : 0;
    setViewState(key, { scrollFraction });
  }
  // exported so the host can flush our scroll before unmounting us (leaving preview → edit).
  export function saveScroll(): void {
    persistScroll(fileKey);
  }

  function restoreScroll(): void {
    if (!previewEl) return;
    const frac: number = getViewState(fileKey).scrollFraction || 0;
    const maxScroll: number = previewEl.scrollHeight - previewEl.clientHeight;
    const top: number = frac * maxScroll;
    previewEl.scrollTop = top;
    lastRestoredTop = top;
  }

  // outline / search jump in PREVIEW mode — no CodeMirror view here, so scroll the rendered
  // HTML. Headings carry `data-line` (markdown-it token.map, stamped in markdownit-setup);
  // land on the heading nearest at-or-before the target SOURCE line (the store is a 1-indexed
  // CM line; data-line is 0-indexed). Takes the jump (navigate.takeJump) only when the preview
  // has a heading to land on; with none, the jump stays pending for the CodeMirror editor.
  $effect(() => {
    if (!$pendingJump || !previewEl) return;
    const headings: NodeListOf<HTMLElement> = previewEl.querySelectorAll<HTMLElement>('[data-line]');
    if (headings.length === 0) return;
    const jumpLine: number | null = navigate.takeJump(itemId);
    if (jumpLine === null) return;
    const srcLine: number = jumpLine - 1;
    let best: HTMLElement | null = null;
    let bestLine: number = -1;
    for (const el of headings) {
      const dl: number = Number(el.dataset.line);
      if (!Number.isNaN(dl) && dl <= srcLine && dl > bestLine) { best = el; bestLine = dl; }
    }
    // target above the first heading → land on the first one
    if (!best) best = headings[0];
    // scroll ONLY the preview container (mirrors the CM scroll math). NOT scrollIntoView —
    // that scrolls every scrollable ANCESTOR, shifting the whole editor pane and pushing the
    // toolbars out of view.
    const containerTop: number = previewEl.getBoundingClientRect().top;
    const elTop: number = best.getBoundingClientRect().top;
    const targetScroll: number = previewEl.scrollTop + (elTop - containerTop) - 8;
    previewEl.scrollTo({ top: Math.max(0, targetScroll), behavior: 'smooth' });
  });

  function onScroll(): void {
    // ignore the scroll event our own restoreScroll produced (previewEl.scrollTop already sits at
    // the restored offset) — only a genuine user scroll moves away from it. This also absorbs the
    // browser's reset-to-0 on an {@html} re-render, since restoreScroll re-asserts in the same
    // flush, before the coalesced scroll event is dispatched.
    if (previewEl && Math.abs(previewEl.scrollTop - lastRestoredTop) <= 2) return;
    scrollSave.schedule(saveScroll);
  }

  // On a file change (tab switch while in preview), flush the OUTGOING file's scroll before the
  // {@html} swaps content. $effect.pre runs before the DOM update, so previewEl still shows the
  // old file at its live offset — save it under the key it belongs to. The restore below re-homes
  // the incoming file once its html arrives.
  // seeding the tracker with the initial key IS intended
  // svelte-ignore state_referenced_locally
  let trackedKey: string = fileKey;
  $effect.pre(() => {
    const k: string = fileKey;
    if (k === trackedKey) return;
    persistScroll(trackedKey);
    trackedKey = k;
  });

  // Re-home the scroll every time the html for THIS file is (re)laid out — NOT one-shot: the
  // preview HTML can update again after we mount (async embed loads finishing, a cache warm, a caudex
  // revision), and each {@html} swap resets scrollTop to 0. Gate on htmlKey === fileKey so a stale
  // (outgoing-tab) render can't home the incoming tab. Runs after the DOM commit but before paint,
  // so reading scrollHeight (forces layout) + writing scrollTop lands it with no flicker. A user
  // scroll persists a fresh fraction (via onScroll), so a later re-render homes to where they left off.
  $effect(() => {
    const _html = html;
    if (!previewEl || !html || htmlKey !== fileKey) return;
    restoreScroll();
  });

  // Mermaid: render the <pre class="mermaid"> blocks once the html lands, and again in the new
  // theme after a theme switch (./mermaid-blocks over the SHARED gui/markdown/mermaid.ts
  // pipeline the live editor's diagram widgets ride too). A rerun marks the older run stale.
  $effect(() => {
    const _html = html;
    const _theme: string = $theme;
    if (!previewEl || !html) return;
    let stale: boolean = false;
    void renderMermaidBlocks(previewEl, (): boolean => stale);
    return (): void => {
      stale = true;
    };
  });

  // Code fences with a declared language: highlight once the html lands (lezer parsers
  // load on demand → async, like mermaid). Emits @lezer/highlight tok-* classes, styled
  // by the CSS below → --wb-syntax-* vars (color-synced with the editor). Unknown langs +
  // `mermaid` are skipped; each fence is marked so a re-render only re-highlights fresh DOM.
  async function highlightCodeBlocks(): Promise<void> {
    if (!previewEl) return;
    const blocks: HTMLElement[] = Array.from(
      previewEl.querySelectorAll<HTMLElement>('pre > code[class*="language-"]:not([data-hl])'),
    );
    for (const el of blocks) {
      el.setAttribute('data-hl', '');
      const cls: string | undefined = Array.from(el.classList).find((c) => c.startsWith('language-'));
      const lang: string = cls ? cls.slice('language-'.length) : '';
      if (!lang || lang === 'mermaid') continue;
      const code: string = el.textContent ?? '';
      try {
        const out: string | null = await highlightCodeToHtml(code, lang);
        // safe: highlightCodeToHtml escapes all text via the canonical 5-char escapeHTML
        if (out != null && el.isConnected) el.innerHTML = out;
      } catch { /* unknown lang / parse failure → leave the plain code */ }
    }
  }
  $effect(() => {
    const _html = html;
    if (!previewEl || !html) return;
    void highlightCodeBlocks();
  });

  onDestroy(() => { scrollSave.cancel(); });

  // find in preview: the same hotkey ids as CodeMirror's search panel, scoped (like the panel)
  // to events from inside this pane: the preview itself (focusable, so a click focuses it)
  // or its find bar
  let findOpen: boolean = $state(false);
  let findBar: { focus: () => void; step: (dir: 1 | -1) => void } | undefined = $state();
  let findEl: HTMLDivElement | undefined = $state();

  export function focus(): void {
    previewEl?.focus({ preventScroll: true });
  }

  function closeFind(): void {
    findOpen = false;
    focus();
  }

  async function openFind(): Promise<void> {
    findOpen = true;
    await tick();
    findBar?.focus();
  }

  function handleFindKeydown(event: KeyboardEvent): void {
    if (!previewEl || get(isRecording)) return;
    const target: Node = event.target as Node;
    if (!previewEl.contains(target) && !findEl?.contains(target)) return;
    if (matchesEvent(event, hotkeys.getKey('editor.find')) || matchesEvent(event, hotkeys.getKey('editor.findReplace'))) {
      event.preventDefault();
      event.stopPropagation();
      openFind().catch((e: unknown) => log.scope('preview-find').error('failed to open preview find:', e));
    } else if (!findOpen) {
      return;
    } else if (matchesEvent(event, hotkeys.getKey('editor.closeSearch'))) {
      event.preventDefault();
      event.stopPropagation();
      closeFind();
    } else if (matchesEvent(event, hotkeys.getKey('editor.findNext'))) {
      event.preventDefault();
      findBar?.step(1);
    } else if (matchesEvent(event, hotkeys.getKey('editor.findPrev'))) {
      event.preventDefault();
      findBar?.step(-1);
    }
  }

  // document-level capture, like CodeMirrorEditor's search keys
  $effect(() => {
    document.addEventListener('keydown', handleFindKeydown, true);
    return (): void => document.removeEventListener('keydown', handleFindKeydown, true);
  });

  function handleClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    const link: HTMLElement | null = target.closest('a.wiki, [data-wiki-fname]');
    if (!link) {
      // a plain link never navigates the webview: it leaves through the shell
      if (externalLinks.click(event)) return;
      // ONLY the injected arrow button toggles the attrbox fold — body clicks stay inert.
      // persist the fold per-file (like scroll) so it restores on revisit.
      if (target.closest('.attrbox-toggle')) {
        attrsCollapsed = !attrsCollapsed;
        setViewState(fileKey, { attrsCollapsed });
      }
      return;
    }
    event.preventDefault();
    // data-wiki-fname → data-href (verbatim round-trip) → [[text]] for zombies;
    // ref.header carries the #fragment so a header-level click scrolls to the section.
    const ref: PreviewLinkRef | null = previewLinkRef(link);
    if (ref) {
      // two-anchor contract: only the invalid header anchor carries materialize intent
      const createHeader: boolean = link.classList.contains('header') && link.classList.contains('invalid');
      // single click → current/refocus; double-click or Cmd/Ctrl-click → new tab
      activateLink(event, ref.filename, (newTab) => navigate.openByFilename(ref.filename, { newTab, header: ref.header, createHeader }));
    }
  }

  // hover previews for RENDERED wikilinks — delegated (mouseover/out bubble; enter/leave don't),
  // same shared hover service as the CM editor's wikilinks.
  function handleMouseOver(event: MouseEvent): void {
    const link: HTMLElement | null = (event.target as HTMLElement).closest('a.wiki, [data-wiki-fname]');
    if (!link) return;
    const ref: PreviewLinkRef | null = previewLinkRef(link);
    if (ref) hover.show(ref.filename, event.clientX, event.clientY, hoverView, ref.header);
  }
  function handleMouseOut(event: MouseEvent): void {
    const link: HTMLElement | null = (event.target as HTMLElement).closest('a.wiki, [data-wiki-fname]');
    if (link) hover.hide();
  }
</script>

{#if findOpen && previewEl}
  <div bind:this={findEl}>
    <PreviewFindBar bind:this={findBar} root={previewEl}
      nextLabel={formatCombo(hotkeys.getKey('editor.findNext'))}
      prevLabel={formatCombo(hotkeys.getKey('editor.findPrev'))}
      onclose={closeFind} />
  </div>
{/if}
<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<!-- svelte-ignore a11y_mouse_events_have_key_events -->
<div class="preview-content rendered-md attrbox-collapsible" class:attrs-collapsed={attrsCollapsed}
  bind:this={previewEl}
  tabindex="-1"
  onscroll={onScroll}
  onclick={handleClick}
  onmouseover={handleMouseOver}
  onmouseout={handleMouseOut}>
  <!-- note-derived html: sanitized upstream — renderPreviewHtml (render.ts safeRender) DOMPurifies its return -->
  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
  {@html html}
</div>

<style>
  .preview-content:focus {
    outline: none;
  }
  .preview-content {
    flex: 1;
    overflow-y: auto;
    padding: 2rem 3rem;
    padding-bottom: 50vh;
    color: var(--wb-text-color);
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    font-size: 15px;
    line-height: 1.7;
    container-type: inline-size;
  }

  /* h1-h6/p/inline/list/blockquote/code/pre typography = the shared
     .rendered-md sheet (gui/styles/rendered-md.css) — this pane is its
     "desktop" base; narrow panes get the compact @container override. */

  /* fenced-code syntax highlighting (highlight-code.ts → @lezer/highlight tok-* classes).
     Mapped to the SAME --wb-syntax-* vars wbHighlightStyle uses, so preview + editor code
     colors track one source. */
  .preview-content :global(pre code .tok-keyword),
  .preview-content :global(pre code .tok-modifier),
  .preview-content :global(pre code .tok-controlKeyword),
  .preview-content :global(pre code .tok-operatorKeyword) { color: var(--wb-syntax-caml-key); }
  .preview-content :global(pre code .tok-string),
  .preview-content :global(pre code .tok-string2),
  .preview-content :global(pre code .tok-regexp) { color: var(--wb-syntax-caml-val); }
  .preview-content :global(pre code .tok-number),
  .preview-content :global(pre code .tok-bool),
  .preview-content :global(pre code .tok-atom),
  .preview-content :global(pre code .tok-literal) { color: var(--wb-syntax-wiki); }
  .preview-content :global(pre code .tok-typeName),
  .preview-content :global(pre code .tok-className),
  .preview-content :global(pre code .tok-namespace) { color: var(--wb-syntax-heading); }
  .preview-content :global(pre code .tok-propertyName),
  .preview-content :global(pre code .tok-variableName) { color: var(--wb-text-color); }
  .preview-content :global(pre code .tok-comment),
  .preview-content :global(pre code .tok-lineComment),
  .preview-content :global(pre code .tok-blockComment),
  .preview-content :global(pre code .tok-meta) { color: var(--wb-accent-text-color); font-style: italic; }
  .preview-content :global(pre code .tok-operator),
  .preview-content :global(pre code .tok-punctuation) { color: var(--wb-accent-text-color); }
  .preview-content :global(pre code .tok-link),
  .preview-content :global(pre code .tok-url) { color: var(--wb-syntax-url); text-decoration: underline; }
  .preview-content :global(pre code .tok-strong) { font-weight: 600; }
  .preview-content :global(pre code .tok-emphasis) { font-style: italic; }
  .preview-content :global(pre code .tok-invalid) { color: var(--wb-syntax-strike, #e5534b); }

  /* tables — bordered cells, a recessed header row + zebra striping (same
     code-surface tint as pre/code, kept in sync); block+scroll so a wide table
     doesn't force the whole pane to overflow. */
  .preview-content :global(table) {
    border-collapse: collapse;
    display: block;
    width: max-content;
    max-width: 100%;
    overflow-x: auto;
    margin: 0.8em 0;
    font-size: 0.95em;
  }
  .preview-content :global(th),
  .preview-content :global(td) {
    border: 1px solid var(--wb-accent-color-light);
    padding: 5px 10px;
    text-align: left;
  }
  .preview-content :global(th) {
    background-color: color-mix(in srgb, var(--wb-editor-content-bg) 88%, black 12%);
    font-weight: 600;
  }
  .preview-content :global(tbody tr:nth-child(even) td) {
    background-color: color-mix(in srgb, var(--wb-editor-content-bg) 96%, black 4%);
  }

  /* fallbackRender's wikilinks are SPANs with the canonical `wiki link` tokens
     (anchors from markdown-it are owned by the canonical wikiref.css) */
  .preview-content :global(span.wiki.link) {
    color: var(--wb-syntax-wiki);
    cursor: pointer;
  }

  /* regular markdown links only — wiki anchors (a.wiki*) are owned by the canonical
     wikiref.css (green when valid, grey when zombie). A bare `a` here ties
     a.wiki.invalid on specificity and greened zombies via --wb-link-color (#01946a). */
  .preview-content :global(a:not(.wiki)) {
    color: var(--wb-link-color);
    text-decoration: underline;
  }

  /* wikilink / embed link styles are canonical — see @wikibonsai/hue-styles/contract/wikiref.css */

  /* in-app override: zombie wiki links are clickable-to-create → pointer, not the
     canonical `help` cursor (SSGs leave `help` as the broken-link affordance). */
  .preview-content :global(a.wiki.invalid) {
    cursor: pointer;
  }

  /* WikiBonsai: CAML attrbox — box only; internals live in @wikibonsai/hue-styles/contract/attrbox.css */
  .preview-content :global(aside.attrbox) {
    --attrbox-key-width: 100px;
    /* themed border token — visible on both light and dark (was --wb-accent-color-dark,
       which is invisible on the dark theme); matches the SSG attrbox + embed borders */
    border: 1px double var(--wb-syntax-bracket);
    color: var(--wb-accent-text-color);
    border-radius: 25px;
    margin: 0.5em;
    padding: 0.75em 1em;
    float: right;
    max-width: 40%;
    clear: right;
  }

  /* attrbox: stack vertically on narrow views */
  @container (max-width: 500px) {
    .preview-content :global(aside.attrbox) {
      float: none;
      max-width: 100%;
      margin: 0.5em 0;
    }
  }
  @media (max-width: 600px) {
    .preview-content :global(aside.attrbox) {
      float: none;
      max-width: 100%;
      margin: 0.5em 0;
    }
  }
  /* attrbox internals (dl / attr-item / dt / dd / value colors) live in
     @wikibonsai/hue-styles/contract/attrbox.css — shared with hover previews. */

  /* wikiembeds (note + media) = the canonical contract (wikiref.css) — the
     app's former overrides were RULED canonical 2026-09-19 and percolated in */

  /* ==highlight== (markdown-it-mark) */
  .preview-content :global(mark) {
    background-color: var(--wb-syntax-highlight);
    color: inherit;
    padding: 0 2px;
    border-radius: 2px;
  }

  /* callouts + CriticMarkup = the shared rendered-md.css block (grouped with
     the live editor's widgets; --callout-* tokens defined there) */

  /* mermaid diagrams — the fenced source until the pipeline renders it into an SVG (then centered) */
  .preview-content :global(pre.mermaid) {
    background: none;
    padding: 0.5em 0;
    text-align: center;
    line-height: normal;
  }
</style>
