<script lang="ts" module>
  /** the surface the harness hands back to the spec via `onapi` */
  export interface ContextHarnessApi {
    /** the root <div> the target renders into (query section headers, rows, etc.) */
    root: HTMLElement;
    /** how many times the mock's bulk phases() walk ran (pins one-walk-per-revision) */
    phasesCalls: () => number;
  }

  /** a minimal caudex node the mock returns from find()/get() */
  export interface MockNode {
    id: string;
    data: { filename: string };
    links: MockOcc[];
    embeds: MockOcc[];
    state: () => string;
  }
  export interface MockOcc {
    id: string;
    type?: string;
    header?: string;
    position?: number;
  }

  /** the small fixed dataset the mock caudex serves */
  export interface CaudexFixture {
    // filename -> node (find('filename', fn) + activeFilename resolution)
    nodes: Record<string, MockNode>;
    // active node id -> foreattrs result (type -> filenames)
    foreattrs: Record<string, string[]>;
    backattrs: Record<string, string[]>;
    // targetId -> back occurrences (each carries the source node id)
    backlinks: MockOcc[];
    backembeds: MockOcc[];
    // phase-view sets (filenames)
    spurs: string[];
    orphans: string[];
    isolates: string[];
    zombies: string[];
  }
</script>

<script lang="ts">
  import { setContext } from 'svelte';
  import { createDragDropIndicator } from '$lib/gui/state';
import { writable, type Writable } from 'svelte/store';

import { almanac } from '@wikibonsai/synth-core';
import type { kernel } from '@wikibonsai/synth-core';

