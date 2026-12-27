<script lang="ts">
  /**
   * The Search settings panel — result-ranking boosts + fuzzy/max-results. A
   * SettingsModal per-page panel: styling from the shared `.settings-content
   * :global(...)` rules. Reads the search slice as a typed SearchSettings so the
   * number-input binds are type-checked (the old inline panel left draft.search as {}).
   */
  interface Props {
    draft: Record<string, unknown>;
  }
  let { draft }: Props = $props();

  // typed view of the search slice (withSearchDefaults guarantees it exists once loaded)
  let search = $derived(draft.search as SearchSettings | undefined);
</script>

<h2>Search</h2>

<p class="setting-description">Adjust how search results are ranked. Higher boost values prioritize matches in that field.</p>

{#if search}
  <div class="setting-row">
    <label for="search-filename-boost">Filename boost</label>
    <input id="search-filename-boost"
           type="number"
           min="0" max="10" step="0.5"
           bind:value={search.filenameBoost}
           placeholder="3" />
  </div>

  <div class="setting-row">
    <label for="search-body-boost">Body boost</label>
    <input id="search-body-boost"
           type="number"
           min="0" max="10" step="0.5"
           bind:value={search.bodyBoost}
           placeholder="2" />
  </div>

  <div class="setting-row">
    <label for="search-metadata-boost">Metadata boost</label>
    <input id="search-metadata-boost"
           type="number"
           min="0" max="10" step="0.5"
           bind:value={search.metadataBoost}
           placeholder="0.5" />
  </div>

  <div class="setting-row">
    <label for="search-fuzzy">Fuzzy tolerance</label>
    <input id="search-fuzzy"
           type="number"
           min="0" max="1" step="0.1"
           bind:value={search.fuzzy}
           placeholder="0.2" />
  </div>

  <div class="setting-row">
    <label for="search-max-results">Max results</label>
    <input id="search-max-results"
           type="number"
           min="1" max="500" step="1"
           bind:value={search.maxResults}
           placeholder="100" />
  </div>
{/if}
