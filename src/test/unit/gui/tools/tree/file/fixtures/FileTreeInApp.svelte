<script lang="ts">
  /** FileTree inside the app context the stories' decorator provides (AppContext), over `platform` */
  import type { PlatformAdapter } from '$lib/system/types';
  import FileTree from '$lib/gui/tools/tree/file/FileTree.svelte';
  import AppContext from '../../../../../../stories/fixtures/AppContext.svelte';

  interface Props {
    platform: PlatformAdapter;
    rootPath: string;
  }

  let { platform, rootPath }: Props = $props();
</script>

<AppContext {platform}>
  <FileTree {rootPath} />
</AppContext>
