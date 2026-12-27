<script lang='ts'>
  import type { Readable } from 'svelte/store';
  import { getVaultConfig, getSynth, getIsDark } from '$lib/gui/context';
  import { doctypeHoverStyle } from '$lib/gui/interact/hover-highlight';
  import NodeLink from '$lib/gui/components/element/NodeLink.svelte';
  import Node from '$lib/gui/components/element/Node.svelte';
  import BulkToggles from '$lib/gui/components/element/BulkToggles.svelte';
  import FollowToggle from '$lib/gui/components/element/FollowToggle.svelte';
  import RootCell from '$lib/gui/tools/tree/RootCell.svelte';
  import Loader from '$lib/gui/components/element/Loader.svelte';
  import KnowtreeStatus from './KnowtreeStatus.svelte';
  import type { LogReveal } from '$lib/gui/state/log-reveal';

  interface Props {
    rootName: string;
    /** true when the root index is the selected create-target (highlights the name). */
    rootSelected?: boolean;
    /** a drag is over the root cell, and a drop lands inside the root */
    rootDropInside?: boolean;
    follow: boolean;
    ontogglefollow: () => void;
    onexpandall: () => void;
    oncollapseall: () => void;
    oncreatebranch: () => void;
    oncreateleaf: () => void;
    /** click the root name → select the root as the create target (New adds at top level). */
    onselectroot?: () => void;
    onopenroot: () => void;
    /** a tree build is pending: the loader shows at the root row's right end, in the status badge's spot */
    loader?: boolean;
    /** the last build's refusal: the error badge shows at the root row's right end */
    error?: string | null;
    /** the last build's diagnostics as grouped text: the warn badge shows at the root row's right end */
    warn?: string | null;
    /** the diagnostics `warn` groups: the warn badge's count */
    warnings?: number;
    /** the request to open the knowtree log popover, handed to the status badge */
    logReveal: LogReveal;
  }

  let { rootName, rootSelected = false, rootDropInside = false, follow, ontogglefollow, onexpandall, oncollapseall, oncreatebranch, oncreateleaf, onselectroot, onopenroot, loader = false, error = null, warn = null, warnings = 0, logReveal }: Props = $props();

  const config = getVaultConfig();
  const synth = getSynth();
  const isDark: Readable<boolean> = getIsDark();
  // root hover/select tints to the ROOT's doctype color (index doctype, usually) —
  // same tint pipeline as every KnowtreeNode row; reactive on config edits
  let rootHoverStyle: string = $derived.by(() => {
    void $config;
    return doctypeHoverStyle(synth.config, rootName, false, $isDark);
  });
</script>

<!-- the root row behaves like any tree cell (shared RootCell): whole-cell hover, click to
     target root for a create, double-click to open the root index note. the leading dot is
     the "show in graph" affordance (NodeLink); the trailing spot holds the tree build state:
     the loader while a build is pending, else the status badge with the last build's findings. -->
<RootCell
  name={rootName}
  selected={rootSelected}
  dropInside={rootDropInside}
  hoverStyle={rootHoverStyle}
  title={`${rootName}\n` + '(click name to open · click row to add at root)'}
  onselect={() => onselectroot?.()}
  onopen={onopenroot}
>
  {#snippet leading()}
    <NodeLink filename={rootName}>
      <Node filename={rootName} isZombie={false} />
    </NodeLink>
  {/snippet}
  {#snippet trailing()}
    {#if loader}
      <span class="build-state" data-testid="knowtree-loader" title="the knowtree is building">
        <Loader size="mini" />
      </span>
    {:else}
      <KnowtreeStatus {error} {warn} {warnings} {logReveal} />
    {/if}
  {/snippet}
</RootCell>
<!-- shell + buttons ride the app-level .tree-toolbar* classes (app.css) -->
<div class="tree-toolbar">
  <div class="tree-toolbar-group">
    <button class="tree-toolbar-btn" onclick={oncreateleaf} title="New entry">
      <svg width="14" height="14" viewBox="0 0 16 16"><circle cx="6" cy="9" r="3.5" fill="none" stroke="currentColor" stroke-width="1.3"/><line x1="12" y1="2" x2="12" y2="7" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><line x1="9.5" y1="4.5" x2="14.5" y2="4.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
    </button>
    <button class="tree-toolbar-btn" onclick={oncreatebranch} title="New index branch">
      <svg width="14" height="14" viewBox="0 0 16 16"><circle cx="3" cy="9" r="2.5" fill="none" stroke="currentColor" stroke-width="1.3"/><line x1="5.5" y1="9" x2="8" y2="6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><line x1="5.5" y1="9" x2="8" y2="12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="9.5" cy="6" r="1.5" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="9.5" cy="12" r="1.5" fill="none" stroke="currentColor" stroke-width="1.3"/><line x1="13" y1="1" x2="13" y2="5.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><line x1="10.75" y1="3.25" x2="15.25" y2="3.25" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
    </button>
  </div>
  <div class="tree-toolbar-group">
    <FollowToggle {follow} ontoggle={ontogglefollow} />
    <BulkToggles onexpand={onexpandall} oncollapse={oncollapseall} />
  </div>
</div>

<style>
  .build-state {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
  }
</style>
