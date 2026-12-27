<script lang='ts'>
  import { resolve } from '$app/paths';

  interface Props {
    // note: 'wTxt' is short for 'with text'
    wTxt?: boolean;
    size?: string;
  }

  let { wTxt = false, size = 'medium' }: Props = $props();
  // let logo = $derived(`/img/logo/wikibonsai-${$theme}.svg`);
  let logo = '/tendr.svg';

  let dimensions = $derived({
    small: { width: '50px', height: '40px' },
    medium: { width: '75px', height: '60px' },
    large: { width: '100px', height: '80px' }
  }[size] || { width: '75px', height: '60px' }); // Default to medium if size is not recognized
</script>

<div class="logo-container">
  <a href={resolve('/')}>
    <img id="wikibonsai-logo"
        src={logo}
        style={`width: ${dimensions.width}; height: ${dimensions.height};`}
        alt="Logo" />
  </a>
  {#if wTxt}
    <div class="logo">WikiBonsai</div>
  {/if}
</div>

<style>
  .logo {
    font-size: 1.5rem;
  }

  .logo-container {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5em;
  }
</style>
