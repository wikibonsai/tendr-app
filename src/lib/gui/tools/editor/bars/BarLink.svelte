<script lang='ts' module>
  /** hover payload the bars forward to the shared preview host */
  export interface BarLinkHover {
    filename: string;
    x: number;
    y: number;
  }

  export interface BarLinkProps {
    /** the token TEXT (display label — a title or a filename, per the display setting) */
    label: string;
    /** the target FILENAME for the hover/nav payload; defaults to `label` (raw-filename
     *  callers). Kept distinct so a title label still previews/opens the right file. */
    filename?: string;
    /** creatable/missing target → greyed */
    zombie?: boolean;
    /** doctype-hover style string (from doctypeHoverStyle) */
    style?: string;
    /** click handler — the bars differ (ancestor: same-tab; children: modifier-aware) */
    onactivate: (event: MouseEvent) => void;
    /** hover in/out — detail on enter, null on leave */
    onhover: (detail: BarLinkHover | null) => void;
  }
</script>

<script lang='ts'>
  /**
   * The shared node-link token for the editor's ancestor + children bars: a label
   * that navigates on click, previews on hover, and greys when its target is a
   * zombie. Separators + clamping live in the parent bars; this is just the token.
   */
  let { label, filename, zombie = false, style = '', onactivate, onhover }: BarLinkProps = $props();
  // the hover/nav payload targets the FILENAME (falls back to the label when a caller
  // passes only a raw filename as the label).
  const hoverFilename = $derived(filename ?? label);
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<span
  class="bar-link"
  class:zombie
  {style}
  onclick={onactivate}
  onmouseenter={(e) => onhover({ filename: hoverFilename, x: e.clientX, y: e.clientY })}
  onmouseleave={() => onhover(null)}
>{label}</span>

<style>
  .bar-link {
    color: var(--wb-view-link);
    cursor: pointer;
    white-space: nowrap;
  }

  /* hover tints the link to its doctype color (falls back to the link color; zombies
     carry no doctype var → keep the green fallback) */
  .bar-link:hover {
    color: var(--hover-doctype, var(--wb-syntax-wiki));
  }

  /* plugin-view link tokens (neutral valid, shared zombie grey) */
  .bar-link.zombie {
    color: var(--wb-view-zombie);
  }

  .bar-link.zombie:hover {
    color: var(--wb-accent);
  }
</style>
