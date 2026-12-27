<script lang="ts">
  import { setContext, tick } from 'svelte';
import { get } from 'svelte/store';


import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import type { SettingsOpenReq } from '$lib/gui/state';
import { ROUTE_VAULT } from '$lib/const';
import { getSettings, getToolAdapter, getSynth, getSettingsOpenReq, CTX } from '$lib/gui/context';
import type { Tool } from '$lib/gui/tools/tool-contract';
import { isRecording, hotkeys } from '$lib/gui/interact/hotkeys';
import ClearableInput from '$lib/gui/components/element/ClearableInput.svelte';
import Modal from '$lib/gui/components/element/Modal.svelte';
import { createDebounced } from '$lib/gui/reactive/debounced';
import { CONFIRM_TYPES } from '$lib/gui/interact/confirm';
import { matchesFilter, tabMatchesFilter, sectionHasMatch } from '$lib/gui/components/widget/settings/filter/filter';
import { SETTINGS_PAGE_TEXT, SETTINGS_TOOL_TEXT } from '$lib/gui/components/widget/settings/filter/index.gen';
import { createConfigDraft } from '$lib/gui/components/widget/settings/config/draft.svelte';
import { createAutoCommitGate } from '$lib/gui/components/widget/settings/config/autosave';
import SettingsPageGeneral from '$lib/gui/components/widget/settings/pages/SettingsPageGeneral.svelte';
import SettingsPageAppearance from '$lib/gui/components/widget/settings/pages/SettingsPageAppearance.svelte';
import SettingsPageVault from '$lib/gui/components/widget/settings/pages/SettingsPageVault.svelte';
import SettingsPageHotkeys from '$lib/gui/components/widget/settings/pages/SettingsPageHotkeys.svelte';
import SettingsPageMultiplex from '$lib/gui/components/widget/settings/pages/SettingsPageMultiplex.svelte';
import SettingsPageFiles from '$lib/gui/components/widget/settings/pages/SettingsPageFiles.svelte';
import SettingsPageLinks from '$lib/gui/components/widget/settings/pages/SettingsPageLinks.svelte';
import SettingsPageSearch from '$lib/gui/components/widget/settings/pages/SettingsPageSearch.svelte';
import SettingsPageTools from '$lib/gui/components/widget/settings/pages/SettingsPageTools.svelte';
import SettingsPageTool from '$lib/gui/components/widget/settings/pages/SettingsPageTool.svelte';

  const settings = getSettings();
  const toolAdapter = getToolAdapter();
  const synth = getSynth();
  const settingsOpenReq: SettingsOpenReq = getSettingsOpenReq();

  // shared config.toml draft: one editable copy provided to every settings panel

  //      via context, so Vault/Attrs/knowtree/Files/Links all read/write the same [format]
  //      and one debounced auto-save persists it (the "one store, many panels" pattern).
  //      Draft state + load/save live in config-draft.svelte.ts; the host keeps the
  //      context provision + the debounced auto-save wiring below.
  const configDraft = createConfigDraft({
    getVaultPath: (): string => (get(settings) as Settings).path || '',
    loadConfig: synth.config.read,
    saveConfig: synth.config.save,
    reloadVaultConfig: (): Promise<void> => synth.reload(),
  });
  setContext(CTX.CONFIG_DRAFT, configDraft.context);

  // auto-save: debounce a write whenever the shared draft is dirty (edits from any panel)
  configDraft.autosave(600);

  // tools that own at least one keybinding → show a synced Hotkeys section
  const toolsWithHotkeys: Set<string> = new Set(
    hotkeys.getDefaults().map(b => b.tool).filter(Boolean) as string[]
  );
  /** a tool is greyed in the sidebar only when it's toggled OFF (disabled) — NOT merely for
   *  lacking a settings panel (a settingless-but-enabled tool still opens its empty-state
   *  panel). Reads the live draft toggle, falling back to the tool's registered state. */
  function toolDisabled(t: Tool): boolean {
    const d: boolean | undefined = (draft.tools as Record<string, boolean> | undefined)?.[t.id];
    return d !== undefined ? d === false : t.enabled === false;
  }

  interface Props {
    isOpen?: boolean;
  }

  let { isOpen = $bindable(false) }: Props = $props();

  // selectedPage: section headers 'general' | 'tools' double as tabs; general
  // sub-tabs 'vault' | 'files' | 'links' | 'search' | 'hotkeys'; tools sub-tabs `tool:<id>`.
  let selectedPage: string = $state('general');

  // all registered tools (snapshot on open) — the Tools section lists every tool;
  // those without a settingsComponent are greyed but clickable (empty-state panel).
  let allTools: Tool[] = $state([]);
  let selectedTool = $derived(allTools.find(t => selectedPage === `tool:${t.id}`));

  // obsidian-style sidebar filter: type to narrow the tab list (case-insensitive
  // substring on the tab label). empty = show everything.
  let settingsFilter: string = $state('');
  function tabMatches(label: string): boolean {
    return matchesFilter(label, settingsFilter);
  }

  // general sub-tab icons (inline SVG, sized by .tab-icon)
  const ICON_VAULT: string = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8"/><path d="M10 12h4"/></svg>';
  const ICON_FILES: string = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>';
  const ICON_LINKS: string = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
  const ICON_SEARCH: string = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>';
  const ICON_HOTKEYS: string = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z"/></svg>';
  // paint palette (blob outline + color wells) for Appearance
  const ICON_APPEARANCE: string = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".9" fill="currentColor" stroke="none"/><circle cx="17.5" cy="10.5" r=".9" fill="currentColor" stroke="none"/><circle cx="8.5" cy="7.5" r=".9" fill="currentColor" stroke="none"/><circle cx="6.5" cy="12.5" r=".9" fill="currentColor" stroke="none"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>';

  // split-panes glyph for the pane multiplexer
  const ICON_MULTIPLEX: string = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="1.5"/><path d="M12 3v18"/><path d="M3 12h9"/></svg>';

  // each tab carries `keywords`, the FULL TEXT of its settings page, generated
  // from the page sources (filter/index.gen.ts, gen:settings), so the filter
  // narrows by any text on any page, not just tab names. Dynamic page content
  // (confirm-type labels, hotkey binding labels) isn't in the sources, so it's
  // unioned in here at runtime.
  const pageText = (id: string, extra: string = ''): string =>
    `${SETTINGS_PAGE_TEXT[id] ?? ''} ${extra}`;
  const GENERAL_TABS: { id: string; label: string; icon: string; keywords: string }[] = [
    { id: 'vault',      label: 'Vault',      icon: ICON_VAULT,      keywords: pageText('vault') },
    { id: 'multiplex',  label: 'Multiplex',  icon: ICON_MULTIPLEX,  keywords: pageText('multiplex') },
    { id: 'files',      label: 'Files',      icon: ICON_FILES,      keywords: pageText('files', Object.values(CONFIRM_TYPES).join(' ')) },
    { id: 'links',      label: 'Links',      icon: ICON_LINKS,      keywords: pageText('links') },
    { id: 'search',     label: 'Search',     icon: ICON_SEARCH,     keywords: pageText('search') },
    { id: 'appearance', label: 'Appearance', icon: ICON_APPEARANCE, keywords: pageText('appearance') },
    { id: 'hotkeys',    label: 'Hotkeys',    icon: ICON_HOTKEYS,    keywords: pageText('hotkeys', hotkeys.getDefaults().map(b => b.label).join(' ')) },
  ];

  // a general tab matches on its label OR any text on its page
  function generalTabMatches(t: { label: string; keywords: string }): boolean {
    return tabMatchesFilter(t, settingsFilter);
  }
  // a tool tab matches on its title OR any text on its settings page (the same
  // generated index, keyed by tool id; a tool without a settings page has no text)
  function toolTabMatches(t: Tool): boolean {
    return tabMatchesFilter({
      label: t.settingsTitle ?? t.title,
      keywords: SETTINGS_TOOL_TEXT[t.id] ?? '',
    }, settingsFilter);
  }
  // keep a section visible if the section name itself matches OR any child does;
  // General's overview page (config.toml summary) rides the same generated text
  let generalHasMatch = $derived(sectionHasMatch('General', pageText('general'), GENERAL_TABS, settingsFilter));
  let toolsHasMatch = $derived(tabMatches('Tools') || matchesFilter(pageText('tools'), settingsFilter)
    || allTools.some(toolTabMatches));

  // draft state — a working copy of settings, AUTO-SAVED to the live store on every
  // change (no Save button, no revert-on-close; config.toml auto-saves separately).
  let draft: Record<string, unknown> = $state({});
  // typed read-view of the wikilinks sub-settings (writes still mutate draft.wikilinks)
  let wl: WikilinkSettings = $derived((draft.wikilinks ?? {}) as WikilinkSettings);
  // global hover-preview master — when off, per-view hover toggles grey out
  let globalHoverOff = $derived(wl.hoverPreview === false);
  // global confirmation master — when off, the per-type confirmation toggles grey out
  let globalConfirmsOff = $derived(draft.confirmsEnabled === false);

  // the auto-commit baseline: seeded on open, advanced on each commit (see autosave.ts)
  const commitGate = createAutoCommitGate();

  // honor open-settings-to-page requests (e.g. the confirmation dialog's settings
  // button). Snapshot the counter at mount so a request fired on a route without
  // this modal doesn't pop it when the user later returns here.
  let seenSettingsReq: number = get(settingsOpenReq)?.n ?? 0;
  $effect(() => {
    const req = $settingsOpenReq;
    if (!req || req.n === seenSettingsReq) return;
    seenSettingsReq = req.n;
    isOpen = true;
    selectedPage = req.page;
    if (req.scrollTo) {
      const target: string = req.scrollTo;
      tick().then(() => document.getElementById(target)?.scrollIntoView({ block: 'center' }));
    }
  });

  // seed the draft from current settings when the modal opens
  $effect(() => {
    if (isOpen) {
      const seededJson: string = JSON.stringify(get(settings));
      commitGate.seed(seededJson);
      draft = JSON.parse(seededJson);
      // alpha-order for findability in the settings list (sidebar + Tools tab) — the
      // reference list grows, and registration order carries no meaning here.
      allTools = [...toolAdapter.getAll()].sort((a, b) =>
        (a.settingsTitle ?? a.title).localeCompare(b.settingsTitle ?? b.title));
      configDraft.load();   // load a fresh config.toml draft each open
    }
  });

  // auto-save: commit any draft change straight to the live settings store. deep-read
  // (JSON.stringify) so nested edits from any panel re-run this. ONLY while open — a
  // closed-but-mounted modal must never commit its empty initial draft over the live
  // settings (that wiped settings.path, breaking vault open); and skip a value already committed.
  // Each commit also schedules a debounced DISK write (settings.persist: best-effort,
  // a failure is warned): settings otherwise only persist at clean app close, so a
  // crash/kill silently dropped every modal edit ("the accent didn't save").
  const diskSave = createDebounced(800);
  $effect(() => {
    const committed = JSON.stringify(draft);
    if (!commitGate.take(isOpen, committed)) return;
    settings.set(JSON.parse(committed));
    diskSave.schedule(() => { void settings.persist(); });
  });

  function closeModal(): void {
    // changes are already auto-committed; just close
    $isRecording = false;
    isOpen = false;
  }
