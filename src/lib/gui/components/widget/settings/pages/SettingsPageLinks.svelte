<script lang="ts">
  /**
   * The Links settings panel — wikilink open-gesture reference + the alwaysNewTab /
   * hoverPreview toggles, and the web-link httpsOnly toggle. A SettingsModal per-page panel: styling from the shared
   * `.settings-content :global(...)` rules; mutates the settings `draft` in place and
   * previews live.
   */
  interface Props {
    draft: Record<string, unknown>;
  }
  let { draft }: Props = $props();

  // typed read-view of the wikilinks sub-settings (writes still mutate draft.wikilinks)
  let wl: WikilinkSettings = $derived((draft.wikilinks ?? {}) as WikilinkSettings);
  let web: WebLinkSettings = $derived((draft.webLinks ?? {}) as WebLinkSettings);

  // set one unlinked-mention match flag, seeding the nested object on first write
  function setUnlinkedMatch(key: 'wordBoundary' | 'hyphenAware' | 'stemming', val: boolean): void {
    if (!draft.wikilinks) draft.wikilinks = {};
    const w: WikilinkSettings = draft.wikilinks as WikilinkSettings;
    if (!w.unlinkedMatch) w.unlinkedMatch = {};
    w.unlinkedMatch[key] = val;
  }
</script>

<h2>Links</h2>
<p class="setting-description">How wikilinks and web links are handled.</p>

<h3 class="subhead">Wikilinks</h3>

<div class="setting-row">
  <label for="wl-display">Show links as</label>
  <select id="wl-display"
    value={wl.linkDisplay ?? 'title'}
    onchange={(e) => {
      if (!draft.wikilinks) draft.wikilinks = {};
      (draft.wikilinks as WikilinkSettings).linkDisplay = e.currentTarget.value as WikilinkSettings['linkDisplay'];
    }}>
    <option value="title">Title</option>
    <option value="filename">Filename</option>
  </select>
</div>
<p class="setting-description">How link targets are labelled everywhere they render — the note's <code>title</code> attr (default) or its filename. Applies to rendered links and the hover card's breadcrumb / children bars alike.</p>

<div class="setting-row">
  <label for="wl-newtab">Always open links in a new tab</label>
  <input type="checkbox" class="toggle" id="wl-newtab"
    checked={wl.alwaysNewTab !== false}
    onchange={(e) => {
      if (!draft.wikilinks) draft.wikilinks = {};
      (draft.wikilinks as WikilinkSettings).alwaysNewTab = e.currentTarget.checked;
    }}>
</div>
<p class="setting-description">On by default: a plain click opens links in a new tab (and ⌘/Ctrl-click in the current one). Turn off to open in the current tab instead. Applies to tree opens + newly-created files too.</p>

<div class="gesture-list">
  <div class="gesture-row">
    <span class="gesture-key">Click</span>
    <span class="gesture-desc">
      {#if wl.alwaysNewTab !== false}
        Opens the note in a new tab, or focuses its tab if it's already open.
      {:else}
        Opens the note in the current tab, or focuses its tab if it's already open.
      {/if}
    </span>
  </div>
  <div class="gesture-row">
    <span class="gesture-key">⌘ / Ctrl-click</span>
    <span class="gesture-desc">Opens the note in a new tab — or the current tab when "always open in a new tab" is on (the modifier swaps the default).</span>
  </div>
</div>

<h3 class="subhead">Tree tools (file tree + knowtree)</h3>
<p class="setting-description">In the trees, keyboard keys mirror the wikilink open gestures above.</p>
<div class="gesture-list">
  <div class="gesture-row">
    <span class="gesture-key">Space</span>
    <span class="gesture-desc">
      {#if wl.alwaysNewTab !== false}
        Opens the focused file in a new tab (a folder toggles).
      {:else}
        Opens the focused file in the current tab (a folder toggles).
      {/if}
    </span>
  </div>
  <div class="gesture-row">
    <span class="gesture-key">Shift-Space</span>
    <span class="gesture-desc">
      {#if wl.alwaysNewTab !== false}
        Opens the focused file in the current tab (the modifier swaps the default).
      {:else}
        Opens the focused file in a new tab (like ⌘ / Ctrl-click on a link).
      {/if}
    </span>
  </div>
  <div class="gesture-row">
    <span class="gesture-key">Enter / F2</span>
    <span class="gesture-desc">Renames the focused file or folder.</span>
  </div>
</div>

<h3 class="subhead">Unlinked mentions</h3>
<p class="setting-description">How the context views match a note's name in other notes' body text when surfacing unlinked mentions.</p>

<div class="setting-row">
  <label for="wl-ul-word">Whole words only</label>
  <input type="checkbox" class="toggle" id="wl-ul-word"
    checked={wl.unlinkedMatch?.wordBoundary !== false}
    onchange={(e) => setUnlinkedMatch('wordBoundary', e.currentTarget.checked)}>
</div>
<p class="setting-description">On by default: match <code>garden</code> only as a standalone word, not inside <code>gardens</code> or <code>courtyard-garden</code>.</p>

<div class="setting-row">
  <label for="wl-ul-hyphen">Treat hyphens as spaces</label>
  <input type="checkbox" class="toggle" id="wl-ul-hyphen"
    checked={wl.unlinkedMatch?.hyphenAware !== false}
    onchange={(e) => setUnlinkedMatch('hyphenAware', e.currentTarget.checked)}>
</div>
<p class="setting-description">On by default: a note named <code>open source</code> also matches <code>open-source</code> in body text.</p>

<div class="setting-row">
  <label for="wl-ul-stem">Match inflected forms</label>
  <input type="checkbox" class="toggle" id="wl-ul-stem"
    checked={wl.unlinkedMatch?.stemming === true}
    onchange={(e) => setUnlinkedMatch('stemming', e.currentTarget.checked)}>
</div>
<p class="setting-description">Off by default: match shared word stems, so <code>garden</code> also catches <code>gardening</code> and <code>gardened</code>.</p>

<h3 class="subhead">Hover</h3>
<div class="setting-row">
  <label for="wl-hover">Hover preview</label>
  <input type="checkbox" class="toggle" id="wl-hover"
    checked={wl.hoverPreview !== false}
    onchange={(e) => {
      if (!draft.wikilinks) draft.wikilinks = {};
      (draft.wikilinks as WikilinkSettings).hoverPreview = e.currentTarget.checked;
    }}>
</div>
<p class="setting-description">Show a preview card when hovering a link (applies to all views).</p>

<h3 class="subhead">Web links</h3>
<div class="setting-row">
  <label for="web-https">HTTPS only</label>
  <input type="checkbox" class="toggle" id="web-https"
    checked={web.httpsOnly === true}
    onchange={(e) => {
      if (!draft.webLinks) draft.webLinks = {};
      (draft.webLinks as WebLinkSettings).httpsOnly = e.currentTarget.checked;
    }}>
</div>
<p class="setting-description">Off by default: a web link opens in your browser over <code>http</code> or <code>https</code>. Turn on to refuse plain <code>http</code> links, which travel unencrypted. <code>mailto</code> links still open. Links to files, folders and apps never open.</p>
