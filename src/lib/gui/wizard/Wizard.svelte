<script lang='ts'>
  import { kernel } from '@wikibonsai/synth-core';
  import { twine } from '@wikibonsai/synth-core';
  import type { almanac } from '@wikibonsai/synth-core';
  import { caudex } from '@wikibonsai/synth-core';
  import { trug } from '@wikibonsai/synth-core';

  import { get } from 'svelte/store';
  import type { Readable, Writable } from 'svelte/store';

  import { getCaudexSignals, getSettings, getNavigate, getPlatform, getSynth, getVaultConfig, getFileOps, getToasts, getFsChanged, getIsDark } from '$lib/gui/context';
  import { doctypeHoverStyle } from '$lib/gui/interact/hover-highlight';
  import { navCount as computeNavCount, stepIndex, resolveTarget, detectPrefixDoctype, rankFileHits, type FileHit, type WizardNavState } from '$lib/gui/wizard/wizard';
  import { parseJot, runJot, showJotEntry, type JotArgDeps, type JotRunDeps } from '$lib/gui/wizard/jot';
  import { dailyJotTarget, type DailyRuleDeps } from '$lib/gui/tools/daily/daily';
  import { hotkeys, formatCombo } from '$lib/gui/interact/hotkeys';
  import type { SearchFile } from '$lib/gui/tools/search/search-rows';
  import { newTabForClick } from '$lib/gui/interact/wikilinks';
  import { createCoalesced } from '$lib/gui/reactive/coalesced';
  import type { Coalesced } from '$lib/gui/reactive/coalesced';

  const caudexCtx = getCaudexSignals();
  const settings = getSettings();
  const navigate = getNavigate();
  const config = getVaultConfig();
  const fileOps = getFileOps();
  const toasts = getToasts();
  const fsChanged: Writable<number> = getFsChanged();
  const isDark: Readable<boolean> = getIsDark();

  // the hint bar says what Enter with the primary modifier does: the "always open in a new
  // tab" setting swaps it (navigate.openFilePath applies the same swap to the open)
  let plainOpensNewTab: boolean = $derived($settings.wikilinks?.alwaysNewTab !== false);

  // create-from-doctype sub-state

  // In file mode a pinned "Create new document" footer sits below the results
  // (round-robin: Up from the input wraps to it). Selecting it enters `createPicking`:
  // the results become the doctype/template list, carrying the typed name.
  let createPicking: boolean = $state(false);
  let createName: string = $state('');
  let createError: string = $state('');

  // doctypes offered for creation (all of t.doc.toml — `default` doubles as "blank").
  let createDoctypes: { name: string; opts: almanac.DocOpts }[] = $derived.by(() => {
    void $config;
    return Object.entries(synth.config.docTypeOpts())
      .map(([name, opts]) => ({ name, opts }));
  });

  // the second create path: a typed name with a doctype prefix (e.g. `i.foo`) auto-detects
  // its doctype → the footer creates it directly (and labels which doctype it detected).
  let autoDoctype = $derived.by(() => {
    void $config;
    return detectPrefixDoctype(searchTerm.trim(), synth.config.docTypeOpts());
  });

  // where a created doc would land, for the picker preview
  function createTarget(opts: almanac.DocOpts): string {
    const dir: string = (opts.path ?? '/').replace(/\/+$/, '');
    return `${dir}/${opts.prefix ?? ''}${twine.slugify(createName || 'untitled')}.md`;
  }

  async function doCreate(doctypeName: string, newTab: boolean, name: string = createName): Promise<void> {
    createError = '';
    // no name required: the doctype's `stem` (or the emptyNameDefault) generates one.
    try {
      // one shared create path — fileOps.createDoc resolves placement + scaffold (incl.
      // inherited attrs from the knowledge tree) and stamps id/timestamps via create().
      const created = await fileOps.createDoc(name, { doctype: doctypeName });
      if (created) navigate.openByFilename(created.filename, { newTab });
      close();
    } catch (e) {
      createError = e instanceof Error ? e.message : String(e);
    }
  }

  // "Create new document": a typed name with a doctype PREFIX (e.g. `i.foo`) auto-detects
  // that doctype and creates directly (strip the prefix → the doctype re-affixes it); a
  // plain name opens the doctype picker.
  function startCreate(newTab: boolean): void {
    const typed: string = searchTerm.trim();
    const auto = detectPrefixDoctype(typed, synth.config.docTypeOpts());
    if (auto) { doCreate(auto.doctype, newTab, typed.slice(auto.prefix.length)); return; }
    enterCreate();
  }

  function enterCreate(): void {
    createName = searchTerm;
    createPicking = true;
    createError = '';
    selectedIndex = 0;
  }
  const platform = getPlatform();
  const synth = getSynth();

  const dailyRule: DailyRuleDeps = {
    docTypeOpts: (): Record<string, unknown> => synth.config.docTypeOpts(),
    dailyDoctype: (): string | undefined => (get(settings).dailyNote as { doctype?: string } | undefined)?.doctype,
    resolveUri: (f: string): string | null => synth.caudex.describeRef(f).uri,
  };
  const jotArgDeps: JotArgDeps = {
    exists: (name: string): boolean => dailyRule.resolveUri(name) !== null,
    target: (): string => synth.config.jotFormat().target,
    dailyTarget: (): { doctype?: string; name?: string } => dailyJotTarget(dailyRule),
  };
  const jotRunDeps: JotRunDeps = {
    args: jotArgDeps,
    cmd: synth.cmd,
    close,
    // files setting: open the note the jot landed in (default on; off = capture-in-place)
    autoOpen: (): boolean => get(settings).autoOpenJot !== false,
    open: (filename: string): Promise<void> => navigate.openByFilename(filename),
    fail: toasts.fail,
  };

  // the `>` command list runs plain commands via close()+action; the synthetic jot entry
  // instead appends (when the line is complete) or seeds `jot ` for its args (keeps open).
  function runCommand(cmd: CommandEntry): void {
    if (cmd.id === 'wizard.jot') { onJotCommand(); return; }
    close();
    cmd.action();
  }

  function onJotCommand(): void {
    const note: string | null = parseJot(query);
    if (note) { void runJot(jotRunDeps, note); return; }
    query = '> jot ';
    selectedIndex = 0;
    inputEl?.focus();
  }

  // command-palette entries — sourced straight from the hotkey registry (hotkeys IS
  // the command system; a command is a bound action with a label + current key combo).
  type CommandEntry = { id: string; title: string; hotkey: string; action: () => void };
  function allCommands(): CommandEntry[] {
    const out: CommandEntry[] = [];
    for (const binding of hotkeys.getDefaults()) {
      const action = hotkeys.getAction(binding.id);
      if (action) out.push({ id: binding.id, title: binding.label, hotkey: hotkeys.getKey(binding.id), action });
    }
    return out;
  }
  import { log } from '$lib/system/logger';
  import NodeLink from '$lib/gui/components/element/NodeLink.svelte';
  import Node from '$lib/gui/components/element/Node.svelte';

  interface Props {
    isOpen?: boolean;
    /** query the input is seeded with on open (e.g. '> jot ' from the jot sidebar button);
     *  default '' (a fresh palette). */
    seed?: string;
    onclose?: () => void;
    onselect?: (item: { type: string; value: string }) => void;
  }

  let { isOpen = $bindable(false), seed = '', onclose, onselect }: Props = $props();

  let query: string = $state('');
  let inputEl: HTMLInputElement | undefined = $state();
  let selectedIndex: number = $state(0);
  let hoveredIndex: number = $state(-1);

  // search mode derived from query prefix
  let mode: 'file' | 'content' | 'metadata' | 'command' = $derived(
    query.startsWith('>') ? 'command'
    : query.startsWith('@') ? 'metadata'
    : query.startsWith('?') ? 'content'
    : 'file'
  );

  // the actual search term (without the prefix)
  let searchTerm: string = $derived(
    mode === 'file' ? query
    : query.slice(1) // strip ?, @, or > prefix
  );

  // In create-picking mode the single input edits the NAME live — the doctype list is
  // NOT text-filtered — so createName tracks it. Fixes "Type a name first" when the name
  // is typed (or changed) AFTER entering create mode; enterCreate only seeds it once.
  $effect(() => {
    if (createPicking) createName = searchTerm;
  });

  // content search: the ONE shared index hosted by the caudex core (lazy-built there,
  // patched incrementally by the raw-file mutations — the view-local rebuild and its
  // dirty-marking died with the revision-storm cost). Settings ride each QUERY instead
  // of the build, so this view's knobs don't fight other consumers of the instance.
  const caudexRevision = caudexCtx.revision;
  const caudexReady = caudexCtx.ready;

  function searchQueryOpts(): kernel.CmdArgs<'search'>[1] {
    const s: SearchSettings | undefined = $settings.search;
    return s ? {
      maxResults: s.maxResults,
      fuzzy: s.fuzzy,
      boosts: {
        filename: s.filenameBoost,
        body: s.bodyBoost,
        metadata: s.metadataBoost,
      },
    } : {};
  }

  // non-markdown vault files (images, pdfs, etc.): caudex is markdown-only, so the
  // picker sources these straight from the filesystem. Listed on open and on each fs change
  // while open; a closed wizard does no work on an fs change.
  let otherFiles: { filename: string; path: string }[] = $state([]);
  // one walk at a time: the fs bumps that land during a walk fold into one more after it
  const otherFilesRefresh: Coalesced = createCoalesced(loadOtherFiles);
  $effect(() => {
    if (!isOpen) return;
    void $fsChanged;
    void $settings.path;
    void otherFilesRefresh.request();
  });
  async function loadOtherFiles(): Promise<void> {
    const vaultPath: string | undefined = get(settings).path;
    if (!vaultPath) return;
    try {
      const entries = await platform.fs.listDirEntries(vaultPath);
      const scope: trug.VaultScope = synth.config.vaultScope();
      const out: { filename: string; path: string }[] = [];
      for (const e of entries) {
        if (e.isFolder || e.name.toLowerCase().endsWith('.md')) continue;   // non-markdown files only
        if (!trug.inVault(e.path, scope, vaultPath)) continue;
        out.push({ filename: e.name, path: e.path });
      }
      otherFiles = out;
    } catch (e) {
      log.scope('wizard').warn('failed to list non-markdown files:', e);
    }
  }

  // file search results
  let fileResults: FileHit[] = $derived.by(() => {
    const _rev = $caudexRevision;
    if (mode !== 'file' || !searchTerm.trim()) return [];
    const term = searchTerm.toLowerCase();
    const matches: FileHit[] = [];
    // markdown notes (+ zombies) from caudex
    const cdx: caudex.Caudex | null = synth.caudex.inst();
    if (cdx) {
      const allNodes = cdx.nodes({ payload: caudex.QUERY_TYPE.NODE }) as caudex.Node[];
      for (const node of allNodes) {
        const fn: string = node.data?.filename ?? '';
        if (!fn.toLowerCase().includes(term)) continue;
        // include zombies too, tagged so the picker can offer "create from link"
        matches.push({ filename: fn, uri: node.data?.uri ?? '', zombie: synth.caudex.describeRef(fn).state === kernel.TERM.CONCEPT.NODE.STATE.ZOMBIE, file: false });
      }
    }
    // non-markdown files from the filesystem
    for (const f of otherFiles) {
      if (!f.filename.toLowerCase().includes(term)) continue;
      matches.push({ filename: f.filename, uri: f.path, zombie: false, file: true });
    }
    // best name match first, creatable zombies last
    const ranked: FileHit[] = rankFileHits(matches, term, synth.config.docTypeOpts());
    // dedupe by the keyed-each key: the caudex pass and the filesystem pass can
    // surface the SAME uri (seen live: t.doc.toml listed twice → each_key_duplicate
    // hard-crashed the whole flush). After the sort, the highest-ranked entry wins.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- a dedupe set local to the derived; only the deduped array leaves it
    const seen: Set<string> = new Set();
    const deduped: FileHit[] = [];
    for (const m of ranked) {
      const key: string = m.uri || m.filename;
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(m);
    }
    return deduped.slice(0, 20);
  });

  // content + metadata search results: one effect, one newest run, so a stale answer
  // cannot land over a newer term or mode
  let contentResults: SearchFile[] = $state([]);
  let metadataResults: SearchFile[] = $state([]);
  // the answer's error half or a failed search: never a silent no-match
  let searchError: string | null = $state(null);
  let searchRun: number = 0;
  $effect(() => {
    const _rev = $caudexRevision;            // refresh if content changes mid-search
    const run: number = ++searchRun;
    const searching: boolean = (mode === 'content' || mode === 'metadata') && !!searchTerm.trim() && $caudexReady;
    if (!searching) {
      contentResults = [];
      metadataResults = [];
      searchError = null;
      return;
    }
    const opts: kernel.CmdArgs<'search'>[1] = { ...searchQueryOpts(), maxResults: 20 };
    if (mode === 'metadata') opts.fields = { filename: false, body: false, metadata: true };
    const metadata: boolean = mode === 'metadata';
    void synth.cmd.search(searchTerm, opts)
      .then((answer: kernel.CmdReturns<'search'>) => {
        if (run !== searchRun) return;
        contentResults = metadata ? [] : answer.files;
        metadataResults = metadata ? answer.files : [];
        searchError = answer.errors[0] ?? null;
      })
      .catch((e: unknown) => {
        log.scope('wizard').error('search failed:', e);
        if (run !== searchRun) return;
        contentResults = [];
        metadataResults = [];
        searchError = twine.errMsg(e);
      });
  });

  // command search results
  // the jot command takes args, so it isn't a hotkey-bound command — surface it as a synthetic
  // palette entry (run/seeded specially in runCommand), discoverable under `>`.
  const JOT_COMMAND: CommandEntry = { id: 'wizard.jot', title: 'jot', hotkey: '', action: (): void => {} };
  const JOT_HINT: string = 'jot <text> or jot <file> <text>';

  let commandResults = $derived.by(() => {
    if (mode !== 'command') return [];
    const term = searchTerm.trim().toLowerCase();
    const all = allCommands();
    const filtered = term === ''
      ? all
      : all.filter(cmd => cmd.title.toLowerCase().includes(term) || cmd.id.toLowerCase().includes(term));
    return showJotEntry(term) ? [JOT_COMMAND, ...filtered] : filtered;
  });

  // unified result count for keyboard nav
  let resultCount: number = $derived(
    mode === 'file' ? fileResults.length
    : mode === 'content' ? contentResults.length
    : mode === 'metadata' ? metadataResults.length
    : mode === 'command' ? commandResults.length
    : 0
  );

  // file mode with no query renders nothing in the results list — collapse its
  // padding and the create-footer divider so the "create" row sits flush under
  // the search field instead of across a dead gap.
  let resultsEmpty: boolean = $derived(!createPicking && mode === 'file' && !searchTerm.trim());

  // nav state + count (pure logic in wizard-nav.ts): the doctype list while picking;
  // else the file results PLUS the pinned "Create new document" footer terminal slot.
  let navState: WizardNavState = $derived({
    createPicking,
    mode,
    fileCount: fileResults.length,
    doctypeCount: createDoctypes.length,
    resultCount,
  });
  let navCount: number = $derived(computeNavCount(navState));

  // highlighted index (keyboard selection takes precedence over hover)
  let highlightedIndex: number = $derived(
    selectedIndex >= 0 ? selectedIndex : hoveredIndex
  );

  function exitCreate(): void {
    createPicking = false;
    createError = '';
    selectedIndex = 0;
  }

  $effect(() => {
    if (isOpen && inputEl) {
      inputEl.focus();
      query = seed;   // '' for a fresh palette; '> jot ' etc. when opened seeded
      selectedIndex = 0;
      hoveredIndex = -1;
      createPicking = false;
      createError = '';
    }
  });

  // reset selection when the nav set changes (results or picker)
  $effect(() => {
    const _count = navCount;
    selectedIndex = 0;
  });

  // scroll selected item into view
  $effect(() => {
    const _idx = selectedIndex;
    requestAnimationFrame(() => {
      const el = document.querySelector('.wizard-item.highlighted');
      if (el) el.scrollIntoView({ block: 'nearest' });
    });
  });

  function onKeydown(event: KeyboardEvent): void {
    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        event.stopImmediatePropagation();
        if (createPicking) { exitCreate(); } else { close(); }
        break;
      case 'ArrowDown':
        event.preventDefault();
        event.stopImmediatePropagation();
        selectedIndex = stepIndex(selectedIndex, navCount, 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        event.stopImmediatePropagation();
        // in the picker, Up past the top returns to the file list
        if (createPicking && selectedIndex === 0) { exitCreate(); break; }
        selectedIndex = stepIndex(selectedIndex, navCount, -1);
        break;
      case 'Tab':
        event.preventDefault();
        event.stopImmediatePropagation();
        selectedIndex = stepIndex(selectedIndex, navCount, event.shiftKey ? -1 : 1);
        break;
      case 'Enter':
        event.preventDefault();
        event.stopImmediatePropagation();
        selectCurrent(newTabForClick(event));
        break;
    }
  }

  function selectCurrent(newTab: boolean = false): void {
    // a typed `jot <text>` line appends (and opens) instead of dispatching a result
    const note: string | null = parseJot(query);
    if (note) { void runJot(jotRunDeps, note); return; }
    const target = resolveTarget(navState, selectedIndex);
    if (!target) return;
    if (target.kind === 'doctype') {
      const dt = createDoctypes[target.index];
      if (dt) doCreate(dt.name, newTab);
    } else if (target.kind === 'create-footer') {
      startCreate(newTab);
    } else if (target.kind === 'file') {
      const item = fileResults[target.index];
      onselect?.({ type: 'file', value: item.filename });
      openHit(item, newTab);
      close();
    } else if (mode === 'content') {
      const item = contentResults[target.index];
      onselect?.({ type: 'content', value: item.uri });
      navigate.openFilePath(item.uri, item.name, { newTab });
      close();
    } else if (mode === 'metadata') {
      const item = metadataResults[target.index];
      onselect?.({ type: 'metadata', value: item.uri });
      navigate.openFilePath(item.uri, item.name, { newTab });
      close();
    } else if (mode === 'command') {
      runCommand(commandResults[target.index]);
    }
  }

  function selectFile(item: FileHit, event?: MouseEvent): void {
    const newTab = newTabForClick(event);
    onselect?.({ type: 'file', value: item.filename });
    openHit(item, newTab);
    close();
  }

  /** Open a file hit: notes resolve by filename (caudex, handles zombie-create);
   *  plain files open by path (not in caudex). */
  function openHit(item: FileHit, newTab: boolean): void {
    if (item.file) navigate.openFilePath(item.uri, item.filename, { newTab });
    else navigate.openByFilename(item.filename, { newTab });
  }

  function selectContent(item: SearchFile, event?: MouseEvent): void {
    const newTab = newTabForClick(event);
    onselect?.({ type: 'content', value: item.uri });
    navigate.openFilePath(item.uri, item.name, { newTab });
    close();
  }

  function close(): void {
    isOpen = false;
    onclose?.();
  }

