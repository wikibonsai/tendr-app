<script lang="ts" module>
  // the graph warning toasts the user dismissed this session, shared by every graph
  const dismissedWarnings: Set<string> = new Set();
</script>

<script lang='ts'>
  import { onMount, onDestroy } from 'svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { get } from 'svelte/store';
  import type { Readable, Writable } from 'svelte/store';

  import { buildData, type GraphNode, type GraphLink } from '@wikibonsai/treehouze-viz/data';
  // TODO(prerelease): treehouze is a local file: dep with its built ESM dist committed
  // temporarily (treehouze commit 4abd034). Before deploying tendr-app / publishing
  // treehouze, revert that + depend on a published treehouze. See _roadmap--tech.md › treehouze.
  import { createTreeHouze, type CtrlOpts, type GraphWarning } from '@wikibonsai/treehouze-viz';
  import { twine } from '@wikibonsai/synth-core';

  import { caudexToGraphNodes } from './graph-data';
  import { sanitizeGraphCtrls, stripHoverPreviewCtrl } from './graph-ctrls';
  import { resolveGraphDim } from './graph-dim';
  import { graphHoverPreviewEnabled, makeNodeHoverHandler, setGraphHoverPreview } from './graph-hover';
  import { buildGraphColors, linkColorOrigins, type GraphColors, type GraphColorsDeps } from './graph-colors';
  import { createGraphWarningReport } from './graph-warning';
  import { positioned, centroid, edgesBetween } from './graph-center';
  import { createGraphRedraw } from './graph-redraw';
  import { getCaudexSignals, getDocuments, getNavigate, getPlatform, getSettings, getVaultConfig, getHover, getSynth, getToasts, getFocusItem, getTheme, getIsDark } from '$lib/gui/context';
  import type { Tool } from '$lib/gui/tools/tool-contract';
  import { useHost, type ToolHostCtx } from '$lib/gui/tools/tool-view-state.svelte';
  import { activateLink } from '$lib/gui/interact/wikilinks';
  import { graphFocus, graphEdgeFocus } from '$lib/gui/interact/nav/nav-graph';
  import { zenUrl } from '$lib/gui/zen';
  import ZenIcon from '$lib/gui/components/icons/ZenIcon.svelte';

  // the build-time graph model that flows caudex-extraction → buildData → treehouze
  // (the `{nodes,links}` wrapper the app-continuation plan calls for). NB: the RUNTIME
  // force-graph nodes read in centerOn* carry injected x/y/z + object endpoints, a
  // distinct shape off the (still-untyped) treehouze instance — those stay dynamic.
  type GraphData = { nodes: GraphNode[]; links: GraphLink[] };

  const caudexCtx = getCaudexSignals();
  const synth = getSynth();
  const theme: Writable<string> = getTheme();
  const isDark: Readable<boolean> = getIsDark();
  const documents = getDocuments();
  const navigate = getNavigate();
  const settings = getSettings();
  const config = getVaultConfig();
  const hover = getHover();
  const toasts = getToasts();
  const platform = getPlatform();
  // focusItemId (immediate) drives the pause-gate — the graph must resume the moment its
  // pane gains focus. deferredFocusItemId drives the glow/re-center (currentFilename), which
  // re-styles O(nodes+links) on nav → deferred off the nav critical path. See reactive/deferred.ts.
  const { focusItemId, deferredFocusItemId } = getFocusItem();
  // the host (a pane, or zen) names this view's tool: its id keys the hover gate.
  // zen hides the graph's own zen button, since the zen exit icon (same corner)
  // already covers getting back.
  const graphHost: ToolHostCtx | null = useHost();
  if (!graphHost) throw new Error('Graph view: mounted outside a ToolHost');
  const graphTool: Tool = graphHost.tool;
  const zen: boolean = graphHost.zen;
  import { log } from '$lib/system/logger';

  // relation-scoped signals the graph actually depends on: its edges are tree + web, so
  // rebuild only when one of those changes — NOT on prose-only edits (the global revision).
  const treeRevision = caudexCtx.treeRevision;
  const webRevision = caudexCtx.webRevision;
  // gate graph builds on this: it's true only once indexVault has finished building
  // the index (nodes AND resolved links/tree edges). Building mid-scan yields a
  // graph with nodes but no links. Mirrors Search's `caudex.ready` gate.
  const caudexReady = caudexCtx.ready;

  // a broken knowtree build means NO tree/fam edges — say so instead of silently
  // rendering a web-only graph (details live in the Knowtree view's error panel).
  // dismissible per breakage: the × hides it until the tree recovers; a NEW
  // breakage after a recovery shows it again.
  let treeBroken = $derived.by((): boolean => {
    const _trev = $treeRevision;
    return synth.caudex.knowtreeError() !== null;
  });
  let treeBrokenDismissed: boolean = $state(false);
  $effect(() => {
    if (!treeBroken) { treeBrokenDismissed = false; }
  });

  interface Props {
    activeItemId: string;
  }

  let { activeItemId }: Props = $props();

  let graphWrap: HTMLDivElement | undefined = $state();
  let graphDiv: HTMLDivElement | undefined = $state();
  let graphInstance: any = null;

  // NB: CROSS-SESSION coord persistence was removed 2026-09-04. treehouze's
  // saveState() stores coords in a 2D-normalized convention; restoring them into
  // the 3D dim on reopen produced a FLATTENED/narrow graph (2D coords have no
  // depth). It only ever affected tendr-app (treehouze's own demo lays out fresh
  // and is fine), and the code comment below always flagged the restore path as
  // "needs harness verification". drawPreserving() still keeps the IN-SESSION
  // layout stable across redraws (current-dim coords → no flatten); the graph
  // just lays out fresh on each open, like the standalone demo.

  // render-loop gating

  // treehouze's render loop runs every frame while the graph is open, competing with the
  // editor/multiplex. Pause it whenever the graph is NEITHER the focused view NOR under the
  // cursor: force-graph's pauseAnimation cancels interaction, but neither is possible then,
  // and pausing frees the main thread while you work elsewhere (e.g. typing). The focus
  // signal is the main perf case; cursor-over is a safety net so hover can't get stuck if a
  // graph interaction doesn't happen to move focus. Programmatic centers (centerOnFilename)
  // resume explicitly so they render even from an editor-side wikilink click.
  let cursorOverGraph: boolean = $state(false);
  let graphInstanceReady: boolean = $state(false);
  let graphRePauseTimer: ReturnType<typeof setTimeout> | null = null;
  // hold the render loop open until the force layout settles (see holdUntilSettled)
  let layoutSettling: boolean = $state(false);
  let graphShouldRun = $derived(($focusItemId === activeItemId) || cursorOverGraph);
  $effect(() => {
    const run: boolean = graphShouldRun || layoutSettling;
    const ready: boolean = graphInstanceReady;
    if (graphRePauseTimer) { clearTimeout(graphRePauseTimer); graphRePauseTimer = null; }
    if (!ready || !graphInstance) return;
    if (run) graphInstance.resumeRender?.();
    else graphInstance.pauseRender?.();
  });

  /**
   * Keep the render loop alive until the force layout settles after a draw().
   * Pausing right after a draw freezes the sim at its seed positions — in 2D the
   * seeds are d3's phyllotaxis disc, i.e. the "circle blob on reload" — and
   * force-graph's cooldown clock keeps running while paused, so a later resume can
   * find the engine already stopped with the blob frozen in place. Each draw()
   * rebuilds the force-graph instance, so re-attach after every draw call.
   */
  function holdUntilSettled(): void {
    const g = graphInstance?.graph;
    if (g?.onEngineStop) {
      layoutSettling = true;
      g.onEngineStop(() => { layoutSettling = false; });
    } else {
      layoutSettling = false; // vr/ar (A-Frame) — no pause hooks there anyway
    }
  }
  // Redirect the force-graph's own "enter VR" button (3d-force-graph-vr / A-Frame injects it
  // bottom-right when the VR dim mounts) to zen mode, instead of entering WebXR — which is
  // broken inside the Tauri multiplex. A-Frame injects the button asynchronously on scene
  // load; the old 3s poll MISSED slow (real-vault) mounts and left the button on A-Frame's
  // native WebXR path — a delegated capture listener on the wrap can't miss and survives
  // graph rebuilds. Idempotent: bound once per wrap.
  function wireVrButton(): void {
    if (!graphWrap || graphWrap.dataset.zenWired) return;
    graphWrap.dataset.zenWired = '1';
    graphWrap.addEventListener('click', (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest?.('.a-enter-vr-button, .a-enter-vr')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      goto(resolve(zenUrl(graphTool.id)));
    }, { capture: true });
  }

  // A-Frame's wasd-controls only fires when document.activeElement === <body>. Clicking the
  // graph (or having the editor focused in the multiplex) breaks that, so blur back to <body>
  // after the click settles — but never steal focus from the control-panel inputs/buttons.
  function onGraphPointerDown(e: PointerEvent): void {
    if ((e.target as HTMLElement).closest('input, select, textarea, button')) return;
    const dropFocus = () => (document.activeElement as HTMLElement | null)?.blur();
    dropFocus();                       // immediately — beat the first keystroke (editor race)
    requestAnimationFrame(dropFocus);  // again, in case the click re-focused the a-scene canvas
  }

  // get current focused filename
  let currentFilename = $derived.by(() => {
    const itemId: string = $deferredFocusItemId;
    if (!itemId) return '';
    const doc: MkdnDoc | undefined = $documents[itemId];
    if (!doc?.filename) return '';
    return twine.stripMdExt(doc.filename);
  });

  // graph data = caudex extraction (domain, ./graph-data) -> treehouze assembly (generic,
  // treehouze/data). The extraction reads kind/state/phase/doctype + edges into a plain
  // shape; treehouze resolves endpoints, wires neighbors, derives the tree from the `fam`
  // edges (treeDepth/treeParent/lineage), and prunes dangling edges. No knowtree needed —
  // the fam edges (from caudex node.children) already are the hierarchy.
  function graphData(): GraphData {
    const inputNodes = caudexToGraphNodes(
      synth.caudex.inst(),
      (filename: string, uri?: string) => synth.config.resolveDocType(filename, uri),
    );
    return buildData(inputNodes);
  }

  function cssVar(name: string): string {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  // color config = theme CSS vars + the vault's doctype/attr color maps (see graph-colors.ts)
  function graphColorsDeps(): GraphColorsDeps {
    return {
      cssVar,
      docTypeOpts: () => synth.config.docTypeOpts(),
      attrTypeMap: () => synth.config.attrTypeMap(),
      dark: $isDark,
    };
  }

  function readThemeColors(): GraphColors {
    return buildGraphColors(graphColorsDeps());
  }

  let treehouzeReady: boolean = $state(false);
  // reactive: flips true once the graph is drawn, so the graphFocus effect below
  // retries a pending recenter the moment the graph becomes ready (a node-link
  // click that just opened this view fires its request before the draw lands).
  let graphReady: boolean = $state(false);
  // the node the graph is currently centered on — glows gold (treehouze's
  // `current` node). Tracks the last center, whether driven by editor focus or a
  // NodeLink click in another view. Read live by the `current` predicate below,
  // so updating it + re-centering refreshes the glow.
  let glowId: string = $state('');
  let lastDrawnRevision: number = -1;

  /** Pan/zoom the graph onto the node whose id matches `filename` (a wikilink
   *  stem). Returns false if the graph or that node isn't positioned yet, so a
   *  caller can retry once the graph is ready. */
  function centerOnFilename(filename: string): boolean {
    if (!filename) return false;
    const gd: { nodes: any[] } | undefined = graphInstance?.graph?.graphData();
    if (!gd) return false;
    const node: any = gd.nodes.find((n: any) => n.id === filename);
    if (positioned(node)) {
      glowId = filename;          // this node becomes the glowing "current" node
      // treehouze owns per-dim follow: 2d centerAt, 3d cameraPosition, vr/ar rebuild
      // the glow + glide the aframe camera (treehouze >= 0.0.4).
      graphInstance.centerNode(node);
      // this may be driven from the editor (a wikilink click) while the graph is paused →
      // resume so the glide renders, then re-pause after it settles if still idle.
      graphInstance.resumeRender?.();
      if (graphRePauseTimer) clearTimeout(graphRePauseTimer);
      // re-pause just past the camera glide (treehouze centerSpeed = 1000ms). The old
      // 1600ms held the full-canvas redraw loop ~600ms after the camera already stopped —
      // pure wasted frames on a static graph (centerNode only pans; it doesn't reheat the
      // sim). Trim to glide + a small settle margin.
      graphRePauseTimer = setTimeout(() => {
        graphRePauseTimer = null;
        if (!graphShouldRun) graphInstance?.pauseRender?.();
      }, 1150);
      return true;
    }
    return false;
  }

  /** Center on a reftype GROUP's edges at a note (an EdgeLink click next to a
   *  context view's attr-type header). The camera move is treehouze's
   *  `centerLink` — `centerNode`'s stateless sibling for links (no link
   *  focus/hover state exists, and no node's glow changes); the app's POLICY
   *  half is picking the points: the link's source is the active note, its
   *  target the group's centroid (one real target = that link's midpoint,
   *  several = the spread's center). Returns false if the graph, the source, or
   *  every target is unpositioned, so a caller can retry once ready. */
  function centerOnEdges(source: string, targets: string[]): boolean {
    if (!source || targets.length === 0) return false;
    const gd: { nodes: any[] } | undefined = graphInstance?.graph?.graphData();
    if (!gd) return false;
    const src: any = gd.nodes.find((n: any) => n.id === source);
    const targetSet: Set<string> = new Set(targets);
    const found: any[] = gd.nodes.filter((n: any) => targetSet.has(n.id) && positioned(n));
    if (!positioned(src) || found.length === 0) return false;
    // POLICY (see graph-center.ts): source = the active note, target = the group centroid
    graphInstance.centerLink?.({ source: src, target: centroid(found) });
    // focus-runner pulse down the group's ACTUAL edges (either direction: fore
    // attrs run active -> target, back attrs target -> active) — treehouze
    // emits the particles in each link's own color
    const groupLinks: any[] = edgesBetween((gd as any).links ?? [], source, targetSet);
    if (get(settings).focusRunner !== false) graphInstance.runnerLinks?.(groupLinks);
    // same resume/re-pause dance as centerOnFilename, held open long enough for
    // the camera glide + the runner's short pulse
    graphInstance.resumeRender?.();
    if (graphRePauseTimer) clearTimeout(graphRePauseTimer);
    graphRePauseTimer = setTimeout(() => {
      graphRePauseTimer = null;
      if (!graphShouldRun) graphInstance?.pauseRender?.();
    }, 2200);
    return true;
  }

  onMount(() => {
    if (!graphWrap || !graphDiv) return;
    treehouzeReady = true;
  });

  // graph node hover → the universal HoverPreview card (ancestor/children bars, interactive
  // collapse, zombie→ZombieHint) via the shared hover service, same as every wikilink surface.
  // Replaces the old onNodePreview string tooltip (see graph-hover.ts / HoverHost.svelte).
  const onNodeHover = makeNodeHoverHandler(hover, graphTool.id);

  function initGraph(data: GraphData): void {
    if (!treehouzeReady || !graphWrap || !graphDiv || graphInstance) return;

    const theme = readThemeColors();
    // global graph control prefs (fix/follow/kind/dim/…) persisted in settings.json
    const savedCtrls: CtrlOpts =
      sanitizeGraphCtrls((get(settings) as Settings).views?.graph ?? {});
    graphInstance = createTreeHouze(graphWrap, graphDiv, {
      // glow the last-centered node (a NodeLink click or an editor focus);
      // fall back to the open file before anything has been centered.
      current: (node: any) => node.id === (glowId || currentFilename),
      colors: theme.colors,
      node: theme.node,
      link: theme.link,
      // strict type colors: almanac-declared only; uncolored types take the kind color
      linkpalette: false,
      // reftype chips = the almanac schema (declared wiki attrs), not vault sprawl
      linktypechips: 'schema',
      ctrls: {
        kind: 'hybrid',
        enabled: true,
        autosync: true,
        ...savedCtrls, // restore persisted control panel state
        // dim is SHARED across the pane <-> zen transition: zen inherits the persisted
        // dim (a 2D graph stays 2D in zen), rather than forcing VR. See resolveGraphDim.
        dim: resolveGraphDim(zen, savedCtrls.dim),
        // hybrid-3D layout style: force 'relief' (the flat-funnel-with-depth look). It's a
        // prototype, not a pane control, so pin it here past any stale persisted value.
        hybrid3d: 'relief',
        // seeds the app-defined 'preview' toggle below — NOT a views.graph pref: this is
        // the shared per-view hover gate (views.hover.Graph), placed after the savedCtrls
        // spread so a stale persisted views.graph.preview can never win.
        preview: graphHoverPreviewEnabled(get(settings) as Settings, graphTool),
      },
      onNodeHover,
      // preview off → fall back to treehouze's native node-name hover label (parity with
      // the old built-in preview toggle); kept in step by the settings→pane $effect below.
      hoverLabel: !graphHoverPreviewEnabled(get(settings) as Settings, graphTool),
      // the pane's 'preview' behavior toggle is APP-defined (treehouze just renders it):
      // flipping it writes the shared per-view hover gate — the same state behind the
      // settings modal's Graph toggle and the hover-service gate (the service reads it
      // from settings) — which gates the onNodeHover card above.
      customCtrls: [{
        tab: 'behavior',
        key: 'preview',
        label: 'preview',
        onChange: (v: unknown) => {
          settings.set(setGraphHoverPreview(get(settings) as Settings, graphTool, Boolean(v)));
        },
      }],
      // runs after treehouze's own click (center + shift-select)
      onClickNode: (node: any, event?: MouseEvent) => {
        if (node?.id) {
          // a plain click focuses the note's open tab, else opens per the "always open links in a
          // new tab" setting; Cmd/Ctrl-click skips that and inverts the setting (nav-file openFilePath)
          activateLink(event, node.id, (newTab) => navigate.openByFilename(node.id, { newTab }));
        }
      },
      // the control panel's "sync" button: treehouze's own sync redraws its internal
      // dataCache, a no-op for an app that owns its data, so rebuild from the live caudex.
      // (Coord save/restore via saveState()/loadState() is deferred: the web restore path
      // needs harness verification.)
      onSync: () => rebuildGraph(),
      onWarning: reportWarning,
      onCtrlChange: (ctrls: GraphViewSettings) => {
        // ignore emissions before the first draw completes: treehouze's control pane
        // can fire onAnyChange while updateCtrls applies the ctor opts, and persisting
        // that half-applied snapshot (e.g. `kind` still on treehouze's 'web' default)
        // would poison the NEXT reload's restore with a kind the user never chose.
        if (!graphReady) return;
        // The control-panel "VR" toggle switches treehouze into the VR dim (the A-Frame scene
        // renders in the pane); wire its force-graph "enter VR" button to zen. Persist the dim
        // (incl. 'vr') so returning from zen restores it.
        if (ctrls.dim === 'vr') wireVrButton();
        // persist control-panel toggles as global graph prefs (autosaved with settings);
        // 'preview' is stripped — its onChange above already persisted views.hover.Graph
        const cur = get(settings) as Settings;
        settings.set({ ...cur, views: { ...cur.views, graph: stripHoverPreviewCtrl(ctrls) } });
      },
    });
    graphInstanceReady = true;

    // the vr dim can also be ACTIVE FROM CONSTRUCTION (zen forces it; the pane
    // restores a persisted 'vr') — the onCtrlChange hook above only covers
    // interactive switches, so a session that OPENS in vr never wired the
    // enter-VR button (the long-standing "vr button dead in restored-vr
    // sessions" hole) nor the diagnostics. Wire both here too.
    const initialDim: string = resolveGraphDim(zen, savedCtrls.dim);
    if (initialDim === 'vr') wireVrButton();

    // NO cross-session loadState here (removed 2026-09-04): restoring saved
    // 2D-normalized coords into the 3D dim flattened the graph. Lay out fresh
    // (the standalone demo does the same); drawPreserving keeps it stable
    // in-session.
    graphInstance.draw(data);
    holdUntilSettled();
    graphReady = true;
  }

  /** A data-change redraw that PRESERVES the current layout + camera: snapshot
   *  the live positions/camera, prime them back, then draw. Existing nodes keep
   *  their place (seeded from the coord cache), new nodes lay out fresh, removed
   *  ones drop — instead of the whole blob re-simulating from zero. Every
   *  app-triggered redraw (autosync + the panel's sync button) goes through
   *  here; the first draw is initGraph's restore path above. */
  function drawPreserving(data: GraphData): void {
    const s = graphInstance.saveState?.();
    if (s) graphInstance.loadState({ camera: s.camera, coords: s.coords });
    graphInstance.draw(data);
  }

  // the redraw both app-triggered sites call: a draw that throws reaches the user as ONE
  // standing failure toast (not one per autosync tick) and the console gets the stack
  const redraw: (data: GraphData) => boolean = createGraphRedraw<GraphData>({
    draw: drawPreserving,
    failure: toasts.standing('graph-draw', 'Could not draw the graph'),
  });

  // a graph warning (a link color from t.attr.toml or the theme that is not a CSS color)
  // shows a toast naming the color and where it is set, and goes to the log at warn. The
  // toast opens t.attr.toml, and a dismissal holds for the session across every graph
  const reportWarning: (warning: GraphWarning) => void = createGraphWarningReport({
    toasts,
    log: log.scope('graph'),
    linkColorOrigins: () => linkColorOrigins(graphColorsDeps()),
    dismissed: dismissedWarnings,
    open: async (file: string): Promise<void> => {
      await navigate.openFilePath(await platform.path.join((get(settings) as Settings).path, file), file);
    },
  });

  // Rebuild the graph from the CURRENT caudex (fresh buildData) and redraw. Drives the
  // control panel's "sync" button (manual refresh) AND the auto-redraw effect when autosync
  // is on — the app owns data assembly, so this is the app's analog of vscode-tendr's
  // sync()/autosync()→re-fetch.
  function rebuildGraph(): void {
    if (!graphInstance) return;
    const data: GraphData = log.scope('graph').perf('buildData', () => graphData());
    if (data.nodes.length === 0) return;
    if (!redraw(data)) return;
    holdUntilSettled();
    graphReady = true;
    lastDrawnRevision = get(webRevision) + get(treeRevision);
  }

  onDestroy(() => {
    if (graphInstance?.graph) graphInstance.graph._destructor?.();
    graphInstance = null;
    graphInstanceReady = false;
    if (graphRePauseTimer) { clearTimeout(graphRePauseTimer); graphRePauseTimer = null; }
  });

  // center + glow the active node whenever it changes (live-follow). currentFilename is
  // sourced from the DEFERRED focus signal, so rapid tab-nav coalesces to a single center
  // at the destination instead of waking the render loop once per intermediate tab. At
  // large node counts centerOnFilename still costs a render burst while the graph is
  // visible — an accepted tradeoff for live-follow (see multiplex-nav profiling).
  $effect(() => {
    const filename: string = currentFilename;
    if (!filename || !graphInstance?.graph) return;
    // honor the control panel's Follow toggle: off → don't wake/center the graph on nav
    // (this is the ONLY consumer of isFollowActive — treehouze just stores it). Follow off
    // = fully snappy nav even with the graph visible; on = live-follow (render burst).
    if (graphInstance.isFollowActive === false) return;
    centerOnFilename(filename);
  });

  // keep the pane's 'preview' toggle in step with the shared hover gate (the settings
  // modal writes the same views.hover.Graph key). updateCtrls refreshes the rendered row
  // WITHOUT re-firing the toggle's onChange (treehouze contract), so the
  // pane→settings→pane round trip can't loop.
  $effect(() => {
    const on: boolean = graphHoverPreviewEnabled($settings as Settings, graphTool);
    const ready: boolean = graphInstanceReady;
    if (ready && graphInstance) {
      graphInstance.updateCtrls?.({ preview: on });
      // preview off → treehouze's native name tooltip takes over hover display.
      // optional-called (like resumeRender?.() above): a stale treehouze dist mid-sync
      // must degrade to "toggle lags" — not crash the whole view.
      graphInstance.updateHoverLabelActive?.(!on);
    }
  });

  // update graph colors when the theme OR the vault config changes (config carries the
  // doctype colors → node.type; a t.doc.toml edit must re-apply setColors on the canvas,
  // which — unlike CSS-driven surfaces — can't read the injected `--wb-doctype-*` vars).
  $effect(() => {
    // key on $theme (the palette key), not just $isDark: switching between two
    // themes in the SAME family (two darks / two lights) bumps $theme but leaves
    // $isDark unchanged, so an isDark-only dependency missed those and the canvas
    // kept stale colors until a tab switch re-inited the instance.
    const _theme: string = $theme;
    const _dark: boolean = $isDark;
    const _cfg = $config;
    if (!graphInstance) return;
    // wait a tick for CSS variables to update
    requestAnimationFrame(() => {
      const colors = readThemeColors();
      graphInstance.setColors(colors.colors, colors.node, colors.link);
    });
  });

  // buildData (O(n·m·depth)) used to run on EVERY $caudexRevision bump — a full
  // rebuild per keystroke while the graph view is open (a storm contributor). It reads
  // both tree structure AND web links, so there's no cheap relation-scoped signal to key
  // on (unlike Knowtree's treeRevision); until a `webRevision` exists, DEBOUNCE the
  // redraw so a burst of edits coalesces into one rebuild after typing settles.
  let graphRebuildTimer: ReturnType<typeof setTimeout> | null = null;
  const GRAPH_REBUILD_DEBOUNCE_MS = 250;

  // sync graph when caudex data changes or treehouze loads
  $effect(() => {
    // key on the graph's REAL inputs (tree + web edges), not the global revision — both
    // signals only increment, so their sum is a monotonic "graph changed" token that
    // ignores prose-only edits. Still debounced below to coalesce link-typing keystrokes.
    const rev: number = $webRevision + $treeRevision;
    const _ready: boolean = treehouzeReady;
    // hold off until the caudex index is fully populated. `ready` flips true (with
    // a revision bump) only after indexVault resolves links + tree edges, so gating
    // here prevents the "nodes but no links" graph from a mid-scan build. `ready`
    // is a dependency, so the graph (re)draws the moment the index becomes ready.
    const indexReady: boolean = $caudexReady;

    if (!_ready || !indexReady || !graphWrap || !graphDiv) return;

    if (!graphInstance) {
      // first paint: build immediately (no debounce)
      const data: GraphData = log.scope('graph').perf('buildData', () => graphData());
      if (data.nodes.length === 0) return;
      initGraph(data);
      lastDrawnRevision = rev;
    } else if (rev !== lastDrawnRevision && graphInstance.isAutoSyncActive !== false) {
      // only redraw when caudex data actually changed, not on remount — debounced so a
      // burst of edits triggers ONE rebuild after ~250ms of quiet (the latest rev wins).
      // Gated by the Autosync toggle: off → the graph freezes on edits until the user hits
      // the panel's "sync" button (rebuildGraph). Default (undefined/true) auto-redraws.
      if (graphRebuildTimer) clearTimeout(graphRebuildTimer);
      graphRebuildTimer = setTimeout(() => {
        graphRebuildTimer = null;
        if (!graphInstance) return;   // view may have been torn down while waiting
        const data: GraphData = log.scope('graph').perf('buildData', () => graphData());
        if (data.nodes.length === 0) return;
        if (!redraw(data)) return;   // the revision stays undrawn, so the next change retries
        holdUntilSettled();
        graphReady = true;
        lastDrawnRevision = rev;
      }, GRAPH_REBUILD_DEBOUNCE_MS);
    }
  });

  // recenter when a node-link (NodeLink) in another view requests it. The request
  // carries a bumping token, so clicking the same node twice still re-fires. Depends
  // on graphReady so a request that arrives before the graph is drawn (e.g. the click
  // just opened this view) applies as soon as the draw lands.
  $effect(() => {
    const req: { filename: string; n: number } = $graphFocus;
    const _ready: boolean = graphReady;
    if (!req.filename) return;
    centerOnFilename(req.filename);
  });

  // frame a reftype group's edges when an EdgeLink (the chip beside a context
  // view's attr-type header) requests it — same token/ready contract as the
  // node recenter above
  $effect(() => {
    const req: { source: string; targets: string[]; n: number } = $graphEdgeFocus;
    const _ready: boolean = graphReady;
    if (!req.source || req.targets.length === 0) return;
    centerOnEdges(req.source, req.targets);
  });
</script>

<!-- A-Frame's wasd-controls only captures keys when document.activeElement === <body>. The
     multiplex editor (CodeMirror), and the a-scene canvas on click, steal focus and kill VR
     nav — so on graph pointerdown drop focus back to <body> (after the click's own focus
     settles), leaving the control-panel inputs/buttons focusable. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="graph-view" class:zen-graph={zen} bind:this={graphWrap}
     onpointerdown={onGraphPointerDown}
     onpointerenter={() => cursorOverGraph = true}
     onpointerleave={() => cursorOverGraph = false}>
  {#if treeBroken && !treeBrokenDismissed}
    <div class="graph-tree-broken" title="fix the tree in the Knowtree view — its error panel has the details">
      <span>knowtree did not build — tree edges unavailable (web links only)</span>
      <button class="close-x graph-tree-broken-dismiss" aria-label="Dismiss"
        onclick={() => treeBrokenDismissed = true}>×</button>
    </div>
  {/if}
  <!-- top-left so it clears treehouze's control panel (pinned top-right); hidden in
       zen mode, where the exit icon already occupies this corner -->
  {#if !zen}
    <button class="graph-zen-btn" title="Zen mode" aria-label="Open graph in zen mode"
      onclick={() => goto(resolve(zenUrl(graphTool.id)))}>
      <ZenIcon />
    </button>
  {/if}
  <div class="graph-container" bind:this={graphDiv}></div>
</div>

<style>
  /* warn-toned (the knowtree status badge's warn tint), pinned bottom-left clear
     of treehouze's control panel (top-right) and the zen button (top-left) */
  .graph-tree-broken {
    position: absolute;
    bottom: 10px;
    left: 10px;
    z-index: var(--z-overlay-tool);
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 6px 4px 10px;
    border-radius: 4px;
    font-size: 0.75rem;
    color: var(--wb-accent-warn);
    background: var(--wb-background-accent-color);
    border: 1px solid color-mix(in srgb, var(--wb-accent-warn) 33%, transparent);
  }
  /* rides .close-x, but stays warn-tinted at rest to match its banner; the
     scoped rest-color would out-specify the global hover, so brighten here too.
     a square box keeps the hover circle round */
  .graph-tree-broken-dismiss {
    width: 18px;
    height: 18px;
    color: var(--wb-accent-warn);
    font-size: 0.9rem;
    line-height: 1;
  }
  .graph-tree-broken-dismiss:hover {
    color: var(--wb-text-color);
  }
  .graph-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    position: relative;
    overflow: hidden;
    background-color: var(--wb-textbox-color);
  }

  .graph-container {
    flex: 1;
    width: 100%;
    height: 100%;
    min-height: 0;
  }

  /* zen: the graph is already fullscreen, so hide A-Frame's "enter VR" / fullscreen
     buttons (bottom-right) — the zen exit icon covers getting back. */
  .graph-view.zen-graph :global(.a-enter-vr),
  .graph-view.zen-graph :global(.a-enter-ar),
  .graph-view.zen-graph :global(.a-fullscreen) {
    display: none !important;
  }

  /* floating zen icon — top-left, clear of treehouze's control panel (top-right).
     borderless: just the icon, muted, brightens on hover */
  .graph-zen-btn {
    position: absolute;
    top: 12px;
    left: 12px;
    z-index: var(--z-overlay-tool);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 4px;
    color: var(--wb-accent-text-color);
    background: none;
    border: none;
    cursor: pointer;
    opacity: 0.7;
  }
  .graph-zen-btn:hover {
    opacity: 1;
    color: var(--wb-hover-color);
  }

</style>
