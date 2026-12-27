<script lang='ts'>
  import type * as synthesis from '@wikibonsai/synth-core';

// VaultPickerView — the WELCOME-SURFACE "create a vault" form
  // (design--init.md; RULED 2026-08-31: no config window). NOT the in-vault
  // create-from-doctype Wizard: init executes before a vault exists. Three
  // questions: vault name, location, optional starter. Fresh inits send
  // trug-default answers (config is editable post-init); starters carry their
  // own configs. All decidable logic lives in ./form
  // (unit-tested); platform concerns (dir picker, disk probe, the actual
  // init) come in as props.
  import {
    blankForm,
    targetPath,
    validateLocation,
    defaultAnswers,
    autoName,
  } from './form';
import type { VaultPickerForm, TargetProbe, VaultPickerAnswers } from './form';
  import Modal from '$lib/gui/components/element/Modal.svelte';

  interface Props {
    isOpen?: boolean;
    /** transplant-starters for the starter select (empty = starters unavailable) */
    starters?: synthesis.StarterEntry[];
    /** why the starters are the bundled copies, shown under the select; null when the live list loaded */
    startersReason?: string | null;
    /** host-provided native dir picker for the location row */
    pickDirectory: () => Promise<string | null>;
    /** host-provided disk probe for the target path (exists / non-empty / already-a-vault) */
    probeTarget?: (path: string) => Promise<TargetProbe>;
    /** the fresh-init action — ABSENT until the init service lands via trug
     *  (the CTA renders disabled with a hint); receives defaultAnswers() */
    oninitfresh?: (answers: VaultPickerAnswers, path: string) => Promise<void> | void;
    /** the init-from-starter action (starter chosen) — cmd.init via the host */
    oninitstarter?: (starter: string, path: string) => Promise<void> | void;
    /** "already a vault" escape hatch: jump to opening the existing vault */
    onopenexisting?: (path: string) => void;
  }

  let {
    isOpen = $bindable(false),
    starters = [],
    startersReason = null,
    pickDirectory,
    probeTarget,
    oninitfresh,
    oninitstarter,
    onopenexisting,
  }: Props = $props();

  let form: VaultPickerForm = $state(blankForm());
  let probe: TargetProbe = $state({ exists: false, nonEmpty: false, isVault: false, error: null });
  let initializing: boolean = $state(false);
  let initError: string = $state('');

  const fromStarter = $derived(form.starter !== 'none');
  const path = $derived(targetPath(form));
  const validation = $derived(validateLocation(form, probe));
  const canSubmit = $derived(fromStarter ? !!oninitstarter : !!oninitfresh);

  // starter select drives the name autofill (fills empty/auto names only —
  // a user-typed name survives; see form.autoName)
  function starterChanged(event: Event): void {
    const next: string = (event.currentTarget as HTMLSelectElement).value;
    form.name = autoName(form.name, form.starter, next);
    form.starter = next;
  }

  // re-probe when the target path changes (probe is async; a stale response
  // for a previous path must not clobber the current one)
  $effect(() => {
    const p: string = path;
    form.confirmOverwrite = false;
    if (!p || !probeTarget) {
      probe = { exists: false, nonEmpty: false, isVault: false, error: null };
      return;
    }
    void probeTarget(p).then((result: TargetProbe) => {
      if (targetPath(form) === p) { probe = result; }
    });
  });

  async function chooseLocation(): Promise<void> {
    const dir: string | null = await pickDirectory();
    if (dir) { form.parentDir = dir; }
  }

  async function submit(): Promise<void> {
    if (!canSubmit || !validation.ok || initializing) { return; }
    initializing = true;
    initError = '';
    try {
      if (fromStarter) {
        await oninitstarter?.(form.starter, path);
      } else {
        await oninitfresh?.(defaultAnswers(), path);
      }
      closeModal();
    } catch (err) {
      initError = err instanceof Error ? err.message : String(err);
    } finally {
      initializing = false;
    }
  }

  function closeModal(): void {
    isOpen = false;
    form = blankForm();
    initError = '';
  }
</script>

