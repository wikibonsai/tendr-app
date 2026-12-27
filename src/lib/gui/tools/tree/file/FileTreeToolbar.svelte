<script lang='ts'>
  import type { CaudexCore } from '@wikibonsai/synth-core';
  import BulkToggles from '$lib/gui/components/element/BulkToggles.svelte';
  import FollowToggle from '$lib/gui/components/element/FollowToggle.svelte';
  import Loader from '$lib/gui/components/element/Loader.svelte';
  import RootCell from '$lib/gui/tools/tree/RootCell.svelte';
  import VaultSwitcher from './VaultSwitcher.svelte';
  import FileTreeStatus from './FileTreeStatus.svelte';
  import type { LogReveal } from '$lib/gui/state/log-reveal';

  interface Props {
    rootName: string;
    rootPath: string;
    /** true when the vault root is the selected/focused node (highlights the root name). */
    rootSelected?: boolean;
    follow: boolean;
    ontogglefollow: () => void;
    onexpandall: () => void;
    oncollapseall: () => void;
    oncreatefolder: () => void;
    oncreatefile: () => void;
    /** click the project name — select the vault root, so create (New file/folder) targets it. */
    onselectroot?: () => void;
    /** right-click on the project name — the owner opens the root folder menu
        (reveal in the file manager etc.), same as empty-space right-click */
    onrootcontextmenu?: (event: MouseEvent) => void;
    /** the index is opening or rebuilding: the loader shows at the root row's right end, in the status badge's spot */
    loading?: boolean;
    /** the index's refusal or failed build (indexError): the status badge shows at the root row's right end */
    error?: string | null;
    duplicates?: ReturnType<CaudexCore['duplicates']>;
    /** a click on a path in the index log asks the tree to reveal that file */
    onreveal?: (path: string) => void;
    /** the request to open the index log popover, handed to the status badge */
    logReveal: LogReveal;
  }

  let { rootName, rootPath = '', rootSelected = false, follow, ontogglefollow, onexpandall, oncollapseall, oncreatefolder, oncreatefile, onselectroot, onrootcontextmenu, loading = false, error = null, duplicates = [], onreveal, logReveal }: Props = $props();
</script>

<!-- the vault switcher caret rides RootCell's leading slot, so the cell's hover wash
     fills BEHIND the caret (one continuous row highlight), not a separate caret box;
     the trailing spot holds the index state: the loader while it builds, else the badge -->
<RootCell
  name={rootName}
  selected={rootSelected}
  title={`${rootPath}\n` + '(click to select the vault root)'}
  onselect={() => onselectroot?.()}
  oncontextmenu={(e) => onrootcontextmenu?.(e)}
>
  {#snippet leading()}
    <VaultSwitcher />
  {/snippet}
  {#snippet trailing()}
    {#if loading}
      <span class="index-state" data-testid="index-loader" title="the index is building">
        <Loader size="mini" />
      </span>
    {:else}
      <FileTreeStatus {error} {duplicates} {rootPath} {onreveal} {logReveal} />
    {/if}
  {/snippet}
</RootCell>
<!-- shell + buttons ride the app-level .tree-toolbar* classes (app.css) -->
<div class="tree-toolbar">
  <div class="tree-toolbar-group">
    <button class="tree-toolbar-btn" onclick={oncreatefile} title="New file (in the selected location)">
<!-- stroke document + the same corner plus -->
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 6.2v6a.8.8 0 0 0 .8.8h4.9a.8.8 0 0 0 .8-.8V8L6.5 5.5H3.3a.8.8 0 0 0-.8.7Z"/><path d="M6.5 5.5V8H9"/><line x1="13" y1="2" x2="13" y2="6.5"/><line x1="10.75" y1="4.25" x2="15.25" y2="4.25"/></svg>
    </button>
    <button class="tree-toolbar-btn" onclick={oncreatefolder} title="New folder (in the selected location)">
<!-- the view's folder silhouette + a corner plus (Knowtree create-icon layout) -->
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 6a1 1 0 0 1 1-1h2.6l1.2 1.5h4.2a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1Z"/><line x1="13" y1="2" x2="13" y2="6.5"/><line x1="10.75" y1="4.25" x2="15.25" y2="4.25"/></svg>
    </button>
  </div>
  <div class="tree-toolbar-group">
    <FollowToggle {follow} ontoggle={ontogglefollow} />
    <BulkToggles onexpand={onexpandall} oncollapse={oncollapseall} />
  </div>
</div>

<style>
  .index-state {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
  }
</style>
