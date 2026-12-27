<script lang='ts'>
  import { getToasts } from '$lib/gui/context';

  const { toasts, dismiss, act } = getToasts();
</script>

<!-- the one stack, bottom-right: failures, standing conditions (config) and notices accumulate here -->
{#if $toasts.length > 0}
  <div class="toast-stack">
    {#each $toasts as toast (toast.id)}
      <div class="toast" class:toast-notice={toast.kind === 'notice'} role={toast.kind === 'notice' ? 'status' : 'alert'}>
        {#if toast.action}
          <button class="toast-body toast-open" title={toast.action.label} onclick={() => act(toast.id)}>
            <span class="toast-title">{toast.title}</span>
            <span class="toast-message">{toast.message}</span>
            {#if toast.excerpt}<pre class="toast-excerpt">{toast.excerpt}</pre>{/if}
          </button>
        {:else}
          <div class="toast-body">
            <span class="toast-title">{toast.title}</span>
            <span class="toast-message">{toast.message}</span>
            {#if toast.excerpt}<pre class="toast-excerpt">{toast.excerpt}</pre>{/if}
          </div>
        {/if}
        <button class="close-x toast-close" aria-label="Dismiss" onclick={() => dismiss(toast.id)}>×</button>
      </div>
    {/each}
  </div>
{/if}

<style>
  .toast-stack {
    position: fixed;
    right: 12px;
    bottom: 32px;
    z-index: var(--z-popover);
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-width: min(420px, calc(100vw - 24px));
    max-height: calc(100vh - 64px);
    overflow-y: auto;
  }

  .toast {
    display: flex;
    flex-shrink: 0;
    align-items: flex-start;
    border: 1px solid var(--wb-syntax-error);
    border-radius: 12px;
    background-color: var(--wb-background-accent-color, var(--wb-accent-color-dark));
    font-size: 0.8em;
    color: var(--wb-text-color);
  }

  .toast-body {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    padding: 8px 4px 8px 10px;
    overflow-wrap: anywhere;
  }

  .toast-open {
    border: none;
    background: none;
    font-family: inherit;
    font-size: inherit;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }

  .toast-title {
    font-weight: 600;
    color: var(--wb-syntax-error);
  }

  /* a notice: nothing failed, so it takes the chrome's own border and text colors */
  .toast-notice {
    border-color: var(--wb-accent-color-dark);
  }

  .toast-notice .toast-title {
    color: var(--wb-text-color);
  }

  /* a parser's excerpt: line numbers and the `^` caret need monospace + kept spacing */
  .toast-excerpt {
    margin: 4px 0 0;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.95em;
    white-space: pre;
    overflow-x: auto;
    max-width: 100%;
  }

  /* rides the app-level .close-x; a square box keeps its hover circle round */
  .toast-close {
    flex-shrink: 0;
    width: 22px;
    height: 22px;
    margin: 4px 6px 0 2px;
    font-size: 1.2em;
    line-height: 0;
  }
</style>
