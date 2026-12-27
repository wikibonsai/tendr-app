<script lang="ts">
  // Marks a setting stored in the vault's config.toml — the portable config shared
  // across every WikiBonsai tool (CLI, editor, site) — as opposed to an app-local
  // settings.json preference. Hover shows the explanation (native title tooltip).
  interface Props {
    title?: string;
  }
  let {
    title = 'Vault setting — saved to config.toml and shared across every WikiBonsai tool (CLI, editor, site).',
  }: Props = $props();
</script>

<!-- gear-in-a-file glyph: file = a config file, gear = a config value -->
<span class="config-badge" {title} role="img" aria-label="syncs to config.toml">
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
       stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
    <path d="M13.5 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5z" />
    <path d="M13.5 3v5.5H19" />
    <circle cx="12" cy="14.5" r="1.7" />
    <path d="M12 11.4v-1M12 18.6v-1M15.1 14.5h-1M9.9 14.5h-1M14.2 12.3l-.7.7M10.5 16l-.7.7M14.2 16.7l-.7-.7M10.5 13l-.7-.7" />
  </svg>
</span>

<style>
  .config-badge {
    display: inline-flex;
    align-items: center;
    color: var(--wb-accent-text-color);
    opacity: 0.7;
    cursor: help;
    flex-shrink: 0;
  }
  .config-badge:hover { opacity: 1; }
  .config-badge svg {
    width: 13px;
    height: 13px;
  }
</style>
