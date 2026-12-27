/**
 * DOM manipulation for the CodeMirror search panel.
 *
 * Styles the built-in CM6 search panel with custom toggle buttons,
 * icon labels, and tooltips. Uses imperative DOM because CM6's
 * search panel doesn't expose a Svelte-friendly API
 */

import { openSearchPanel, closeSearchPanel, findNext, findPrevious } from '@codemirror/search';
import type { EditorView } from '@codemirror/view';

export interface SearchKeyContext {
  getView: () => EditorView | null;
  getContainer: () => HTMLElement | undefined;
  isRecording: () => boolean;
  matchesEvent: (event: KeyboardEvent, combo: string) => boolean;
  getKey: (id: string) => string;
  formatCombo: (key: string) => string;
  /**
   * true while an autocomplete popup is open — Escape must close it (CM's
   * completion keymap) before it closes the search panel, so this handler
   * yields the key when a completion is active
   */
  isCompletionActive: () => boolean;
}

/** handle search-related keyboard shortcuts (find, replace, next, prev, close) */
export function handleSearchKeydown(event: KeyboardEvent, ctx: SearchKeyContext): void {
  const view = ctx.getView();
  const container = ctx.getContainer();
  if (!view || !container || ctx.isRecording()) return;

  const target = event.target as HTMLElement;
  if (!container.contains(target)) return;

  const findKey = ctx.getKey('editor.find');
  const replaceKey = ctx.getKey('editor.findReplace');
  const closeKey = ctx.getKey('editor.closeSearch');
  const nextKey = ctx.getKey('editor.findNext');
  const prevKey = ctx.getKey('editor.findPrev');

  if (ctx.matchesEvent(event, findKey)) {
    event.preventDefault();
    event.stopPropagation();
    openSearchPanel(view);
    toggleReplaceRow(view, false);
    requestAnimationFrame(() => {
      const v = ctx.getView();
      if (!v) return;
      styleSearchButtons(v, ctx.formatCombo, ctx.getKey);
      styleSearchOptions(v);
      const findInput = v.dom.querySelector('.cm-search .cm-textfield') as HTMLInputElement;
      findInput?.focus();
    });
  } else if (ctx.matchesEvent(event, replaceKey)) {
    event.preventDefault();
    event.stopPropagation();
    openSearchPanel(view);
    toggleReplaceRow(view, true);
    requestAnimationFrame(() => {
      const v = ctx.getView();
      if (!v) return;
      styleSearchButtons(v, ctx.formatCombo, ctx.getKey);
      styleSearchOptions(v);
    });
  } else if (ctx.matchesEvent(event, closeKey)) {
    // a completion popup owns Escape first — let CM close it (don't steal the
    // key at capture phase, or the dropdown can never be dismissed)
    if (ctx.isCompletionActive()) return;
    event.preventDefault();
    event.stopPropagation();
    closeSearchPanel(view);
    view.focus();
  } else if (ctx.matchesEvent(event, nextKey)) {
    event.preventDefault();
    findNext(view);
  } else if (ctx.matchesEvent(event, prevKey)) {
    event.preventDefault();
    findPrevious(view);
  }
}

