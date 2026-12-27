<script lang="ts">
  // A brief note about a name in the tree. Rows clip their overflow, so it lives on the body,
  // placed from the rect of the input it speaks about.
  interface Props {
    text: string;
    rect: DOMRect | null;
    /** stay until removed, instead of fading */
    persist?: boolean;
  }
  let { text, rect, persist = false }: Props = $props();

  const GAP: number = 4;
  const HEIGHT: number = 28;

  function float(el: HTMLElement): { destroy(): void } {
    document.body.appendChild(el);
    if (rect) {
      const below: number = rect.bottom + GAP;
      const fits: boolean = below + HEIGHT <= window.innerHeight;
      el.style.left = `${rect.left}px`;
      el.style.top = `${fits ? below : rect.top - HEIGHT - GAP}px`;
    }
    return { destroy: (): void => { el.remove(); } };
  }
</script>

<span class="tree-name-hint" class:persist role="status" use:float>{text}</span>

<style>
  /* the ZombieHint pill; float sets left + top */
  .tree-name-hint {
    position: fixed;
    z-index: var(--z-popover);
    padding: 3px 8px;
    background-color: var(--wb-background-color);
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 6px;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.22);
    font-size: 0.8em;
    max-width: 60vw;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    pointer-events: none;
    animation: tree-name-hint-fade 2.5s ease-in forwards;
  }

  .tree-name-hint.persist {
    animation: none;
  }

  @keyframes tree-name-hint-fade {
    80% { opacity: 1; }
    100% { opacity: 0; }
  }
</style>
