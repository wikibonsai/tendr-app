<script lang='ts'>
  // match-case is the only toggle we keep — regex (/pattern/) and whole-word
  // ("phrase" / space-padded) live in the query syntax instead (composes better
  // than a row of non-composable buttons).
  interface Props {
    caseSensitive?: boolean;
    onchange?: () => void;
  }

  let {
    caseSensitive = $bindable(false),
    onchange,
  }: Props = $props();

  function toggle(): void {
    caseSensitive = !caseSensitive;
    onchange?.();
  }
</script>

<div class="search-toggles">
  <button
    type="button"
    class="toggle-btn"
    class:active={caseSensitive}
    title="Match Case"
    onclick={toggle}
  >Aa</button>
</div>

<style>
  .search-toggles {
    display: flex;
    gap: 2px;
  }

  .toggle-btn {
    background: none;
    border: none;
    padding: 1px 3px;
    border-radius: 3px;
    cursor: pointer;
    font-size: 11px;
    font-family: monospace;
    font-weight: 600;
    line-height: 1;
    color: var(--wb-accent-text-color);
  }

  .toggle-btn:hover {
    color: var(--wb-text-color);
  }

  .toggle-btn.active {
    background-color: var(--wb-accent-color-light);
    color: var(--wb-text-color);
  }
</style>