/** replace checkbox labels with inline toggle buttons inside the search input */
export function styleSearchOptions(v: EditorView): void {
  const searchField = v.dom.querySelector('.cm-search .cm-textfield:first-of-type') as HTMLElement | null;
  if (!searchField || searchField.dataset.optionsStyled) return;
  searchField.dataset.optionsStyled = '1';

  // CM ships its fields with name="search" and NO autocomplete attr — WebKit
  // offers autofill/history over the find box. Kill it on both fields.
  for (const field of v.dom.querySelectorAll('.cm-search .cm-textfield')) {
    field.setAttribute('autocomplete', 'off');
    field.setAttribute('autocorrect', 'off');
    field.setAttribute('autocapitalize', 'off');
    field.setAttribute('spellcheck', 'false');
  }

  const wrapper = document.createElement('div');
  // the input's .6em right margin (CM's `.cm-search input` rule) moves OUT to
  // the wrapper — left on the input it widens the wrapper past the input's
  // border and the pinned [Aa][×] cluster floats outside the box
  wrapper.style.cssText = 'position:relative;display:flex;grid-column:1;min-width:0;margin-right:.6em;';
  searchField.parentElement!.insertBefore(wrapper, searchField);
  wrapper.appendChild(searchField);
  // clears the inline [k/n][Aa][×] cluster at the input's right edge
  searchField.style.paddingRight = '96px';
  searchField.style.width = '100%';
  searchField.style.marginRight = '0';

  // one flex row [k/n][Aa][×] pinned at the input's right edge — flex flow
  // keeps the cluster overlap-proof (the counter joins as first child, see
  // cm-search-count.ts)
  const optionsContainer = document.createElement('div');
  optionsContainer.className = 'cm-search-options';
  optionsContainer.style.cssText = 'position:absolute;right:4px;top:50%;transform:translateY(-50%);display:flex;align-items:center;gap:2px;z-index:1;';
  wrapper.appendChild(optionsContainer);

  // match-case is the only toggle kept (same call as the search view: regex /
  // whole-word compose better as query affordances than as a button row)
  const options = [
    { name: 'case', label: 'Aa', title: 'Match Case' },
  ];

  for (const opt of options) {
    const checkbox = v.dom.querySelector(`.cm-search input[name="${opt.name}"]`) as HTMLInputElement | null;
    if (!checkbox) continue;

    const originalLabel = checkbox.parentElement;
    if (originalLabel?.tagName === 'LABEL') {
      originalLabel.style.display = 'none';
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.title = opt.title;
    btn.style.cssText = '\n'
                      + '      background: none;\n'
                      + '      border: none;\n'
                      + '      padding: 1px 3px;\n'
                      + '      border-radius: 3px;\n'
                      + '      cursor: pointer;\n'
                      + '      font-size: 11px;\n'
                      + '      font-family: monospace;\n'
                      + '      font-weight: 600;\n'
                      + '      line-height: 1;\n'
                      + '      color: var(--wb-accent-text-color);\n'
                      + `      ${opt.name === 'word' ? 'text-decoration: underline;' : ''}\n`
                      + '    ';
    btn.textContent = opt.label;

    // active = text emphasis only (no bg pill — it read as a floating chip
    // inside the input): full text color + heavier weight vs the muted base
    const updateStyle = () => {
      if (checkbox.checked) {
        btn.style.color = 'var(--wb-text-color)';
        btn.style.fontWeight = '800';
      } else {
        btn.style.color = 'var(--wb-accent-text-color)';
        btn.style.fontWeight = '600';
      }
    };
    updateStyle();

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      checkbox.checked = !checkbox.checked;
      checkbox.dispatchEvent(new Event('change'));
      updateStyle();
    });

    optionsContainer.appendChild(btn);
  }

  // pull the panel's close × out of the grid and pin it INSIDE the input,
  // right of the case toggle (same layout as the search view's clear ×)
  const closeBtn = v.dom.querySelector('.cm-search button[name="close"]') as HTMLElement | null;
  if (closeBtn) {
    // position:static is load-bearing — CM's base theme pins button[name=close]
    // absolute at the PANEL's top-right corner, which survives into the flex
    // cluster and floats the × out of the input (seen 2026-08-31)
    closeBtn.style.cssText = 'position:static;background:none;border:none;padding:1px 4px;border-radius:3px;cursor:pointer;font-size:14px;line-height:1;height:auto;color:var(--wb-accent-text-color);';
    optionsContainer.appendChild(closeBtn);
    // × only while there's a query — the ClearableInput rhythm (the empty
    // panel closes via Esc); the Aa toggle hugs the edge until it shows
    const syncClose = (): void => {
      closeBtn.style.display = (searchField as HTMLInputElement).value ? '' : 'none';
    };
    searchField.addEventListener('input', syncClose);
    syncClose();
  }
}

/** replace button text with icons/labels and set tooltips */
export function styleSearchButtons(v: EditorView, formatCombo: (key: string) => string, getKey: (id: string) => string): void {
  const labels: Record<string, string> = {
    'next': '↓',
    'prev': '↑',
    'select': 'all',
  };
  const svgLabels: Record<string, string> = {
    'replace': '<svg width="14" height="14" viewBox="0 0 14 14"><rect x="3" y="3" width="8" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
    'replaceAll': '<svg width="18" height="16" viewBox="0 0 18 16"><rect x="1" y="1" width="7" height="7" rx="1" fill="var(--wb-background-accent-color)" stroke="currentColor" stroke-width="1.3"/><rect x="4" y="4.5" width="7" height="7" rx="1" fill="var(--wb-background-accent-color)" stroke="currentColor" stroke-width="1.3"/><rect x="7" y="8" width="7" height="7" rx="1" fill="var(--wb-background-accent-color)" stroke="currentColor" stroke-width="1.3"/></svg>',
  };

  for (const [name, text] of Object.entries(labels)) {
    const btn = v.dom.querySelector(`.cm-search button[name="${name}"]`) as HTMLElement | null;
    if (btn && !btn.dataset.styled) {
      btn.textContent = text;
      btn.dataset.styled = '1';
    }
  }
  for (const [name, svg] of Object.entries(svgLabels)) {
    const btn = v.dom.querySelector(`.cm-search button[name="${name}"]`) as HTMLElement | null;
    if (btn && !btn.dataset.styled) {
      // trusted: svg = app-built svgLabels constant, never note-derived
      btn.innerHTML = svg;
      btn.dataset.styled = '1';
    }
  }

  const tooltips: Record<string, string> = {
    'prev': `Previous (${formatCombo(getKey('editor.findPrev'))})`,
    'next': `Next (${formatCombo(getKey('editor.findNext'))})`,
    'select': 'Select all matches',
    'replace': 'Replace',
    'replaceAll': 'Replace all',
  };
  for (const [name, tip] of Object.entries(tooltips)) {
    const btn = v.dom.querySelector(`.cm-search button[name="${name}"]`) as HTMLElement | null;
    if (btn) btn.title = tip;
  }
}

/** show or hide the replace row in the search panel */
export function toggleReplaceRow(v: EditorView, show: boolean): void {
  const apply = () => {
    const els = v.dom.querySelectorAll(
      '.cm-search input[name="replace"], .cm-search button[name="replace"], .cm-search button[name="replaceAll"]',
    );
    if (els.length === 0) return false;
    els.forEach(el => {
      const htmlEl = el as HTMLElement;
      if (show) {
        htmlEl.style.display = htmlEl.tagName === 'BUTTON' ? 'inline-flex' : '';
      } else {
        htmlEl.style.display = 'none';
      }
    });
    styleSearchButtons(v, (k) => k, (id) => id); // basic fallback
    styleSearchOptions(v);
    return true;
  };
  if (!apply()) {
    requestAnimationFrame(apply);
  }
}