</script>

{#if isOpen}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="modal-backdrop" onclick={close}></div>
  <div class="modal-shell wizard-container">
    <div class="wizard-input-row">
      <input
        class="wizard-input"
        class:has-count={resultCount > 0}
        type="text"
        placeholder={createPicking ? 'Type filename...' : 'Open file...'}
        bind:value={query}
        bind:this={inputEl}
        onkeydown={onKeydown}
        spellcheck="false"
        autocomplete="off"
        autocorrect="off"
        autocapitalize="off"
      />
      {#if resultCount > 0}
        <!-- found-items counter (current / total) — the Wizard is keyboard-navigable, so a
             position indicator fits, unlike the flat vault Search (which shows just a count).
             Sits on the right edge of the input rather than in its own row. -->
        <span class="wizard-count">{(highlightedIndex >= 0 ? highlightedIndex : 0) + 1} / {resultCount}</span>
      {/if}
    </div>
    <div class="wizard-results" class:is-empty={resultsEmpty}>
      {#if createPicking}
        <!-- template picker: choose the doctype to create the typed name as -->
        <div class="wizard-create-title">Create “{createName || 'untitled'}” as…</div>
        {#each createDoctypes as dt, i (dt.name)}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            class="wizard-item"
            class:highlighted={i === highlightedIndex}
            onmouseenter={() => { hoveredIndex = i; }}
            onmouseleave={() => { hoveredIndex = -1; }}
            onclick={(e) => doCreate(dt.name, newTabForClick(e))}
          >
            <span class="wizard-item-dot doctype-dot" style="background-color: {dt.opts.color ?? 'var(--wb-node-doc)'};"></span>
            {#if dt.opts.icon}<span class="wizard-item-icon">{dt.opts.icon}</span>{/if}
            <span class="wizard-item-filename">{dt.name}</span>
            <span class="wizard-item-preview">{createTarget(dt.opts)}</span>
          </div>
        {/each}
        {#if createError}<p class="placeholder wizard-create-error">{createError}</p>{/if}
      {:else if mode === 'file'}
        {#if !searchTerm.trim()}
          <!-- empty state: no prompt needed, hints bar explains prefixes -->
        {:else if fileResults.length === 0}
          <p class="placeholder">No files found</p>
        {:else}
          {#each fileResults as item, i (item.uri || item.filename)}
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div
              class="wizard-item"
              class:highlighted={i === highlightedIndex}
              class:zombie={item.zombie}
              style={doctypeHoverStyle(synth.config, item.filename, item.zombie, $isDark)}
              onmouseenter={() => { hoveredIndex = i; }}
              onmouseleave={() => { hoveredIndex = -1; }}
              onclick={(e) => selectFile(item, e)}
            >
              {#if item.file}
                <!-- non-markdown file: not a graph node, so a plain marker (no NodeLink) -->
                <span class="wizard-item-dot dot-file" title="File"></span>
              {:else}
                <!-- note/zombie: the dot jumps to the graph, centered on this node.
                     Node resolves the doctype color (matches knowtree/Context dots). -->
                <NodeLink filename={item.filename} onnavigate={close}>
                  <Node filename={item.filename} isZombie={item.zombie} />
                </NodeLink>
              {/if}
              <span class="wizard-item-filename">{item.filename}</span>
              {#if item.zombie}<span class="wizard-item-tag">＋ create</span>{/if}
            </div>
          {/each}
        {/if}

      {:else if mode === 'content'}
        {#if searchError}<p class="wizard-error" role="status">{searchError}</p>{/if}
        {#if !searchTerm.trim()}
          <p class="placeholder">Type to search file content</p>
        {:else if contentResults.length === 0 && !searchError}
          <p class="placeholder">No results found</p>
        {:else}
          {#each contentResults as result, i (result.uri)}
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div
              class="wizard-item"
              class:highlighted={i === highlightedIndex}
              onmouseenter={() => { hoveredIndex = i; }}
              onmouseleave={() => { hoveredIndex = -1; }}
              onclick={(e) => selectContent(result, e)}
            >
              <span class="wizard-item-filename">{result.name}</span>
              {#if result.matches[0]}
                <span class="wizard-item-preview">{result.matches[0].lineText.trim()}</span>
              {/if}
            </div>
          {/each}
        {/if}

      {:else if mode === 'metadata'}
        {#if searchError}<p class="wizard-error" role="status">{searchError}</p>{/if}
        {#if !searchTerm.trim()}
          <p class="placeholder">Type to search metadata</p>
        {:else if metadataResults.length === 0 && !searchError}
          <p class="placeholder">No results found</p>
        {:else}
          {#each metadataResults as result, i (result.uri)}
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div
              class="wizard-item"
              class:highlighted={i === highlightedIndex}
              onmouseenter={() => { hoveredIndex = i; }}
              onmouseleave={() => { hoveredIndex = -1; }}
              onclick={(e) => selectContent(result, e)}
            >
              <span class="wizard-item-filename">{result.name}</span>
              {#if result.matches[0]}
                <span class="wizard-item-preview">{result.matches[0].lineText.trim()}</span>
              {/if}
            </div>
          {/each}
        {/if}

      {:else if mode === 'command'}
        {#if commandResults.length === 0}
          <p class="placeholder">{searchTerm.trim() ? 'No matching commands' : 'Type to filter commands'}</p>
        {:else}
          {#each commandResults as cmd, i (cmd.id)}
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div
              class="wizard-item"
              class:highlighted={highlightedIndex === i}
              onclick={() => runCommand(cmd)}
              onmouseenter={() => { hoveredIndex = i; selectedIndex = i; }}
            >
              <span class="cmd-title">{cmd.title}</span>
              {#if cmd.id === 'wizard.jot'}<span class="wizard-item-preview">{JOT_HINT}</span>{/if}
              {#if cmd.hotkey}
                <kbd class="cmd-hotkey">{cmd.hotkey}</kbd>
              {/if}
            </div>
          {/each}
        {/if}
      {/if}
    </div>
    {#if !createPicking && mode === 'file'}
      <!-- pinned "Create new document" footer: below the results, above the hints bar;
           the terminal slot in the round-robin nav (Up from the input wraps here). -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="wizard-item wizard-create-footer"
        class:no-divider={resultsEmpty}
        class:highlighted={highlightedIndex === fileResults.length}
        onmouseenter={() => { hoveredIndex = fileResults.length; }}
        onmouseleave={() => { hoveredIndex = -1; }}
        onclick={() => startCreate(false)}
      >
        <span class="wizard-create-plus">＋</span>
        <span class="wizard-item-filename">
          {#if autoDoctype}
            Create {autoDoctype.doctype} “{searchTerm.trim().slice(autoDoctype.prefix.length)}”
          {:else}
            Create new document{searchTerm.trim() ? ` “${searchTerm.trim()}”` : ''}
          {/if}
        </span>
      </div>
    {/if}
    <div class="wizard-hints">
      {#if createPicking}
        <span class="hint"><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
        <span class="hint-sep">·</span>
        <span class="hint"><kbd>↵</kbd> create</span>
        <span class="hint-sep">·</span>
        <span class="hint"><kbd>esc</kbd> back</span>
      {:else}
        <span class="hint"><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
        <span class="hint-sep">·</span>
        <span class="hint"><kbd>↵</kbd> open</span>
        <span class="hint-sep">·</span>
        <span class="hint"><kbd>{formatCombo('Cmd')}</kbd><kbd>↵</kbd> {plainOpensNewTab ? 'current tab' : 'new tab'}</span>
        <span class="hint-sep">·</span>
        <span class="hint">content <kbd>?</kbd></span>
        <span class="hint-sep">·</span>
        <span class="hint">meta <kbd>@</kbd></span>
        <span class="hint-sep">·</span>
        <span class="hint">cmd <kbd>&gt;</kbd></span>
      {/if}
    </div>
  </div>
{/if}

<style>
  /* rides the app-level .modal-backdrop/.modal-shell (app.css); the wizard
     floats HIGH (top 20%, spotlight-style) instead of dead-center */

  .wizard-container {
    top: 20%;
    transform: translateX(-50%);
    width: 500px;
    max-width: 90vw;
    animation: wizard-float-down 0.2s ease-out;
  }

  @keyframes wizard-float-down {
    from {
      opacity: 0;
      transform: translateX(-50%) translateY(-40px);
    }
    to {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }
  }

  .wizard-input-row {
    position: relative;
  }

  .wizard-input {
    width: 100%;
    padding: 12px 16px;
    font-size: 1em;
    background: var(--wb-box-background);
    color: inherit;
    border: none;
    border-bottom: 1px solid var(--wb-accent-color-light);
    outline: none;
    box-sizing: border-box;
  }

  /* reserve room so a long query doesn't run under the counter */
  .wizard-input.has-count {
    padding-right: 60px;
  }

  /* found-items counter, pinned to the right edge of the input */
  .wizard-count {
    position: absolute;
    top: 50%;
    right: 16px;
    transform: translateY(-50%);
    font-size: 0.72em;
    color: var(--wb-accent-text-color);
    pointer-events: none;
  }

  .wizard-results {
    max-height: 300px;
    overflow-y: auto;
    padding: 4px;
  }

  /* no rows to show (file mode, empty query) — drop the padding so the create
     row sits flush under the search field instead of across an empty strip. */
  .wizard-results.is-empty {
    padding: 0;
  }

  .wizard-error {
    color: var(--wb-syntax-error);
    font-size: 0.85em;
    padding: 8px;
    margin: 0;
  }

  .placeholder {
    color: var(--wb-accent-text-color);
    font-size: 0.85em;
    font-style: italic;
    padding: 8px;
    margin: 0;
  }

  .wizard-item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 6px 12px;
    background: none;
    border: none;
    border-radius: 6px;
    color: var(--wb-text-color);
    font-size: 0.85em;
    text-align: left;
    cursor: pointer;
  }

  .wizard-item:hover,
  .wizard-item.highlighted {
    background-color: var(--wb-hover-bg);
  }

  /* hover / keyboard-highlight tints the filename to its doctype color (falls back to
     the link color; zombies carry no doctype → keep the fallback) */
  .wizard-item:hover .wizard-item-filename,
  .wizard-item.highlighted .wizard-item-filename {
    color: var(--hover-doctype, var(--wb-syntax-wiki));
  }

  /* status dot — matches the context views. Wrapped in NodeLink for notes so a
     click jumps to the graph (dot-file is a plain marker for non-graph files). */
  .wizard-item-dot {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .wizard-item-dot::after {
    content: '';
    width: 5px;
    height: 5px;
    border-radius: 50%;
  }

  .wizard-item-dot.dot-file::after {
    background-color: var(--wb-accent-text-color);
    opacity: 0.4;
  }

  .cmd-title {
    flex: 1;
    min-width: 0;
  }

  .cmd-hotkey {
    flex-shrink: 0;
    font-size: 0.75em;
    font-family: monospace;
    padding: 2px 6px;
    border-radius: 4px;
    background-color: var(--wb-background-accent-color);
    border: 1px solid var(--wb-accent-color-light);
    color: var(--wb-accent-text-color);
  }

  .wizard-item-filename {
    flex-shrink: 0;
    font-weight: 500;
  }

  .wizard-item.zombie .wizard-item-filename {
    color: var(--wb-view-zombie);
  }

  .wizard-item-tag {
    margin-left: auto;
    flex-shrink: 0;
    font-size: 0.72em;
    font-weight: 600;
    padding: 1px 7px;
    border-radius: 10px;
    color: var(--wb-hover-color);
    border: 1px solid var(--wb-accent-color-light);
    background-color: var(--wb-background-accent-color);
    white-space: nowrap;
  }

  .wizard-item-preview {
    color: var(--wb-accent-text-color);
    font-size: 0.85em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    margin-left: auto;   /* right-align the path preview */
    padding-left: 8px;
    flex-shrink: 0;
  }

  /* ---- create-from-doctype ---- */
  .wizard-create-title {
    padding: 6px 12px 2px;
    font-size: 0.8em;
    color: var(--wb-accent-text-color);
  }
  .wizard-item-icon { flex-shrink: 0; font-size: 0.95em; }
  /* the picker's doctype dot is colored by the DOCTYPE (the note doesn't exist yet, so
     it can't resolve via a filename like the file-result dots). */
  .doctype-dot {
    width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0;
  }
  .wizard-create-error { color: var(--wb-syntax-invalid, #b91c1c); }

  /* pinned footer — sits between the scrollable results and the hints bar.
     the divider is a pseudo-element, not a border: the row carries the 6px
     wizard-item radius, which would round a real border-top's ends. */
  .wizard-create-footer {
    position: relative;
    color: var(--wb-view-link);
  }
  .wizard-create-footer::before {
    content: '';
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 1px;
    background: var(--wb-accent-color-light);
  }
  /* empty results: the search input's own divider already separates this row */
  .wizard-create-footer.no-divider::before {
    display: none;
  }
  .wizard-create-plus {
    flex-shrink: 0;
    width: 16px;
    text-align: center;
    color: var(--wb-syntax-wiki);
    font-weight: 600;
  }

  .wizard-hints {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 5px 12px;
    border-top: 1px solid var(--wb-accent-color-light);
    font-size: 0.7em;
    color: var(--wb-accent-text-color);
  }

  .hint kbd {
    background-color: var(--wb-accent-color-light);
    padding: 0 4px;
    border-radius: 3px;
    font-family: monospace;
    font-size: 1.1em;
  }

  .hint-sep {
    opacity: 0.4;
  }
</style>
