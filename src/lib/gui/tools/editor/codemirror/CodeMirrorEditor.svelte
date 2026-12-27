<script lang='ts'>
  import { kernel } from '@wikibonsai/synth-core';
  import { onMount, onDestroy } from 'svelte';
  import { get } from 'svelte/store';
  import type { Readable, Writable } from 'svelte/store';
  import { EditorState } from '@codemirror/state';
  import type { Line, StateEffectType } from '@codemirror/state';
  import { EditorView, keymap, lineNumbers, highlightActiveLineGutter, drawSelection, highlightWhitespace } from '@codemirror/view';
  import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
  import { acceptCompletion, closeBrackets, closeBracketsKeymap, completionStatus } from '@codemirror/autocomplete';
  import { search, highlightSelectionMatches } from '@codemirror/search';
  import { showMinimap } from '@replit/codemirror-minimap';
  import { syntaxHighlighting, bracketMatching, indentUnit } from '@codemirror/language';

  import { twine } from '@wikibonsai/synth-core';
  import { wikirefs } from '@wikibonsai/synth-core';
  import { embedMarkdown } from '../live/embed-source';

  import { createWikilinkPointerHandlers, type EditorContextAction } from './cm-wikilink-events';
  import { createCmScrollState, type CmScrollState } from './cm-scroll-state';
  import { reconfiguredState } from './cm-reconfigure';
  import { planContentSync, planSyncAction, minimalReplaceChange } from './content-sync';
  // the mode overlays: live/ (atomic + the WB layer, one bundle — this file
  // never touches atomic directly) and edit/ (the bare substrate)
  import { liveEditing, themeChangedEffect } from '../live';
  import { editMode } from '../edit';
  import { resolveLanguageExtensions } from './lang/resolve';
  import { wbHighlightStyle, editorTheme, selectionLineGutter } from './cm-theme';
  import { folding } from './cm-fold';
  import { hashtagHighlighter } from './cm-tags';
  import { wrapSelectionInput } from './cm-wrap-selection';
  import { formatKeymap, type EmphasisStyle } from './cm-format';
  import { searchHighlightField, setSearchHighlights, clearSearchHighlights } from './cm-search-highlights';
  import { handleSearchKeydown as _handleSearchKeydown, type SearchKeyContext } from './cm-search-panel';
  import { searchMatchCounter } from './cm-search-count';
  import { wikibonsai, caudexChangedEffect } from './lang';
  import { headerLinkGutter, referencedHeaderSlugs } from './cm-header-links';
  import { wikiCompletion } from './completion';
  import { refuseFileDrops } from './cm-file-drop';
  import { getCaudexSignals, getNavigate, getSettings, getVaultConfig, getSynth, getTheme, getEditorStatus, getEditorSearchHighlights, getToasts } from '$lib/gui/context';
  import { clearedEditorStatus, makeIsInvalidHeader } from '$lib/gui/state';
  import type { EditorFocusReq, EditorStatus, PendingJump, SearchHighlightSpan } from '$lib/gui/state';
  import type { ToastController } from '$lib/gui/interact/toast';
  import { getViewState, setViewState } from '$lib/gui/tools/tool-state';
  import { log } from '$lib/system/logger';
  import { hotkeys, matchesEvent, formatCombo, isRecording } from '$lib/gui/interact/hotkeys';
  import { useExternalLinks, type ExternalLinks } from '$lib/gui/interact/external-link';
  import FocusRunner from '$lib/gui/components/element/FocusRunner.svelte';

  const caudex = getCaudexSignals();
  const synth = getSynth();
  const theme: Writable<string> = getTheme();
  const navigate = getNavigate();
  const toasts: ToastController = getToasts();
  const pendingJump: Readable<PendingJump | null> = navigate.pendingJump;
  const editorFocusReq: Readable<EditorFocusReq> = navigate.editorFocusReq;
  const editorStatus: Writable<EditorStatus> = getEditorStatus();
  const editorSearchHighlights: Writable<SearchHighlightSpan[]> = getEditorSearchHighlights();
  const settings = getSettings();
  const config = getVaultConfig();
  // rendered-link opens route through the host shell, not window.open
  const externalLinks: ExternalLinks = useExternalLinks();
  // one descriptor for every ref surface (state from the index, doctype from the
  // live config chain); the editor projects it below instead of re-gating.
  const describe = synth.caudex.describeRef;

  // header slugs this doc is referenced by — drives the referenced-header gutter
  // marker. Live (reads caudex + this doc's node), rebuilt on caudexChangedEffect.
  const getReferencedHeaderSlugs = (): Set<string> => {
    const cdx = synth.caudex.inst();
    if (!cdx) return new Set<string>();
    const node = cdx.find('filename', twine.filename(filename));
    return node ? referencedHeaderSlugs(cdx, node.id) : new Set<string>();
  };

  // table-cell wikilinks live in WIDGET DOM — decorations can't reach them, so
  // zombie/doctype coloring lands as CLASSES in a post-update DOM pass, using
  // the same describe() resolution (and the same class conventions: the
  // injected `.doctype__<slug> … !important` rules pierce widget DOM).
  function decorateTableWikilinks(): void {
    if (!view || !synth.caudex.inst()) return;
    // the doctype-class prefix (`doctype__`), byte-identical to rendered anchors
    const doctypePrefix: string = wikirefs.buildClass('doctype', '');
    const els = view.dom.querySelectorAll<HTMLElement>('[data-wiki-fname]');
    for (const el of Array.from(els)) {
      const fname: string = el.dataset.wikiFname ?? '';
      if (!fname) continue;
      // idempotent: recompute from scratch — caudex state can change under us
      el.classList.remove('cm-wikilink-invalid');
      for (const cls of Array.from(el.classList)) {
        if (cls.startsWith(doctypePrefix)) el.classList.remove(cls);
      }
      const d = describe(fname);
      if (d.state !== kernel.TERM.CONCEPT.NODE.STATE.LIVE) {
        el.classList.add('cm-wikilink-invalid');
      } else if (d.type) {
        el.classList.add(wikirefs.buildClass('doctype', d.type));
      }
    }
  }

  // Search highlights imported from cm-search-highlights.ts

  interface Props {
    content?: string;
    filename?: string;
    itemId?: string;
    // live-edit mode (atomic-editor conceal/reveal + table widgets) — driven by
    // the host's per-tab edit/live/preview mode toggle
    livePreview?: boolean;
    // one tree level of indentation from `[lint]`: what the Tab key inserts
    indent?: string;
    // the preview's markdown-it render — live callout widgets ride it so they
    // match the preview pane 1:1 (github-alerts markup)
    renderMarkdown?: (mkdn: string) => string;
    onchange?: (content: string) => void;
    onhover?: (detail: { filename: string; x: number; y: number; header?: string | null } | null) => void;
    oncontextaction?: (detail: EditorContextAction) => void;
  }

  let { content = '', filename = '', itemId = '', livePreview = false, indent = '  ', renderMarkdown, onchange, onhover, oncontextaction }: Props = $props();

  // the tab this INSTANCE was created for. The tool host remounts the editor
  // per tab, but during the switch Svelte updates the OUTGOING instance's
  // props before teardown — so the destroy-time scroll save, keyed on the live
  // `itemId` prop, wrote the old file's offset under the NEW tab's id (the
  // "newly opened tab starts scrolled one viewport down" bug: it inherited the
  // previous file's position via the liveScrollTop fallback). View-state
  // identity must be the mount-time id; live props stay for content sync.
  // capturing the INITIAL value is the point
  // svelte-ignore state_referenced_locally
  const ownItemId: string = itemId;

  // scroll/caret state is keyed per FILE, not per tab slot: navstack replaces
  // swap the doc under one itemId, so slot-keyed state made every file passing
  // through a tab share (and clobber) one scroll entry. currentFilename updates
  // ONLY when the content-sync effect performs a live swap — never from raw
  // prop flips, which reach the outgoing instance during a tab switch.
  // capturing the INITIAL value is the point
  // svelte-ignore state_referenced_locally
  let currentFilename: string = filename;
  const scrollStateKey = (): string => 'file:' + currentFilename;

  let editorContainer: HTMLDivElement | undefined = $state();
  let view: EditorView | null = null;
  let updating: boolean = false;
  let currentExt: string = '';
  let mounted: boolean = $state(false);
  // focus-runner: a green light that runs around the editor border once when you
  // land in a doc via a new tab or a refocus. `runnerKey` bumps to replay it.
  let runnerKey: number = $state(0);

  function isMarkdownFile(fname: string): boolean {
    const ext: string = twine.getFileExt(fname);
    return ext === '' || ext === '.md' || ext === '.mkdn' || ext === '.markdown';
  }

  function createExtensions() {
    // language stack by file extension (yaml / toml / wiki-markdown) — see lang/resolve.ts
    const langExtensions = resolveLanguageExtensions(filename);

    const showLineNumbers: boolean = get(settings).showLineNumbers !== false;
    const showWhitespace: boolean = get(settings).showWhitespace === true;
    const autoCloseBrackets: boolean = get(settings).closeBrackets !== false;
    // which markers ⌘B / ⌘I insert — asterisks (default) or underscores, set independently
    const boldStyle: EmphasisStyle = get(settings).boldStyle === 'underscore' ? 'underscore' : 'star';
    const italicStyle: EmphasisStyle = get(settings).italicStyle === 'underscore' ? 'underscore' : 'star';
    // minimap (code-shape overview in the right gutter) — default on; opt out via settings
    const minimapEnabled: boolean = get(settings).showMinimap !== false;
    // folding (list items + headings/fences) — default on; opt out via settings
    const foldGutterEnabled: boolean = get(settings).showFoldGutter !== false;
    // live-edit mode: prop-driven by the host's edit/live/preview toggle
    const livePreviewEnabled: boolean = livePreview;

    return [
      ...(showLineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : []),
      // after lineNumbers so the chevrons sit to the RIGHT of the numbers
      ...(foldGutterEnabled ? folding() : []),
      // referenced-header marker, snug beside the fold carets (markdown only);
      // clicking it triggers the Rename Header refactor (same action as a right-click)
      ...(isMarkdownFile(filename) ? headerLinkGutter(
        getReferencedHeaderSlugs,
        (text: string, event: MouseEvent): void =>
          oncontextaction?.({ type: 'header', text, filename: twine.filename(filename), x: event.clientX, y: event.clientY }),
      ) : []),
      ...(showWhitespace ? [highlightWhitespace()] : []),
      drawSelection(),
      bracketMatching(),
      ...(autoCloseBrackets ? [closeBrackets()] : []),
      // type an emphasis marker over a selection → wrap it (E2); independent of
      // the auto-close-brackets setting, and never auto-closes on a bare cursor
      wrapSelectionInput(),
      history(),
      search({ top: true }),
      searchMatchCounter(),
      highlightSelectionMatches(),
      ...langExtensions,
      syntaxHighlighting(wbHighlightStyle),
      ...(isMarkdownFile(filename) ? [
        hashtagHighlighter,
        wikibonsai({
          // zombie styling + doctype both PROJECT the one descriptor (no re-gating).
          // classification is index STATE, not uri-truthiness — the old `!getUri`
          // gate misread a live-but-uri-less node as zombie. non-live (zombie/void)
          // → zombie style; doctype is live-only, from the same live config chain the
          // renderer uses. gated on scan-complete; rebuilds on caudexChangedEffect.
          isZombie: (fname: string): boolean =>
            synth.caudex.inst() ? describe(fname).state !== kernel.TERM.CONCEPT.NODE.STATE.LIVE : false,
          // header-level zombie: the file is live but the #fragment matches none of its
          // indexed headings — caudex CONTENTS via the shared classifier, not node state.
          isInvalidHeader: makeIsInvalidHeader(() => synth.caudex.inst()),
          resolveDocType: (fname: string): string | undefined =>
            synth.caudex.inst() ? describe(fname).type ?? undefined : undefined,
        }),
        wikiCompletion(() => synth.caudex.inst(), () => synth.config.headerFormat()),
        // MODE overlay last in the markdown set so the WB plugins' decorations
        // (zombie/doctype coloring, type tokens) keep precedence on their spans;
        // edit = bare substrate, live = the liveEditing() bundle
        ...(livePreviewEnabled ? [
          ...liveEditing({
            onLinkClick: externalLinks.open,
            // a labelled link's dead fragment materializes after the label
            isInvalidHeader: makeIsInvalidHeader(() => synth.caudex.inst()),
            renderMarkdown,
            embedSource: (fname: string, header?: string): string | null =>
              embedMarkdown(fname, (f: string): string | null => synth.caudex.describeRef(f).uri, synth.caudex.fileContents(), header),
            // live-mode title rendering: a resolved [[target]] shows its title. null keeps
            // the raw text — a zombie/void target (greyed by the wikibonsai plugin), or when
            // the label already equals the filename (title == filename, or filename mode).
            linkLabel: (target: string): { label: string; doctype: string } | null => {
              const d = describe(target);
              if (d.state !== kernel.TERM.CONCEPT.NODE.STATE.LIVE) return null;
              const label: string = wikirefs.getHtmlTextResolver(() => d.title, () => (get(settings) as { wikilinks?: { linkDisplay?: wikirefs.HtmlTextMode } }).wikilinks?.linkDisplay)(target);
              if (label === target) return null;
              return { label, doctype: d.type ?? '' };
            },
          }),
          // re-color table-cell wikilinks (zombie/doctype classes) after any
          // update that could rebuild table widgets or change link state; rAF
          // because widget DOM lands after the state update
          EditorView.updateListener.of((u) => {
            // (cast: caudexChangedEffect is exported with the instance type —
            //  same pre-existing mistype the .of() call site works around)
            if (u.docChanged || u.viewportChanged || u.selectionSet
                || u.transactions.some(tr => tr.effects.some(e => e.is(caudexChangedEffect as unknown as StateEffectType<unknown>)))) {
              requestAnimationFrame(decorateTableWikilinks);
            }
          }),
        ] : editMode()),
      ] : []),
      EditorView.lineWrapping,
      ...(minimapEnabled ? [showMinimap.of({
        create: (_v: EditorView) => ({ dom: document.createElement('div') }),
        displayText: 'blocks',
        showOverlay: 'always',
      })] : []),
      keymap.of([
        // Tab: accept completion if active, otherwise indent
        { key: 'Tab', run: acceptCompletion },
        ...(autoCloseBrackets ? closeBracketsKeymap : []),
        // ⌘B / ⌘I / ⌘E emphasis toggles (before defaultKeymap — it binds none of these)
        ...formatKeymap(boldStyle, italicStyle),
        ...defaultKeymap,
        ...historyKeymap,
        indentWithTab,
      ]),
      indentUnit.of(indent),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !updating) {
          const newContent: string = update.state.doc.toString();
          onchange?.(newContent);
        }
        // update status bar on cursor move or doc change
        if (update.selectionSet || update.docChanged) {
          updateEditorStatus(update.view);
        }
      }),
      // click-to-follow / hover-preview / context-menu / hover-dismiss (see cm-wikilink-events)
      EditorView.domEventHandlers(wikiPointer.domHandlers),
      // a file dropped on the note leaves it as it is and says where files go
      refuseFileDrops(toasts.notify),
      searchHighlightField,
      selectionLineGutter,
      editorTheme,
    ];
  }

  const searchKeyCtx: SearchKeyContext = {
    getView: () => view,
    getContainer: () => editorContainer,
    isRecording: () => get(isRecording),
    matchesEvent,
    getKey: hotkeys.getKey.bind(hotkeys),
    formatCombo,
    isCompletionActive: () => !!view && completionStatus(view.state) !== null,
  };

  function handleSearchKeydown(event: KeyboardEvent): void {
    _handleSearchKeydown(event, searchKeyCtx);
  }

  function updateEditorStatus(v: EditorView): void {
    const state = v.state;
    const cursor = state.selection.main.head;
    const line = state.doc.lineAt(cursor);
    editorStatus.set({
      itemId: ownItemId,
      cursorLine: line.number,
      cursorCol: cursor - line.from + 1,
      filename: twine.basename(filename),
      filepath: filename,
      isDirty: false, // managed by documents store, not here
    });
  }

  // scroll + caret persistence (see cm-scroll-state.ts) — the component keeps only
  // the listener wiring (onMount add / onDestroy cancel+save+remove).
  const scroll: CmScrollState = createCmScrollState({
    getView: () => view,
    getKey: () => (currentFilename ? scrollStateKey() : null),
    getSaved: (key) => getViewState(key),
    setSaved: (key, partial) => setViewState(key, partial),
    log: (...args) => log.scope('editor').debug(...args),
  });

  // wikilink pointer interactions (see cm-wikilink-events) — thin wrappers read the
  // live props / navigate so the once-built handlers stay current.
  const wikiPointer = createWikilinkPointerHandlers({
    openByFilename: (fname, opts) => navigate.openByFilename(fname, opts),
    onhover: (detail) => onhover?.(detail),
    oncontextaction: (action) => oncontextaction?.(action),
    getFilename: () => twine.filename(filename),  // owning file of a right-clicked `# heading`
  });

  onMount(() => {
    if (!editorContainer) return;
    currentExt = twine.getFileExt(filename);

    // restore the saved caret so a focus() on (re)activation reveals where the reader
    // left off — NOT pos 0 (the top). The tool host remounts this editor on
    // every tab switch, so without this each switch snaps to the top.
    const savedHead: number | undefined = scroll.savedHead(content.length);

    // the tool host remounts this editor on every tab switch — a full
    // teardown + EditorState rebuild + lezer reparse of the whole open doc. Time it
    // so tab-switch nav lag can be split into "editor rebuild" vs. peripheral fan-out.
    const stopMount = log.scope('editor').time('remount');
    const state: EditorState = EditorState.create({
      doc: content,
      selection: savedHead != null ? { anchor: savedHead } : undefined,
      extensions: createExtensions(),
    });

    view = new EditorView({
      state,
      parent: editorContainer,
    });
    stopMount(`${content.length} chars`);
    // report the restored caret at once: the status bar shows this tab's cursor before any edit or focus
    updateEditorStatus(view);

    // save scroll on every scroll event (debounced) so state is always current
    view.scrollDOM.addEventListener('scroll', scroll.onScroll);

    // table-cell wikilinks (atomic's widget, patched cell tokens): CAPTURE
    // phase — the widget's own delegated handlers (enter-cell-editing) run
    // before any bubble-phase handler, so plain-click navigation must beat
    // them here. stopPropagation keeps the cell from entering edit mode.
    view.dom.addEventListener('mousedown', wikiPointer.handleTableWikilinkPress, true);

    // Cmd+F / Cmd+Option+F / Escape — document-level capture to intercept
    // before CM6's internal search panel handler consumes the events
    document.addEventListener('keydown', handleSearchKeydown, true);

    // restore the saved scroll offset once CM6 has laid out (see cm-scroll-state).
    scroll.restore();
    // initial zombie/doctype pass over any table-cell wikilinks already rendered
    requestAnimationFrame(decorateTableWikilinks);
    mounted = true;
  });

  onDestroy(() => {
    scroll.cancelPending();
    scroll.save();
    // the status bar drops this tab's cursor, unless a later editor already reported its own
    if (get(editorStatus).itemId === ownItemId) editorStatus.set(clearedEditorStatus());
    document.removeEventListener('keydown', handleSearchKeydown, true);
    view?.dom.removeEventListener('mousedown', wikiPointer.handleTableWikilinkPress, true);
    if (view) {
      view.scrollDOM.removeEventListener('scroll', scroll.onScroll);
    }
    view?.destroy();
    view = null;
  });

  // rebuild decorations when caudex index changes (zombie state) OR the vault config
  // changes (doctype color/assignment edits in t.doc.toml) — the latter re-runs
  // resolveDocType + docTypeColor so wikilink syntax colors update live.
  const caudexRevision = caudex.revision;
  $effect(() => {
    const _rev = $caudexRevision;
    const _cfg = $config;
    if (view) {
      view.dispatch({ effects: caudexChangedEffect.of(null) });
    }
  });

  // a theme switch redraws live mode's mermaid diagrams in the new theme's colors
  $effect(() => {
    const _theme: string = $theme;
    if (view) {
      view.dispatch({ effects: themeChangedEffect.of(null) });
    }
  });

  // rebuild editor when file type changes (e.g. .md → .toml)
  $effect(() => {
    const newExt: string = twine.getFileExt(filename);
    if (view && newExt !== currentExt) {
      currentExt = newExt;
      view.setState(reconfiguredState(view.state, createExtensions()));
    }
  });

  // rebuild editor when a gutter/decoration setting changes (line numbers, whitespace,
  // auto-close brackets, minimap) or the host flips the live-edit mode prop
  let lastShowLineNumbers: boolean = get(settings).showLineNumbers !== false;
  let lastShowWhitespace: boolean = get(settings).showWhitespace === true;
  let lastCloseBrackets: boolean = get(settings).closeBrackets !== false;
  let lastShowMinimap: boolean = get(settings).showMinimap !== false;
  let lastShowFoldGutter: boolean = get(settings).showFoldGutter !== false;
  // prev-tracker seeded from the initial prop; the effect below diffs against it
  // svelte-ignore state_referenced_locally
  let lastLivePreview: boolean = livePreview;
  let lastEmphasis: string = `${get(settings).boldStyle ?? 'star'}/${get(settings).italicStyle ?? 'star'}`;
  $effect(() => {
    const showNums: boolean = $settings.showLineNumbers !== false;
    const showWs: boolean = $settings.showWhitespace === true;
    const closeBr: boolean = $settings.closeBrackets !== false;
    const showMm: boolean = $settings.showMinimap !== false;
    const showFold: boolean = $settings.showFoldGutter !== false;
    const livePv: boolean = livePreview;
    const emph: string = `${$settings.boldStyle ?? 'star'}/${$settings.italicStyle ?? 'star'}`;
    if (view && (showNums !== lastShowLineNumbers || showWs !== lastShowWhitespace || closeBr !== lastCloseBrackets || showMm !== lastShowMinimap || showFold !== lastShowFoldGutter || livePv !== lastLivePreview || emph !== lastEmphasis)) {
      lastShowLineNumbers = showNums;
      lastShowWhitespace = showWs;
      lastCloseBrackets = closeBr;
      lastShowMinimap = showMm;
      lastShowFoldGutter = showFold;
      lastLivePreview = livePv;
      lastEmphasis = emph;
      view.setState(reconfiguredState(view.state, createExtensions()));
    }
  });

  // scroll to line when requested by outline / search / tags, but ONLY when the jump targets
  // THIS editor's item: navigation hands it out once (takeJump), so a non-target pane leaves it
  // and a remount does not replay it
  $effect(() => {
    if (!$pendingJump || !view) return;
    const jumpLine: number | null = navigate.takeJump(ownItemId);
    if (jumpLine !== null) {
      // a stale line (the doc shrank since the outline or search read it) lands on the last line
      const line: Line = view.state.doc.line(Math.min(jumpLine, view.state.doc.lines));
      // move the cursor AND scroll the target to the top of the editor's own scroller in ONE
      // dispatch. CM's scrollIntoView is virtualization-aware — coordsAtPos was unreliable for
      // a line far outside the rendered viewport (jumping to the top while scrolled to the
      // bottom stopped short), and this scrolls scrollDOM only, never ancestors.
      view.dispatch({
        selection: { anchor: line.from },
        effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 60 }),
      });
      view.focus();
    }
  });

  // navigation-initiated focus: land the cursor in this doc (green cursor /
  // active-line only render while the editor is `.cm-focused`). `n` bumps so a
  // repeat request to the same tab re-fires.
  $effect(() => {
    if ($editorFocusReq.itemId !== ownItemId || !mounted || !view) return;
    const req: EditorFocusReq | null = navigate.takeEditorFocus(ownItemId);
    if (!req) return;
    // tree/list opens set focus:false — reveal the note + play the runner, but
    // leave keyboard focus in the pane the user is navigating (no caret grab).
    if (req.focus !== false) {
      // focus lands the caret — restored in onMount to the saved position, so it does
      // NOT jump to the top. Re-assert the saved scroll offset afterward so the
      // reader's position wins over any caret-reveal scroll (idempotent, see helper).
      view.focus();
      scroll.restore();
    }
    // navigation hands the runner out once, so a later remount of this same tab doesn't replay it
    if (req.kind === 'refocus' || req.kind === 'open') runnerKey += 1;
  });

  // apply search highlights from search view
  $effect(() => {
    const spans: SearchHighlightSpan[] = $editorSearchHighlights;
    if (!view) return;
    if (spans.length === 0) {
      view.dispatch({ effects: clearSearchHighlights.of(null) });
      return;
    }
    view.dispatch({ effects: setSearchHighlights.of(spans) });
  });

  // clear search highlights on any click in the editor
  function handleEditorClick(): void {
    if ($editorSearchHighlights.length > 0) {
      editorSearchHighlights.set([]);
    }
  }

  // sync incoming content prop → editor when a tab is reused in place (navstack,
  // wikilink-follow-replace) — the per-tab remount only fires on a
  // tab SWITCH, not when the same tab's document is replaced.
  // svelte-ignore state_referenced_locally
  let lastFilename: string = filename;
  $effect(() => {
    // read reactive inputs FIRST so the effect stays subscribed to them. guarding
    // (`!mounted`/`!view`) before reading `content` unsubscribes the effect and it
    // never re-runs → frozen editor content on replace (2026-06-29 regression).
    const incoming: string = content;
    const fname: string = filename;
    if (!mounted || !view) return;
    const plan = planContentSync(incoming, view.state.doc.toString(), fname, lastFilename);
    const action = planSyncAction(plan, incoming, createExtensions);
    if (action.kind === 'none') return;
    lastFilename = fname;
    updating = true;
    if (action.kind === 'reset') {
      // navigated to a DIFFERENT file in the same tab — a fresh state RESETS the undo
      // history. A doc-diff dispatch would leave the swap (and the previous file's edits)
      // in history, so Cmd+Z pours the old file's content into the new file.
      // The OUTGOING file's scroll saves NOW, while the DOM is live (the per-tab
      // remount path saves at destroy; this in-place path never did — navstack
      // hops silently dropped positions). A pending debounced save must not fire
      // after the re-key (it would file the old scroll under the NEW file).
      scroll.save();
      scroll.cancelPending();
      currentExt = twine.getFileExt(fname);
      view.setState(action.state);
      // a fresh state fires no update: report the replaced document's cursor
      updateEditorStatus(view);
      view.scrollDOM.scrollTop = 0;
      scroll.resetShadows();
      // re-key to the INCOMING file and restore ITS saved position (navstack
      // back/forward returns to where you left the file, like a tab switch)
      currentFilename = fname;
      scroll.restore();
    } else {
      // same file, content replaced in place (an external disk change or the
      // save/auto-save round-trip syncing back normalized content) — keep the
      // view's history/cursor/selection. Dispatch the MINIMAL diff, not a
      // whole-doc replace: a full replace collapses CM's position mapping and
      // snaps the viewport (and caret) to the top; a small change far from the
      // viewport maps cleanly and the reader doesn't move.
      const change = minimalReplaceChange(view.state.doc.toString(), incoming);
      if (change) {
        view.dispatch({ changes: change });
      }
    }
    updating = false;
  });
</script>

<div class="cm-wrap">
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="cm-container" bind:this={editorContainer} onclick={handleEditorClick}></div>
  <FocusRunner token={runnerKey} />
</div>

<style>
  .cm-wrap {
    position: relative;
    height: 100%;
    width: 100%;
    overflow: hidden;
  }

  .cm-container {
    height: 100%;
    width: 100%;
    overflow: hidden;
  }

</style>
