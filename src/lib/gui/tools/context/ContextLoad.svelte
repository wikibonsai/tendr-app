<script lang='ts'>
  /**
   * A context pane's body while its data loads, or after its load failed (the views load
   * their data off the render path, reactive/async-load). The pane header and the view's
   * toolbar stay in place around it, so a tool switch shows the view's shape at once.
   */
  interface Props {
    /** why the load failed; null while it loads */
    error: string | null;
  }

  let { error }: Props = $props();
</script>

{#if error === null}
  <p class="context-loading" aria-busy="true">Loading…</p>
{:else}
  <p class="context-load-error" role="alert">Could not load: {error}</p>
{/if}

<style>
  .context-loading,
  .context-load-error {
    font-size: 0.8em;
    font-style: italic;
    margin: 0;
    padding: 4px 10px;
  }

  .context-loading {
    color: var(--wb-accent-text-color);
  }

  .context-load-error {
    color: var(--wb-syntax-error);
  }
</style>
