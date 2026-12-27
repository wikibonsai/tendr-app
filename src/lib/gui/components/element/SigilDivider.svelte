<script lang='ts'>
  /**
   * A slim clickable divider: a sigil glyph between two rule lines — colored
   * sigil when open, grey when closed (the open/closed cue, chevron-free);
   * hover scales the sigil and thickens the lines. Extracted from the context
   * accordion's kind-divider idiom (ContextRefs) and KnowtreeStatus's copy.
   *
   * Tint/geometry knobs are style props (defaults = the context-accordion look):
   *   --sigil-color       open sigil color (default: the snippet-mark green)
   *   --sigil-line-color  rule-line color (default: 35% accent-text mix)
   *   --sigil-margin      outer margin    (default: 6px 10px 2px)
   *   --sigil-size        font size       (default: 0.7em)
   */
  interface Props {
    /** the glyph ('::', '[[]]', '!', '⚠', …) */
    sigil: string;
    closed?: boolean;
    title?: string;
    ontoggle: () => void;
    /** extra class hook on the root (spec selectors, site-specific tweaks) */
    class?: string;
  }

  let { sigil, closed = false, title = '', ontoggle, class: klass = '' }: Props = $props();
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="sigil-divider {klass}" class:closed {title} onclick={ontoggle}>
  <span>{sigil}</span>
</div>

<style>
  .sigil-divider {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: var(--sigil-margin, 6px 10px 2px);
    color: var(--wb-accent-text-color);
    font-size: var(--sigil-size, 0.7em);
    opacity: 0.7;
    cursor: pointer;
  }

  .sigil-divider:hover {
    opacity: 1;
  }

  .sigil-divider span {
    display: inline-block;
    color: var(--sigil-color, var(--wb-snippet-mark, var(--wb-syntax-wiki)));
    transition: transform 0.12s ease, color 0.12s ease;
  }

  .sigil-divider.closed span {
    color: var(--wb-accent-text-color);
  }

  .sigil-divider:hover span {
    transform: scale(1.35);
  }

  .sigil-divider::before,
  .sigil-divider::after {
    content: '';
    flex: 1;
    /* accent-text at low alpha reads on BOTH themes — --wb-accent-color-dark is
       near-invisible against the dark background */
    border-top: 1px solid var(--sigil-line-color, color-mix(in srgb, var(--wb-accent-text-color) 35%, transparent));
    transition: border-top-width 0.12s ease, border-top-color 0.12s ease;
  }

  .sigil-divider:hover::before,
  .sigil-divider:hover::after {
    border-top-width: 2px;
  }
</style>