<!-- {#if}-gated, not hidden-in-place — see AbtModal's WKWebView drag-hit-test note.
     Rides the base Modal (backdrop, shell, padding, the × lane). -->
{#if isOpen}
  <Modal onclose={closeModal} width="min(520px, 92vw)">
  <div class="init-container">
        <h2 class="init-title">Create a new vault</h2>
        <p class="init-subtitle">
          {fromStarter
            ? 'the starter brings its own config'
            : 'config is editable once the vault is open'}
        </p>

        <div class="init-form">
        <!-- 1. vault name (cli: --name) -->
        <div class="init-row">
          <label for="gi-name">vault name</label>
          <input id="gi-name" type="text" placeholder="my-vault" bind:value={form.name} />
        </div>

        <!-- 2. location (cli: the [location] positional) -->
        <div class="init-row">
          <label for="gi-location">location</label>
          <button class="pick-dir" id="gi-location" onclick={chooseLocation}>
            {form.parentDir || 'Choose folder…'}
          </button>
        </div>
        {#if path}
          <div class="init-path-preview" class:blocked={validation.blocked}>{path}</div>
        {/if}
        {#if validation.blocked}
          <div class="init-blocked">
            {validation.reason}
            {#if onopenexisting}
              <button class="open-instead" onclick={() => { onopenexisting?.(path); closeModal(); }}>Open instead</button>
            {/if}
          </div>
        {:else if probe.error || (probe.exists && probe.nonEmpty)}
          <label class="init-overwrite">
            <input type="checkbox" bind:checked={form.confirmOverwrite} />
            {probe.error ? 'could not check the target folder' : 'target folder is not empty'} — use it anyway
          </label>
        {/if}

        <!-- 3. optional starter (transplant-starters registry; offline copies fall back) -->
        <div class="init-row">
          <label for="gi-starter">starter</label>
          <select
            id="gi-starter"
            value={form.starter}
            onchange={starterChanged}
            disabled={starters.length === 0}
            title={starters.length === 0 ? 'starters unavailable' : 'start from a starter, or none for a fresh vault'}
          >
            <option value="none">{starters.length === 0 ? 'none (starters unavailable)' : 'none'}</option>
            {#each starters as bedEntry (bedEntry.name)}
              <option value={bedEntry.name} title={bedEntry.description}>{bedEntry.name}</option>
            {/each}
          </select>
        </div>
        {#if startersReason}
          <div class="init-starters-reason">live starters unavailable: {startersReason}</div>
        {/if}

        {#if initError}
          <div class="init-error">{initError}</div>
        {/if}

        <div class="init-actions">
          {#if !validation.ok && !validation.blocked && validation.reason}
            <span class="init-hint">{validation.reason}</span>
          {/if}
          <button
            class="init-cta"
            disabled={!canSubmit || !validation.ok || initializing}
            title={!canSubmit ? 'vault creation lands with the init service' : ''}
            onclick={submit}
          >{initializing ? 'creating…' : 'Create'}</button>
        </div>
        </div>
  </div>
  </Modal>
{/if}

<style>
  /* rides the base Modal; wide, the form rows need room */
  .init-title { margin: 0 0 2px; font-size: 1.1rem; }
  .init-subtitle {
    margin: 0 0 10px;
    font-size: 0.8rem;
    color: var(--wb-accent-text-color);
  }
  .init-form { display: flex; flex-direction: column; gap: 10px; }
  .init-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .init-row label { font-size: 0.85rem; flex-shrink: 0; }
  .init-row input[type='text'] {
    background: var(--wb-background-accent-color);
    color: var(--wb-text-color);
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 4px;
    padding: 4px 8px;
    font-size: 0.85rem;
  }
  /* .init-row select visuals come from the global `select` rule in app.css */
  .pick-dir {
    max-width: 260px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    background: var(--wb-background-accent-color);
    color: var(--wb-text-color);
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 4px;
    padding: 4px 8px;
    cursor: pointer;
    font-size: 0.85rem;
  }
  .init-path-preview {
    font-family: monospace;
    font-size: 0.75rem;
    color: var(--wb-accent-text-color);
    word-break: break-all;
  }
  .init-path-preview.blocked { color: var(--wb-syntax-error); }
  .init-blocked {
    font-size: 0.8rem;
    color: var(--wb-syntax-error);
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .open-instead {
    background: none;
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 4px;
    padding: 2px 8px;
    cursor: pointer;
    color: var(--wb-text-color);
    font-size: 0.8rem;
  }
  .init-overwrite { font-size: 0.8rem; display: flex; align-items: center; gap: 6px; }
  .init-hint {
    font-size: 0.72rem;
    font-family: monospace;
    color: var(--wb-accent-text-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* the hint typography, wrapping: the reason sits in its own row under the select */
  .init-starters-reason {
    font-size: 0.72rem;
    font-family: monospace;
    color: var(--wb-accent-text-color);
    word-break: break-word;
  }
  .init-error { font-size: 0.8rem; color: var(--wb-syntax-error); }
  .init-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 6px;
  }
  .init-cta {
    /* brand accent, matching the welcome row's Create button; --wb-accent-fg keeps
       the label legible on the light gold/cream accents (day-garden/dark-forest) */
    background: var(--wb-accent);
    color: var(--wb-accent-fg);
    border: none;
    border-radius: 4px;
    padding: 6px 18px;
    font-weight: 600;
    cursor: pointer;
  }
  .init-cta:disabled { opacity: 0.5; cursor: default; }
</style>
