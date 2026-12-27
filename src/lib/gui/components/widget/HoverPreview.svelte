<script lang='ts'>
  import { setContext } from 'svelte';

import { getNavigate } from '$lib/gui/context';
import { newTabForClick } from '$lib/gui/interact/wikilinks';
import { previewLinkRef } from '$lib/gui/wikilink';
import { renderPreviewHtml, type PreviewDeps } from '$lib/gui/tools/editor/preview/render';
import { log } from '$lib/system/logger';
import { clampToViewport } from '$lib/gui/interact/popover-position';
import { twine } from '@wikibonsai/synth-core';
import { IN_HOVER_PREVIEW } from '$lib/gui/interact/hover';
import { useExternalLinks, type ExternalLinks } from '$lib/gui/interact/external-link';
import SmartLink from '$lib/gui/components/element/WikiLink.svelte';

  // mark this subtree as living inside a hover preview so nested wikilinks
  // (the ancestor/children bars) don't spawn their own previews recursively
  setContext(IN_HOVER_PREVIEW, true);

  const hlog = log.scope('hover');
  const navigate = getNavigate();
  const externalLinks: ExternalLinks = useExternalLinks();

  interface Props {
    visible?: boolean;
    x?: number;
    y?: number;
    filename?: string;
    content?: string;
    /** a `#header` fragment to scroll the card body to (header-level hover). */
    headerAnchor?: string | null;
    ancestors?: string[];
    children?: string[];
    /** filename → display label (title vs filename, per the global setting). Defaults to
     *  identity (raw filename) so callers/tests without it render filenames unchanged. */
    displayName?: (fname: string) => string;
    /** the preview pane's render deps: the card body renders exactly like the preview. */
    renderDeps: PreviewDeps;
    onmouseenter?: () => void;
    onmouseleave?: () => void;
  }

  let {
    visible = false,
    x = 0,
    y = 0,
    filename = '',
    content = '',
    headerAnchor = null,
    ancestors = [],
    children = [],
    displayName = (f: string): string => f,
    renderDeps,
    onmouseenter,
    onmouseleave,
  }: Props = $props();

  let ancestorsEl: HTMLDivElement | undefined = $state();
  let childrenEl: HTMLDivElement | undefined = $state();
  let previewBodyEl: HTMLElement | undefined = $state();
  let ancestorOverflowLeft: boolean = $state(false);
  let ancestorOverflowRight: boolean = $state(false);
  let childrenOverflowLeft: boolean = $state(false);
  let childrenOverflowRight: boolean = $state(false);

  function updateAncestorOverflow(): void {
    if (!ancestorsEl) return;
    ancestorOverflowLeft = ancestorsEl.scrollLeft > 0;
    ancestorOverflowRight = ancestorsEl.scrollLeft + ancestorsEl.clientWidth < ancestorsEl.scrollWidth - 1;
  }

  function updateChildrenOverflow(): void {
    if (!childrenEl) return;
    childrenOverflowLeft = childrenEl.scrollLeft > 0;
    childrenOverflowRight = childrenEl.scrollLeft + childrenEl.clientWidth < childrenEl.scrollWidth - 1;
  }

  let previewHtml: string = $state('');
  // the attrbox starts folded in the hover card — the note body reads first; the
  // injected .attrbox-toggle arrow expands it (collapse styling: contract/attrbox.css).
  let attrsCollapsed: boolean = $state(true);

  // render the note body via the preview pane's pipeline (tools/editor/preview/render).
  // NOTE: metadata is content — the
  // preview keeps the note's attrbox (incl. title) so metadata-only notes preview their
  // attributes rather than rendering blank. Guard against a stale async render landing
  // after a newer one.
  $effect(() => {
    // re-render on content change AND on a link-display toggle: `displayName` is a fresh
    // ref per mode (see HoverHost), and the body's inline links resolve through the same
    // mode via markdown-it's resolver — so touching it here keeps the body in sync with the bars.
    void displayName;
    if (!content) { previewHtml = ''; return; }
    let cancelled = false;
    Promise.resolve(renderPreviewHtml(content, renderDeps))
      .then((h: string) => { if (!cancelled) previewHtml = h; })
      .catch((e: unknown) => hlog.error(`hover card for '${filename}' failed to render:`, e));
    return () => { cancelled = true; };
  });

  // header-level hover ([[note#header]]) scrolls the card body to that section, matching
  // headings by slugified text; re-runs once the rendered body (previewHtml) lands in the DOM.
  $effect(() => {
    const html = previewHtml;
    if (!headerAnchor || !previewBodyEl || !html) return;
    const want: string = twine.slugify(headerAnchor);
    if (!want) return;
    for (const h of previewBodyEl.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
      if (twine.slugify(h.textContent ?? '') === want) { h.scrollIntoView({ block: 'start' }); break; }
    }
  });

  function handleBodyClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    // the fold arrow toggles either way; while folded, a click ANYWHERE in the box
    // expands it (the whole strip is the control). expanded, only the arrow folds it,
    // so attr-value clicks below stay live.
    if (target.closest('.attrbox-toggle')) { attrsCollapsed = !attrsCollapsed; return; }
    if (attrsCollapsed && target.closest('aside.attrbox')) { attrsCollapsed = false; return; }
    // canonical wikirefs classes are SPACE-separated (`wiki link`, `wiki embed`) —
    // the old hyphenated `.wiki-link`/`.wiki-embed` here matched nothing rendered.
    const link = target.closest('a.wiki, [data-wiki-fname]');
    // a plain link never navigates the webview: it leaves through the shell
    if (!link) { externalLinks.click(event); return; }
    // wiki anchors must never fall through to webview/router navigation
    event.preventDefault();
    const ref = previewLinkRef(link);
    if (ref) {
      event.stopPropagation();
      const newTab = newTabForClick(event);
      // two-anchor contract: only the invalid header anchor carries materialize intent
      const createHeader = link.classList.contains('header') && link.classList.contains('invalid');
      navigate.openByFilename(ref.filename, { newTab, header: ref.header, createHeader });
    }
  }

  // auto-scroll ancestors to the right so filename is visible
  $effect(() => {
    if (visible && ancestorsEl) {
      requestAnimationFrame(() => {
        if (ancestorsEl) {
          ancestorsEl.scrollLeft = ancestorsEl.scrollWidth;
          updateAncestorOverflow();
        }
      });
    }
  });

  // check children overflow on mount
  $effect(() => {
    if (visible && childrenEl) {
      requestAnimationFrame(() => updateChildrenOverflow());
    }
  });

  // position the preview near cursor, flipping if near viewport edge
  let style = $derived.by(() => {
    const pos = clampToViewport(x, y, 350, 300, 12);
    return `left: ${pos.left}px; top: ${pos.top}px;`;
  });