</script>

<!-- Escape stays with the hotkey recorder while it records -->
{#if isOpen}
<Modal onclose={closeModal} width="700px" closeOnEscape={!$isRecording}
  --modal-pad="0" --modal-x-inset="8px" --modal-dim="0.5" --modal-border="none">
  <div class="settings-modal">
    <div class="settings-sidebar">
      <div class="settings-header">
        <div class="settings-filter-wrap">
          <ClearableInput
            bind:value={settingsFilter}
            placeholder="Filter settings…"
            ariaLabel="Filter settings"
            --input-padding="4px 8px"
            --input-radius="4px"
            --input-font-size="13px"
            --input-height="30px"
          />
        </div>
      </div>
      <nav>
        <ul>
          <!-- GENERAL: section header doubles as a tab (overview) -->
          {#if generalHasMatch}
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
            <li
              class="settings-section"
              class:active={selectedPage === 'general'}
              onclick={() => selectedPage = 'general'}
            >General</li>
            {#each GENERAL_TABS.filter(generalTabMatches) as tab (tab.id)}
              <!-- svelte-ignore a11y_click_events_have_key_events -->
              <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
              <li
                class="settings-tab sub"
                class:active={selectedPage === tab.id}
                onclick={() => selectedPage = tab.id}
              >
                <!-- trusted: tab.icon = app-built ICON_* constant, never note-derived -->
                <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                <span class="tab-icon">{@html tab.icon}</span>
                <span>{tab.label}</span>
              </li>
            {/each}
          {/if}

          <!-- TOOLS: section header opens the tool toggle view; each tool is a sub-tab
               (greyed but clickable when the tool is toggled OFF; settingless-but-enabled
               tools are NOT greyed — they open an empty-state panel) -->
          {#if toolsHasMatch}
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
            <li
              class="settings-section"
              class:active={selectedPage === 'tools'}
              onclick={() => selectedPage = 'tools'}
            >Tools</li>
            {#each allTools.filter(toolTabMatches) as tool (tool.id)}
              <!-- svelte-ignore a11y_click_events_have_key_events -->
              <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
              <li
                class="settings-tab sub"
                class:active={selectedPage === `tool:${tool.id}`}
                class:disabled={toolDisabled(tool)}
                onclick={() => selectedPage = `tool:${tool.id}`}
              >
                <!-- trusted: tool.icon = app-built ICONS.* constant, never note-derived -->
                <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                <span class="tab-icon">{@html tool.icon}</span>
                <span>{tool.settingsTitle ?? tool.title}</span>
              </li>
            {/each}
          {/if}

          {#if !generalHasMatch && !toolsHasMatch}
            <li class="settings-empty">No matches</li>
          {/if}
        </ul>
      </nav>
    </div>
    <div class="settings-content">
      {#if selectedPage === 'general'}
        <SettingsPageGeneral {draft} />

      {:else if selectedPage === 'appearance'}
        <SettingsPageAppearance {draft} />

      {:else if selectedPage === 'vault'}
        <SettingsPageVault config={configDraft.config} {draft} onChangeVault={() => goto(resolve(ROUTE_VAULT))} />

      {:else if selectedPage === 'files'}
        <SettingsPageFiles {draft} {globalConfirmsOff} confirmTypes={CONFIRM_TYPES} />

      {:else if selectedPage === 'links'}
        <SettingsPageLinks {draft} />

      {:else if selectedPage === 'search'}
        <SettingsPageSearch {draft} />

      {:else if selectedPage === 'multiplex'}
        <SettingsPageMultiplex {draft} />

      {:else if selectedPage === 'hotkeys'}
        <SettingsPageHotkeys {draft} />

      {:else if selectedPage === 'tools'}
        <SettingsPageTools
          tools={allTools}
          setToolEnabled={(id, enabled) => toolAdapter.setEnabled(id, enabled)}
          {draft} />

      {:else if selectedTool}
        <SettingsPageTool
          tool={selectedTool}
          hasHover={!!selectedTool.hover}
          hasHotkeys={toolsWithHotkeys.has(selectedTool.id)}
          {globalHoverOff} {draft} />
      {/if}
    </div>
  </div>
</Modal>
{/if}

<style>
  /* the base Modal carries no padding here (the sidebar color runs to the edge), a darker
     dim, and no border (settings has always been borderless) */
  .settings-modal {
    /* the × claims a top strip just tall enough for itself, INSIDE the sidebar;
       the modal grows by the strip so the interior keeps its size (RULED: modal ×s top-left) */
    --settings-pad: 30px;
    display: flex;
    height: calc(70vh + var(--settings-pad));
  }

  /* sidebar */

  .settings-sidebar {
    flex: 0 0 180px;
    background-color: var(--wb-box-background);
    border-right: 1px solid var(--wb-accent-color-light);
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    /* the ×'s strip — sidebar content starts below it */
    padding-top: var(--settings-pad);
  }

  /* no title — the filter's placeholder labels the modal; × keeps the corner
     to itself (RULED: modal ×s live top-left) */
  .settings-header {
    display: flex;
    align-items: center;
    /* slim top inset — the ×'s strip above already provides breathing room */
    padding: 4px 12px 8px;
  }

  /* match the search/context search bar (.search-input) exactly */
  .settings-filter-wrap {
    flex: 1;
    display: flex;
  }

  .settings-empty {
    padding: 12px 16px;
    font-size: 0.82em;
    font-style: italic;
    color: var(--wb-accent-text-color);
  }

  .settings-sidebar ul {
    list-style: none;
    padding: 0;
    margin: 0;
  }

  /* section header — doubles as a tab (its own view) */
  .settings-section {
    cursor: pointer;
    /* symmetric vertical padding so the hover/active highlight is centered on the
       text; the section-separation gap lives in margin-top (outside the highlight) */
    padding: 4px 16px;
    margin-top: 8px;
    font-size: 0.72em;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--wb-accent-text-color);
    border-left: 2px solid transparent;
  }

  .settings-section:hover {
    color: var(--wb-text-color);
    background-color: var(--wb-accent-hover-bg, var(--wb-accent-color-light));
  }

  /* active/selected indicator: green in BOTH themes via --wb-active-accent (grass green on
     light, emerald on dark) — --wb-hover-color would be tan on light. */
  .settings-section.active {
    color: var(--wb-active-accent);
    border-left-color: var(--wb-active-accent);
  }

  .settings-tab {
    cursor: pointer;
    padding: 6px 16px;
    font-size: 0.9em;
    color: var(--wb-text-color);
    border-left: 2px solid transparent;
  }

  /* sub-tab: indented under its section, carries an icon */
  .settings-tab.sub {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-left: 24px;
  }

  .settings-tab:hover {
    background-color: var(--wb-accent-hover-bg, var(--wb-accent-color-light));
  }

  .settings-tab.active {
    background-color: var(--wb-accent-hover-bg, var(--wb-accent-color-light));
    border-left-color: var(--wb-active-accent);
    color: var(--wb-active-accent);
    font-weight: 500;
  }

  /* settingless tool — greyed, but still clickable (shows an empty-state panel) */
  .settings-tab.disabled {
    opacity: 0.45;
  }

  /* a setting row gated by a master toggle (e.g. per-type confirmations under the global
     confirmation master) — greyed AND uninteractable */
  .settings-content :global(.setting-row.disabled) {
    opacity: 0.45;
    pointer-events: none;
  }

  .settings-tab .tab-icon {
    display: inline-flex;
    align-items: center;
    color: var(--wb-accent-text-color);
    flex-shrink: 0;
  }

  .settings-tab .tab-icon :global(svg) {
    width: 15px;
    height: 15px;
  }

  /* content */

  .settings-content {
    flex: 1;
    padding: 24px 32px;
    overflow-y: auto;
    position: relative;
  }

  /* panel-shared rules use `.settings-content :global(...)` so they reach the
     extracted per-page panel components (which render inside .settings-content) as
     well as the still-inline panels — see settings-pages/ */
  .settings-content :global(h2) {
    margin: 0 0 20px;
    font-size: 1.2em;
    font-weight: 600;
  }
  /* Vault title carries the one config.toml badge for the whole tab */
  .settings-content :global(.vault-title) {
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .settings-content :global(.subhead) {
    margin: 18px 0 10px;
    font-size: 0.95em;
    font-weight: 600;
    color: var(--wb-text-color);
  }

  /* form rows */

  .settings-content :global(.setting-row) {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 0;
    border-bottom: 1px solid var(--wb-accent-color-light);
  }

  /* a row followed by its own description isn't a list boundary — drop the rule
     so the line doesn't read as a break between the toggle and its caption */
  .settings-content :global(.setting-row:has(+ .setting-description)) {
    border-bottom: none;
  }

  .settings-content :global(.setting-row label) {
    font-size: 0.9em;
    flex-shrink: 0;
    margin-right: 16px;
  }

  /* checkbox toggles use global .toggle class from app.css */

  .settings-content :global(.tool-info) {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .settings-content :global(.tool-icon) {
    display: flex;
    align-items: center;
    width: 18px;
    height: 18px;
    color: var(--wb-accent-text-color);
  }

  .settings-content :global(.tool-icon svg) {
    width: 16px;
    height: 16px;
  }

  .settings-content :global(.tool-title) {
    font-size: 0.9em;
  }

  .settings-content :global(.setting-row input[type="number"]) {
    width: 80px;
    padding: 6px 10px;
    background-color: var(--wb-box-background);
    border: 1px solid var(--wb-accent-color-dark);
    border-radius: 4px;
    color: inherit;
    font-size: 0.9em;
    text-align: right;
  }

  .settings-content :global(.setting-row input[type="number"]:focus) {
    outline: 1px solid var(--wb-hover-color);
    border-color: var(--wb-hover-color);
  }

  /* vault-name text input (mirrors the number-input styling) */
  .settings-content :global(.setting-row input[type="text"]) {
    flex: 1;
    max-width: 60%;
    padding: 6px 10px;
    background-color: var(--wb-box-background);
    border: 1px solid var(--wb-accent-color-dark);
    border-radius: 4px;
    color: inherit;
    font-size: 0.9em;
  }

  .settings-content :global(.setting-row input[type="text"]:focus) {
    outline: 1px solid var(--wb-hover-color);
    border-color: var(--wb-hover-color);
  }

  /* dropdown visuals come from the global `select` rule in app.css */

  /* change-vault: current path (read-only) + the picker button */
  .settings-content :global(.vault-change-row) { align-items: flex-start; }

  .settings-content :global(.vault-change) {
    display: flex;
    align-items: center;
    gap: 12px;
    flex: 1;
    max-width: 70%;
    justify-content: flex-end;
  }

  .settings-content :global(.path-value) {
    flex: 1;
    text-align: right;
    font-size: 0.8em;
    color: var(--wb-accent-text-color);
    word-break: break-all;
    line-height: 1.5;
  }

  .settings-content :global(.setting-description) {
    font-size: 0.85em;
    color: var(--wb-accent-text-color);
    margin: -8px 0 16px;
  }

  /* fixed click-gesture reference */

  .settings-content :global(.gesture-list) {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0 0 16px;
  }

  .settings-content :global(.gesture-row) {
    display: flex;
    align-items: baseline;
    gap: 10px;
  }

  .settings-content :global(.gesture-key) {
    flex: 0 0 auto;
    min-width: 100px;
    font-family: monospace;
    font-size: 0.78em;
    padding: 3px 8px;
    background-color: var(--wb-accent-color-light);
    border: 1px solid var(--wb-accent-color-dark);
    border-radius: 4px;
    color: var(--wb-text-color);
    text-align: center;
    white-space: nowrap;
  }

  .settings-content :global(.gesture-desc) {
    font-size: 0.85em;
    color: var(--wb-accent-text-color);
  }

</style>