import { CTX } from '$lib/gui/context';
import { rigFocusItem } from '../../../fixtures/focus-item';
import ContextRefs from '$lib/gui/tools/context/views/ContextRefs.svelte';
import ContextPhase from '$lib/gui/tools/context/views/ContextPhase.svelte';
  // ContextHarnessApi / CaudexFixture / MockNode / MockOcc are declared in the
  // <script module> block above — already in scope here, no import needed.

  interface Props {
    which: 'refs' | 'phase';
    activeItemId: string;
    // active FILE id: the harness's focus item starts on it, and the
    // deferredFocusItemId ContextRefs reads lags to it.
    activeFileId: string;
    lens?: 'fore' | 'back';
    fixture: CaudexFixture;
    onapi?: (api: ContextHarnessApi) => void;
  }

  let { which, activeItemId, activeFileId, lens = 'back', fixture, onapi }: Props = $props();

  // revision signals (writable, like the real caudex store)

  const revision: Writable<number> = writable(1);
  const treeRevision: Writable<number> = writable(1);
  const webRevision: Writable<number> = writable(1);

  // mock caudex core (only the methods the two views + their children call)

  // filename of a node id, and the filename union of a set of back/fore occurrences —
  // backs the aggregate backrefs()/forerefs() below (caudex folds attr+link+embed into those).
  const fnameOf = (id: string): string | undefined =>
    Object.values(fixture.nodes).find((n: MockNode): boolean => n.id === id)?.data.filename;
  const occFnames = (occs: MockOcc[]): string[] =>
    occs.map((o: MockOcc): string | undefined => fnameOf(o.id)).filter((f): f is string => Boolean(f));

  const cdx = {
    find: (field: string, value: string): MockNode | undefined => {
      if (field !== 'filename') return undefined;
      return fixture.nodes[value];
    },
    get: (id: string): MockNode | undefined => {
      // views pass { payload: QUERY_TYPE.NODE }; return the raw node
      return Object.values(fixture.nodes).find((n: MockNode): boolean => n.id === id);
    },
    foreattrs: (_id: string): Record<string, string[]> => fixture.foreattrs,
    backattrs: (_id: string): Record<string, string[]> => fixture.backattrs,
    backlinks: (_targetId: string): MockOcc[] => fixture.backlinks,
    backembeds: (_targetId: string): MockOcc[] => fixture.backembeds,
    // aggregate ref accessors (what forage-search calls): the filename union over attr+link+embed
    backrefs: (_id: string): string[] => [...new Set<string>([
      ...Object.values(fixture.backattrs).flat(),
      ...occFnames(fixture.backlinks),
      ...occFnames(fixture.backembeds),
    ])],
    forerefs: (id: string): string[] => {
      const node: MockNode | undefined = Object.values(fixture.nodes).find((n: MockNode): boolean => n.id === id);
      return [...new Set<string>([
        ...Object.values(fixture.foreattrs).flat(),
        ...occFnames(node?.links ?? []),
        ...occFnames(node?.embeds ?? []),
      ])];
    },
    spurs: (): string[] => fixture.spurs,
    orphans: (): string[] => fixture.orphans,
    isolates: (): string[] => fixture.isolates,
    zombies: (): string[] => fixture.zombies,
    // the single-walk bulk query ContextPhase rides (call-counted so specs
    // can pin the one-walk-per-revision property)
    phasesCalls: 0,
    phases: function (): Record<string, string[]> {
      this.phasesCalls++;
      return {
        isolate: fixture.isolates,
        orphan: fixture.orphans,
        spur: fixture.spurs,
        integrated: [],
      };
    },
  };

  // the signals half of the real store: views subscribe to these for change notices
  const caudexStore = { revision, treeRevision, webRevision };

  // the synth.caudex surface the views call
  const synthCaudex = {
    // views call synth.caudex.inst() to get the live index
    inst: (): typeof cdx => cdx,
    knowtree: (): { branches: string[] } => ({ branches: [] }),
    // unlinked scan ctx (ContextRefs) — empty so the scan yields nothing
    fileContents: (): Record<string, string> => ({}),
    describeRef: (fn: string): { name: string; state: 'void'; type: undefined; uri: null; title: null; creatable: false } =>
      ({ name: fn, state: 'void', type: undefined, uri: null, title: null, creatable: false }),
    unlinkedMentions: (): string[] => [],
    foreUnlinkedMentions: (): string[] => [],
  };

  // mock config: the store's $config signal, and the synth.config reads (attrTypeMap + resolveDocType + motif)

  // no doctype/attr colors configured here, so the motif resolvers return colorless Motifs
  // (hover stays untinted) — routed through the real almanac fns to match createAlmanacAccessors.
  const configWritable: Writable<Record<string, unknown>> = writable({});
  const configStore = { subscribe: configWritable.subscribe };
  const synthConfig = {
    attrTypeMap: (): Record<string, { color?: string }> => ({}),
    resolveDocType: (_fn: string): string => '',
    docTypeOpts: (): Record<string, { color?: string }> => ({}),
    resolveMotif: (_fn: string, node: { state: kernel.NodeState }): almanac.Motif =>
      almanac.resolveMotif({ state: node.state, type: '' }, {}),
    resolveRefMotif: (reftype: string): almanac.Motif => almanac.resolveRefMotif(reftype, {}),
  };

  // mock documents store ($documents[itemId].filename → activeFilename)

  // a mount fixture seeds once from the initial props
  // svelte-ignore state_referenced_locally
  const documentsWritable: Writable<Record<string, { filename: string }>> = writable(
    Object.fromEntries(
      Object.values(fixture.nodes).map((n: MockNode): [string, { filename: string }] => [
        n.id, { filename: n.data.filename + '.md' },
      ]),
    ),
  );
  const documentsStore = { subscribe: documentsWritable.subscribe };

  // mock hover + navigate (leaf link components need these)

  const hover = {
    show: (): void => {},
    hide: (): void => {},
    subscribe: writable({}).subscribe,
  };
  const navigate = {
    openByFilename: (): void => {},
  };

  // minimal settings store — DocItem reads the linkDisplay mode via getSettings(). Pinned to
  // FILENAME mode so rows render their raw filename: these harness tests assert view STRUCTURE
  // (sections / filter / collapse / counts) against the fixture filenames, not title display
  // (which is exercised via resolveHtmlText's own specs). Title mode would de-slug the dashed
  // fixture names (mock describeRef has title:null → filename fallback).
  const settingsStore = { subscribe: (run: (v: unknown) => void) => { run({ wikilinks: { linkDisplay: 'filename' } }); return () => {}; } };
  setContext(CTX.CAUDEX_SIGNALS, caudexStore);
  setContext(CTX.SYNTH, { caudex: synthCaudex, config: synthConfig });
  setContext(CTX.SETTINGS, settingsStore);
  setContext(CTX.VAULT_CONFIG, configStore);
  setContext(CTX.DOCUMENTS, documentsStore);
  setContext(CTX.HOVER, hover);
  setContext(CTX.NAVIGATE, navigate);
  setContext(CTX.IS_DARK, writable<boolean>(false));
  setContext(CTX.DRAG_DROP_INDICATOR, createDragDropIndicator());

  // drive the active file (deferredFocusItemId lags this one idle tick)
  // a mount fixture seeds once from the initial props
  // svelte-ignore state_referenced_locally
  setContext(CTX.FOCUS_ITEM, rigFocusItem(writable(activeFileId)));

  let rootEl: HTMLElement | undefined = $state();
  $effect(() => {
    if (rootEl && onapi) onapi({ root: rootEl, phasesCalls: (): number => cdx.phasesCalls });
  });
</script>

<div bind:this={rootEl} class="context-harness-root">
  {#if which === 'refs'}
    <ContextRefs {activeItemId} {lens} />
  {:else}
    <ContextPhase {activeItemId} />
  {/if}
</div>
