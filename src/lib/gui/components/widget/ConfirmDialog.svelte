<script lang='ts'>
  // Single confirmation host: reads the shared confirm store from context and renders the
  // current request — N action buttons + a "don't show again" checkbox. One instance app-wide
  // (mounted in +layout); callers use `getConfirm().ask({...})` rather than per-site dialogs.
  import { getConfirm, getSettingsOpenReq } from '$lib/gui/context';
  import type { SettingsOpenReq } from '$lib/gui/state';

  const confirm = getConfirm();
  const settingsOpenReq: SettingsOpenReq = getSettingsOpenReq();

  // gear glyph (ConfigSyncBadge's tick-mark gear, at dialog scale) — the
  // confirmation toggles live under Settings → Files
  const ICON_GEAR: string = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.4"/><path d="M12 5.6v2M12 16.4v2M18.4 12h-2M7.6 12h-2M16.5 7.5l-1.4 1.4M8.9 15.1l-1.4 1.4M16.5 16.5l-1.4-1.4M8.9 8.9L7.5 7.5"/></svg>';

  // "annoyed by confirmations?" escape hatch: cancel this prompt (dismiss — never
  // proceed on the user's behalf) and land on the confirmation toggle list.
  function toSettings(): void {
    confirm.dismiss();
    settingsOpenReq.open('files', 'confirm-master');
  }

  // checkbox resets whenever a new request opens (never carries between prompts)
  let dontShowAgain: boolean = $state(false);
  let lastRequest: unknown = null;
  $effect(() => {
    if ($confirm.request !== lastRequest) {
      lastRequest = $confirm.request;
      dontShowAgain = false;
    }
  });

  function choose(value: string): void {
    confirm.choose(value, dontShowAgain);
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (!$confirm.open) return;
    if (event.key === 'Escape') { event.preventDefault(); confirm.dismiss(); }
    // Enter fires ONLY an explicit 'primary' action — never an accidental destructive one.
    if (event.key === 'Enter') {
      const primary = $confirm.request?.actions.find((a) => a.variant === 'primary');
      if (primary) { event.preventDefault(); choose(primary.value); }
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if $confirm.open && $confirm.request}
  {@const req = $confirm.request}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="modal-backdrop confirm-backdrop" onclick={() => confirm.dismiss()}></div>
  <div class="modal-shell confirm-dialog" role="dialog" aria-modal="true">
    <!-- trusted: ICON_GEAR = app-built svg constant, never note-derived -->
    <!-- eslint-disable-next-line svelte/no-at-html-tags -->
    <button class="icon-btn confirm-settings-btn" title="Confirmation settings" aria-label="Confirmation settings" onclick={toSettings}>{@html ICON_GEAR}</button>
    <div class="confirm-title">{req.title}</div>
    <div class="confirm-message">{req.message}</div>
    {#if req.input !== undefined}
      <!-- svelte-ignore a11y_autofocus -->
      <input class="confirm-input" type="text" value={req.input} autofocus oninput={(e) => confirm.setInput(e.currentTarget.value)} />
    {/if}
    {#if req.remember !== false}
      <label class="confirm-dontask">
        <input type="checkbox" bind:checked={dontShowAgain} />
        <span>Don't show this again</span>
      </label>
    {/if}
    <div class="confirm-actions">
      {#each req.actions as action (action.value)}
        <button class="btn {action.variant ?? 'default'}" onclick={() => choose(action.value)}>{action.label}</button>
      {/each}
    </div>
  </div>
{/if}

<style>
  /* the theme's text box, as the tree's name input wears it (TreeRenameInput.svelte) */
  .confirm-input {
    width: 100%;
    box-sizing: border-box;
    margin-top: 8px;
    margin-bottom: 14px;
    background: var(--wb-textbox-color);
    color: var(--wb-text-color);
    font-size: 0.85em;
    padding: 4px 6px;
    border: 1px solid var(--wb-hover-color);
    border-radius: 3px;
    outline: none;
    box-shadow: 0 0 0 1px var(--wb-hover-color);
  }

  /* rides the app-level .modal-backdrop/.modal-shell (app.css) */
  .confirm-dialog {
    width: 460px;
    max-width: 90vw;
    padding: 16px 18px;
  }

  .confirm-title {
    font-size: 0.95em;
    font-weight: 600;
    margin-bottom: 8px;
    padding-right: 26px;   /* clear the corner settings button */
  }

  .confirm-message {
    font-size: 0.85em;
    color: var(--wb-text-color);
    margin-bottom: 14px;
    line-height: 1.5;
    /* a message's newlines are its lines (a doc list); runs of spaces still collapse */
    white-space: pre-line;
    /* a path breaks only at hyphens or spaces, so an overlong one breaks at the edge instead of running past it */
    word-break: break-word;
  }

  /* "don't show again": its own row above the buttons (macOS alert layout), so the buttons keep one row */
  .confirm-dontask {
    display: flex;
    width: fit-content;
    align-items: center;
    gap: 7px;
    font-size: 0.8em;
    color: var(--wb-accent-text-color);
    margin-bottom: 12px;
    cursor: pointer;
    user-select: none;
  }
  .confirm-dontask input { cursor: pointer; }

  .confirm-actions {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 8px;
  }

  /* settings escape hatch pinned to the dialog's upper-right corner —
     placement/size only; the .icon-btn skin is app-level (app.css) */
  .confirm-settings-btn {
    position: absolute;
    top: 12px;
    right: 12px;
    width: 24px;
    height: 24px;
    padding: 3px;
  }
  .confirm-settings-btn :global(svg) {
    width: 100%;
    height: 100%;
  }

  .btn {
    padding: 5px 11px;
    border-radius: 5px;
    font-size: 0.8em;
    line-height: 1.2;
    cursor: pointer;
    border: none;
    white-space: nowrap;
  }

  .btn.default {
    background: var(--wb-box-background);
    color: var(--wb-text-color);
    border: 1px solid var(--wb-accent-color-dark);
  }
  .btn.default:hover { background: var(--wb-accent-color-light); }

  .btn.primary {
    background: var(--wb-btn-color);
    /* btn-color mirrors --wb-accent per theme, so its foreground is --wb-accent-fg
       (white on the green accents, dark ink on the light gold/cream ones) */
    color: var(--wb-accent-fg);
  }
  .btn.primary:hover { background: var(--wb-btn-color--hover); }

  .btn.danger {
    background: var(--wb-syntax-error);
    color: white;
  }
  .btn.danger:hover { filter: brightness(1.08); }
</style>
