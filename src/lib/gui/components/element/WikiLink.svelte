<script lang='ts'>
  import type { Snippet } from 'svelte';
  import { getContext } from 'svelte';
  import { getNavigate, getHover } from '$lib/gui/context';
  import { activateLink } from '$lib/gui/interact/wikilinks';
  import { IN_HOVER_PREVIEW } from '$lib/gui/interact/hover';
  import { useHost } from '$lib/gui/tools/tool-view-state.svelte';

  interface Props {
    filename: string;
    // custom open (e.g. open at a specific occurrence) — default is the
    // standard by-filename open; click semantics (current/new tab) unchanged
    onopen?: (newTab: boolean) => void;
    children: Snippet;
  }

  let { filename, onopen, children }: Props = $props();

  const navigate = getNavigate();
  const hover = getHover();
  // when this link lives inside a hover preview, don't drive the hover service —
  // otherwise hovering the preview's ancestor/children links spawns previews forever
  const inHoverPreview: boolean = getContext(IN_HOVER_PREVIEW) === true;
  // the view hosting this link drives that view's per-view hover-preview toggle.
  // Undefined with no host view.
  const hoverView: string | undefined = useHost()?.tool.id;

  function handleClick(event: MouseEvent): void {
    event.stopPropagation();
    hover.hide();
    // single click → current/refocus; double-click or Cmd/Ctrl-click → new tab
    activateLink(event, filename, (newTab) => {
      if (onopen) {
        onopen(newTab);
      } else {
        navigate.openByFilename(filename, { newTab });
      }
    });
  }

  function handleEnter(event: MouseEvent): void {
    if (inHoverPreview) return;
    hover.show(filename, event.clientX, event.clientY, hoverView);
  }

  function handleLeave(): void {
    if (inHoverPreview) return;
    hover.hide();
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<span
  class="smart-link"
  onclick={handleClick}
  onmouseenter={handleEnter}
  onmouseleave={handleLeave}
>
  {@render children()}
</span>

<style>
  .smart-link {
    cursor: pointer;
  }
</style>
