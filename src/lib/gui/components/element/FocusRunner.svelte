<script lang="ts" module>
  // One sweep per pane per moment: the View plays on pane-activation, the editor
  // on open/refocus — when both fire for the same pane (e.g. a wikilink follow
  // that also switches panes), the later one within the window is suppressed.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- play timestamps for the dedupe check; never rendered or derived from
  const lastPlayedByPane: Map<string, number> = new Map();
  const DEDUPE_MS: number = 500;
</script>

<script lang="ts">
  /**
   * A single green light that sweeps once around the border of the nearest
   * positioned ancestor — a rotating conic-gradient arc masked to a 2px ring.
   * Plays each time `token` changes to a new non-zero value (keyed remount
   * replays the CSS animation). Drop inside a `position: relative` parent.
   */
  import { getSettings } from '$lib/gui/context';

  interface Props { token: number; }
  let { token }: Props = $props();

  let anchor: HTMLElement | undefined = $state();
  let on: boolean = $state(false);
  let key: number = $state(0);
  let last: number = 0;

  // the single focus-runner on/off gate: every consumer just renders <FocusRunner> and
  // this decides whether it plays, from the focusRunner setting.
  const settings = getSettings();
  let enabled: boolean = $state(true);
  $effect(() => {
    return settings.subscribe((s: Settings) => {
      enabled = s.focusRunner !== false;
      if (!enabled) on = false;   // hide any in-flight sweep the moment it's turned off
    });
  });

  $effect(() => {
    if (token !== last && token > 0) {
      last = token;
      if (!enabled) return;   // consume the token but don't play when disabled
      // per-pane dedupe (see module script) — pane resolved from the DOM so both
      // the View-level and editor-level runners share one gate without plumbing.
      const paneId: string | null = anchor?.closest('.view-container')?.getAttribute('data-node-id') ?? null;
      if (paneId) {
        const now: number = Date.now();
        if (now - (lastPlayedByPane.get(paneId) ?? 0) < DEDUPE_MS) return;
        lastPlayedByPane.set(paneId, now);
      }
      key = token;
      on = true;
    }
  });
</script>

<span class="focus-anchor" bind:this={anchor} aria-hidden="true"></span>
{#if on}
  {#key key}
    <div class="focus-runner" onanimationend={() => (on = false)}></div>
  {/key}
{/if}

<style>
  /* invisible anchor — only exists so the effect can locate the enclosing pane */
  .focus-anchor {
    display: none;
  }

  /* rotating conic-gradient (one bright arc) masked to just the 2px ring — the arc
   * travels the perimeter as --focus-angle animates 0deg → 360deg (@property in app.css). */
  .focus-runner {
    position: absolute;
    inset: 0;
    z-index: var(--z-overlay-tool);
    pointer-events: none;
    border-radius: 4px;
    padding: 2px;
    background: conic-gradient(
      from var(--focus-angle),
      var(--wb-accent) 0deg,
      color-mix(in srgb, var(--wb-accent) 40%, transparent) 25deg,
      transparent 55deg,
      transparent 360deg
    );
    filter: drop-shadow(0 0 4px var(--wb-accent));
    -webkit-mask:
      linear-gradient(#000 0 0) content-box,
      linear-gradient(#000 0 0);
    mask:
      linear-gradient(#000 0 0) content-box,
      linear-gradient(#000 0 0);
    -webkit-mask-composite: xor;
    mask-composite: exclude;
    animation: focus-run 0.7s linear;
  }

  @keyframes focus-run {
    from { --focus-angle: 0deg; }
    to   { --focus-angle: 360deg; }
  }
</style>