</script>

{#if visible && filename}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="hover-preview" {style}
    onmouseenter={onmouseenter}
    onmouseleave={onmouseleave}
  >
    <div class="bar-container">
      {#if ancestorOverflowLeft}<span class="overflow-dot left">…</span>{/if}
      {#if ancestors.length > 0}
        <div class="preview-ancestors" bind:this={ancestorsEl} onscroll={updateAncestorOverflow}>
          {#each ancestors as ancestor, i (ancestor)}
            {#if i > 0}<span class="sep">&gt;</span>{/if}
            <SmartLink filename={ancestor}><span class="ancestor">{displayName(ancestor)}</span></SmartLink>
          {/each}
          <span class="sep">&gt;</span>
          <span class="current">{displayName(filename)}</span>
        </div>
      {:else}
        <div class="preview-ancestors">
          <span class="current">{displayName(filename)}</span>
        </div>
      {/if}
      {#if ancestorOverflowRight}<span class="overflow-dot right">…</span>{/if}
    </div>

    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="preview-body rendered-md attrbox-collapsible" class:attrs-collapsed={attrsCollapsed} bind:this={previewBodyEl} onclick={handleBodyClick}>
      {#if previewHtml}
        <!-- note-derived html: sanitized upstream — renderPreviewHtml (tools/editor/preview/render.ts) DOMPurifies its return -->
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        {@html previewHtml}
      {:else}
        <p class="empty">No content</p>
      {/if}
    </div>

    {#if children.length > 0}
      <div class="bar-container">
        {#if childrenOverflowLeft}<span class="overflow-dot left">…</span>{/if}
        <div class="preview-children" bind:this={childrenEl} onscroll={updateChildrenOverflow}>
          {#each children as child, i (child)}
            {#if i > 0}<span class="sep">•</span>{/if}
            <SmartLink filename={child}><span class="child">{displayName(child)}</span></SmartLink>
          {/each}
        </div>
        {#if childrenOverflowRight}<span class="overflow-dot right">…</span>{/if}
      </div>
    {/if}
  </div>
{/if}

<style>
  .hover-preview {
    position: fixed;
    z-index: var(--z-popover);
    width: 350px;
    height: 300px;
    max-width: 90vw;
    max-height: 50vh;
    background-color: var(--wb-background-color);
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 8px;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25);
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  .bar-container {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    background-color: rgba(129, 199, 132, 0.08);
    overflow: hidden;
  }

  .bar-container:first-child {
    border-bottom: 1px solid var(--wb-accent-color-light);
  }

  .bar-container:last-child {
    border-top: 1px solid var(--wb-accent-color-light);
  }

  .overflow-dot {
    font-size: 0.8em;
    color: var(--wb-accent-text-color);
    padding: 0 3px;
    opacity: 0.6;
    flex-shrink: 0;
  }

  .preview-ancestors {
    display: flex;
    align-items: center;
    padding: 7px 10px;
    font-size: 0.8em;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    white-space: nowrap;
    flex: 1;
    min-width: 0;
  }

  .preview-ancestors::-webkit-scrollbar {
    display: none;
  }

  .ancestor {
    color: var(--wb-accent-text-color);
    cursor: pointer;
    pointer-events: auto;
  }

  .ancestor:hover {
    color: var(--wb-syntax-wiki);
  }

  .current {
    color: var(--wb-text-color);
    font-weight: 600;
  }

  .preview-ancestors .sep {
    color: var(--wb-accent-text-color);
    margin: 0 4px;
    opacity: 0.5;
  }

  .preview-body {
    padding: 6px 10px;
    overflow-y: auto;
    overflow-x: auto;
    color: var(--wb-text-color);
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    font-size: 12px;
    line-height: 1.6;
    flex: 1;
    min-height: 0;
    /* the shared .rendered-md sheet resolves its compact type by container
       width — at 350px this card always reads "mobile" */
    container-type: inline-size;
  }

  /* markdown element typography = the shared .rendered-md sheet
     (gui/styles/rendered-md.css), compact via @container */

  /* clickability only — wiki-link color + underline are canonical (wikiref.css).
     Do NOT set color/decoration here: a broad `a` rule ties a.wiki.invalid on
     specificity and (injected later) overrode zombie grey → green. cursor:pointer
     is intentional (zombies are clickable-to-create in the app; overrides help). */
  .preview-body :global(a) {
    cursor: pointer;
    pointer-events: auto;
  }

  .preview-body :global(a:hover) {
    text-decoration: underline;
  }

  /* canonical space-separated tokens (`wiki embed`) — the old hyphenated
     `.wiki-embed` selector matched nothing markdown-it-wikirefs renders */
  .preview-body :global(a.wiki.embed) {
    display: block;
    color: var(--wb-syntax-wiki);
    font-style: italic;
    padding: 3px 6px;
    margin: 0.3em 0;
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 4px;
    pointer-events: auto;
    cursor: pointer;
  }

  .preview-body :global(a.wiki.embed:hover) {
    background-color: var(--wb-accent-color-light);
  }

  /* WikiBonsai: wiki links — color/underline/invalid are canonical (wikiref.css);
     this only restores pointer-events (the popup disables them on its container). */
  .preview-body :global(a.wiki) {
    pointer-events: auto;
  }

  /* WikiBonsai: CAML attrbox — box only; internals in @wikibonsai/hue-styles/contract/attrbox.css */
  .preview-body :global(aside.attrbox) {
    --attrbox-key-width: 80px;
    /* themed border token — visible on dark (was --wb-accent-color-dark) */
    border: 1px double var(--wb-syntax-bracket);
    color: var(--wb-accent-text-color);
    border-radius: 12px;
    margin: 0.3em;
    padding: 0.5em 0.8em;
    font-size: 0.85em;
  }

  /* WikiBonsai: wikiembeds from markdown-it-wikirefs */
  .preview-body :global(.embed-wrapper) {
    display: block; /* note-embed wrapper is a block <article>; styled as a card */
    /* themed border token — visible on both light and dark (was --wb-accent-color-dark) */
    border: 1px solid var(--wb-syntax-bracket);
    border-radius: 4px;
    padding: 4px 10px 8px;
    margin: 0.3em 0;
    overflow: hidden;
  }
  .preview-body :global(.embed-title) {
    font-size: 0.9em;
    font-weight: 700;
    text-align: center;
    border-bottom: 1px solid var(--wb-accent-color-light);
    margin-bottom: 4px;
    padding-bottom: 3px;
  }
  .preview-body :global(.embed-title a) {
    color: var(--wb-syntax-wiki);
    text-decoration: none;
    pointer-events: auto;
  }
  .preview-body :global(.embed-content) {
    max-height: 150px;
    overflow-y: auto;
  }

  .empty {
    color: var(--wb-accent-text-color);
    font-style: italic;
    margin: 0;
  }

  .preview-children {
    display: flex;
    align-items: center;
    padding: 7px 10px;
    font-size: 0.8em;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    white-space: nowrap;
    flex: 1;
    min-width: 0;
  }

  .preview-children::-webkit-scrollbar {
    display: none;
  }

  .child {
    color: var(--wb-accent-text-color);
    cursor: pointer;
    pointer-events: auto;
  }

  .child:hover {
    color: var(--wb-syntax-wiki);
  }

  .preview-children .sep {
    color: var(--wb-accent-text-color);
    margin: 0 5px;
    opacity: 0.4;
  }
</style>
