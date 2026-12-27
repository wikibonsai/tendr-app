<script lang='ts'>
  import {
    APP_NAME,
    APP_VERSION,
    URL_SITE_WIKIBONSAI,
    URL_DOCS_WIKIBONSAI,
    URL_REPO_WIKIBONSAI,
    URL_REPO_TRANSPLANT_STARTERS,
  } from '$lib/const';
  import { getPlatform, getToasts } from '$lib/gui/context';
  import { openExternalLink } from '$lib/gui/interact/external-link';
  import { log } from '$lib/system/logger';
  import BookIcon from '$lib/gui/components/icons/BookIcon.svelte';
  import GitHubIcon from '$lib/gui/components/icons/GitHubIcon.svelte';
  import SproutIcon from '$lib/gui/components/icons/SproutIcon.svelte';
  import Modal from '$lib/gui/components/element/Modal.svelte';

  interface Props {
    isOpen?: boolean;
  }

  let { isOpen = $bindable(false) }: Props = $props();
  let copied: boolean = $state(false);

  const platform = getPlatform();
  const toasts = getToasts();

  // external opens route through the OS (Tauri shell) — a plain <a href> would
  // navigate the webview itself
  function openUrl(url: string): void {
    openExternalLink(platform.shell, url, { httpsOnly: true }, toasts.fail);
  }

  // the minimum viable bug-report courtesy: click the version, get a pasteable
  // "tendr-app v0.0.1 (MacIntel)" — no diagnostics machinery
  function copyVersion(): void {
    void navigator.clipboard?.writeText(`${APP_NAME} v${APP_VERSION} (${navigator.platform})`)
      .then((): void => {
        copied = true;
        setTimeout((): void => { copied = false; }, 1200);
      })
      .catch((e: unknown): void => log.scope('about').warn('version copy failed (clipboard unavailable):', e));
  }

  function closeModal(): void {
    isOpen = false;
  }
</script>

<!-- {#if}-gated, NOT hidden-in-place: the closed modal used to stay MOUNTED as
     a full-viewport position:fixed overlay (opacity-0 + pointer-events-none).
     Event hit-testing skipped it, but WKWebView's DRAG-INITIATION hit-test does
     not honor pointer-events:none -- the invisible overlay was the top hit over
     the workspace's top strip, so tab drags there silently never started. An
     element that is not in the DOM cannot squat. -->
{#if isOpen}
<Modal onclose={closeModal} width="28rem">
      <!-- identity -->
      <div class="abt">
        <img class="abt-logo" src="/tendr.svg" alt="tendr logo" />
        <p class="abt-name">{APP_NAME}</p>
        <button class="abt-version" onclick={copyVersion} title="copy version">
          {copied ? 'copied ✓' : `v${APP_VERSION}`}
        </button>
        <button class="abt-project" onclick={() => openUrl(URL_SITE_WIKIBONSAI)}>
          a WikiBonsai project
        </button>
        <!-- links -->
        <div class="abt-links">
          <button class="abt-link" onclick={() => openUrl(URL_DOCS_WIKIBONSAI)}>
            <span class="abt-link-icon" aria-hidden="true"><BookIcon /></span>
            <span>Help &amp; docs</span>
            <span class="abt-link-ext" aria-hidden="true">↗</span>
          </button>
          <button class="abt-link" onclick={() => openUrl(URL_REPO_WIKIBONSAI)}>
            <span class="abt-link-icon" aria-hidden="true"><GitHubIcon /></span>
            <span>GitHub</span>
            <span class="abt-link-ext" aria-hidden="true">↗</span>
          </button>
          <!-- transplant-starters repo for now; the init feature upgrades this to an
               in-app "open a starter" action once starters land -->
          <button class="abt-link" onclick={() => openUrl(URL_REPO_TRANSPLANT_STARTERS)}>
            <span class="abt-link-icon" aria-hidden="true"><SproutIcon /></span>
            <span>Starter gardens</span>
            <span class="abt-link-ext" aria-hidden="true">↗</span>
          </button>
        </div>
      </div>
</Modal>
{/if}

<style>
  /* rides the base Modal (backdrop, shell, padding, the × lane) */
  .abt {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
  }
  .abt-logo {
    width: 64px;
    height: 64px;
  }
  .abt-name {
    font-size: 1.25rem;
    font-weight: 700;
    margin: 0.25rem 0 0;
  }
  .abt-version,
  .abt-project {
    background: none;
    border: none;
    padding: 0;
    font: inherit;
    font-size: 0.85rem;
    color: var(--wb-accent-text-color);
    cursor: pointer;
  }
  .abt-version:hover,
  .abt-project:hover {
    color: var(--wb-text-color);
  }
  .abt-links {
    display: flex;
    flex-direction: column;
    align-self: stretch;
    gap: 2px;
    margin-top: 1rem;
  }
  .abt-link {
    display: flex;
    align-items: center;
    gap: 0.6em;
    background: none;
    border: none;
    border-radius: 6px;
    padding: 0.45em 0.75em;
    font: inherit;
    color: var(--wb-text-color);
    cursor: pointer;
    text-align: left;
  }
  .abt-link:hover {
    background: var(--wb-accent-color-light);
  }
  .abt-link-icon {
    display: inline-flex;
    font-size: 1.05em;
    color: var(--wb-accent-text-color);
  }
  .abt-link-ext {
    margin-left: auto;
    color: var(--wb-accent-text-color);
    font-size: 0.85em;
  }
</style>
