<script lang="ts">
  /**
   * In-app dev panel — a live tail of the logger's capture
   * buffer + runtime controls for log level and perf mode. Lets logging be
   * turned on and READ in a packaged build, where console.* isn't otherwise
   * visible. Toggled from +layout (⌘/Ctrl+Alt+D), gated on consoleEnabled() (debug on).
   */
  import { onMount } from 'svelte';
  import { formatLogArg, subscribeLog, clearLog, setLogLevel, setPerfMode, isPerfMode, type LogEntry } from '$lib/system/logger';
  import { readLocalStorage, writeLocalStorage } from '$lib/system/local-storage';
  import type * as synthesis from '@wikibonsai/synth-core';

  interface Props {
    onclose: () => void;
  }
  let { onclose }: Props = $props();

  const LEVELS: synthesis.LogLevel[] = ['debug', 'info', 'warn', 'error'];

  function readLS(key: string, fallback: string): string {
    return readLocalStorage(key) || fallback;
  }
  function writeLS(key: string, value: string): void {
    writeLocalStorage(key, value);
  }

  let entries: LogEntry[] = $state([]);
  let level: synthesis.LogLevel = $state(readLS('logLevel', 'info') as synthesis.LogLevel);
  let perf: boolean = $state(isPerfMode());
  let tailEl: HTMLDivElement | undefined = $state();
  let query: string = $state('');
  let copied: boolean = $state(false);

  // substring filter over the tag + rendered message (case-insensitive)
  const filtered = $derived(
    query.trim()
      ? entries.filter((e: LogEntry): boolean => {
          const q: string = query.toLowerCase();
          return format(e).toLowerCase().includes(q) || (e.tag?.toLowerCase().includes(q) ?? false);
        })
      : entries
  );

  function copyVisible(): void {
    const text: string = filtered.map((e: LogEntry): string => (e.tag ? e.tag + ' ' : '') + format(e)).join('\n');
    void navigator.clipboard?.writeText(text);
    copied = true;
    setTimeout((): void => { copied = false; }, 1200);
  }

  onMount(() => subscribeLog((e: readonly LogEntry[]): void => {
    entries = [...e];
    // stick to the bottom as new lines arrive
    queueMicrotask(() => { if (tailEl) tailEl.scrollTop = tailEl.scrollHeight; });
  }));

  function changeLevel(l: synthesis.LogLevel): void {
    level = l;
    setLogLevel(l);
    writeLS('logLevel', l);
  }
  function togglePerf(): void {
    perf = !perf;
    setPerfMode(perf);
    writeLS('logPerf', perf ? '1' : '0');
  }
  function format(e: LogEntry): string {
    return e.args.map(formatLogArg).join(' ');
  }
</script>

<div class="dev-panel">
  <div class="dev-bar">
    <span class="dev-title">dev · logs</span>
    <label class="dev-field">
      level
      <select value={level} onchange={(e) => changeLevel(e.currentTarget.value as synthesis.LogLevel)}>
        {#each LEVELS as l (l)}<option value={l}>{l}</option>{/each}
      </select>
    </label>
    <button class="dev-btn" class:on={perf} onclick={togglePerf} title="perf timings">⏱ perf</button>
    <input
      class="dev-search"
      type="text"
      placeholder="filter…"
      bind:value={query}
      spellcheck="false"
      autocomplete="off"
    />
    <button class="dev-btn" onclick={clearLog} title="clear the tail">clear</button>
    <button class="dev-btn" onclick={copyVisible} title="copy the visible lines">{copied ? 'copied ✓' : 'copy'}</button>
    <span class="dev-spacer"></span>
    <button class="dev-btn" onclick={onclose} title="close (⌘/Ctrl+Alt+D)">✕</button>
  </div>
  <div class="dev-tail" bind:this={tailEl}>
    {#each filtered as e, i (i)}
      <div class="dev-line dev-{e.level}">
        {#if e.tag}<span class="dev-tag">{e.tag}</span>{/if}
        <span class="dev-msg">{format(e)}</span>
      </div>
    {/each}
    {#if filtered.length === 0}
      <div class="dev-empty">
        {entries.length === 0 ? 'no logs captured — raise the level or exercise the app' : 'no lines match the filter'}
      </div>
    {/if}
  </div>
</div>

<style>
  /* in-flow bottom dock: fills its splitpanes pane under Main (between the sidebars),
     sitting above the status bar; the pane border is the resize handle. NOT a fixed overlay. */
  .dev-panel {
    height: 100%;
    display: flex;
    flex-direction: column;
    background-color: var(--wb-background-color);
    border-top: 1px solid var(--wb-accent-color-light);
    font-family: monospace;
    font-size: 12px;
  }

  .dev-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 5px 10px;
    border-bottom: 1px solid var(--wb-accent-color-light);
    flex-shrink: 0;
  }

  .dev-title {
    font-weight: 600;
    color: var(--wb-accent-text-color);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .dev-field {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--wb-accent-text-color);
  }

  /* size the select to its content + the dropdown arrow so the level label isn't clipped */
  .dev-field select {
    font: inherit;
    padding: 1px 4px;
    width: auto;
    min-width: 6.5em;
  }

  .dev-btn {
    background: none;
    border: none;
    border-radius: 4px;
    padding: 2px 8px;
    color: var(--wb-text-color);
    cursor: pointer;
    font-family: inherit;
    font-size: inherit;
  }
  .dev-btn:hover { background-color: var(--wb-accent-color-light); }
  .dev-btn.on { background-color: var(--wb-accent-color-light); }

  .dev-search {
    font: inherit;
    padding: 2px 8px;
    min-width: 12em;
    color: var(--wb-text-color);
    background: var(--wb-background-color);
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 4px;
  }
  .dev-search:focus {
    outline: none;
    border-color: var(--wb-accent-color-dark);
  }

  .dev-spacer { flex: 1; }

  .dev-tail {
    flex: 1;
    overflow-y: auto;
    padding: 6px 10px;
    line-height: 1.5;
  }

  .dev-line { white-space: pre-wrap; word-break: break-word; }
  .dev-tag { color: var(--wb-accent-text-color); margin-right: 6px; }
  .dev-debug { opacity: 0.6; }
  .dev-info { color: var(--wb-text-color); }
  .dev-warn { color: #d99a2b; }
  .dev-error { color: var(--wb-syntax-error); }
  .dev-empty { color: var(--wb-accent-text-color); font-style: italic; opacity: 0.7; }
</style>
