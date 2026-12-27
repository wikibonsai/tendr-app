<script lang="ts">
  /**
   * Mounts initApp the way +layout does (during component init, so setContext works)
   * and hands the spec both the returned services and what the CONTEXT resolves to —
   * pinning that consumers reading getContext get the same instances layout holds.
   */
  import { getContext } from 'svelte';

  import { initApp } from '$lib/gui/init';
  import type { AppServices } from '$lib/gui/init';
  import { CTX } from '$lib/gui/context';
  import type { IpcCountsReader, PlatformAdapter } from '$lib/system/types';

  interface Props {
    platform: PlatformAdapter;
    onready: (app: AppServices, ctx: Record<string, unknown>) => void;
  }

  let { platform, onready }: Props = $props();

  // init-time one-shot BY DESIGN: the harness exists to run initApp during component
  // init (setContext), so the props are deliberately read once, never reactively.
  // the rig has no Tauri bindings to count: its IPC reader prints an empty note
  const readIpc: IpcCountsReader = (): (() => string) => (): string => 'ipc {}';
  // svelte-ignore state_referenced_locally
  const app: AppServices = initApp(platform, readIpc);
  // svelte-ignore state_referenced_locally
  onready(app, {
    platform: getContext(CTX.PLATFORM),
    caudex: getContext(CTX.CAUDEX_SIGNALS),
    documents: getContext(CTX.DOCUMENTS),
    settings: getContext(CTX.SETTINGS),
    stateFiles: getContext(CTX.STATE_FILES),
    vaultConfig: getContext(CTX.VAULT_CONFIG),
    fileOps: getContext(CTX.FILE_OPS),
    toolAdapter: getContext(CTX.TOOL_ADAPTER),
    navigate: getContext(CTX.NAVIGATE),
    hover: getContext(CTX.HOVER),
    confirm: getContext(CTX.CONFIRM),
    focusItem: getContext(CTX.FOCUS_ITEM),
    sidebars: getContext(CTX.SIDEBARS),
    indexLogReveal: getContext(CTX.INDEX_LOG_REVEAL),
    knowtreeLogReveal: getContext(CTX.KNOWTREE_LOG_REVEAL),
    fsChanged: getContext(CTX.FS_CHANGED),
    fileConflicts: getContext(CTX.FILE_CONFLICTS),
    syncError: getContext(CTX.SYNC_ERROR),
    fileOpBusy: getContext(CTX.FILE_OP_BUSY),
    theme: getContext(CTX.THEME),
    isDark: getContext(CTX.IS_DARK),
    activeNodeId: getContext(CTX.ACTIVE_NODE_ID),
    activeNodeIdWithEditor: getContext(CTX.ACTIVE_NODE_ID_WITH_EDITOR),
    searchFocusReq: getContext(CTX.SEARCH_FOCUS_REQ),
    editorSearchHighlights: getContext(CTX.EDITOR_SEARCH_HIGHLIGHTS),
    editorStatus: getContext(CTX.EDITOR_STATUS),
    globalEditorMode: getContext(CTX.GLOBAL_EDITOR_MODE),
    dragDropIndicator: getContext(CTX.DRAG_DROP_INDICATOR),
    openViewMenu: getContext(CTX.OPEN_VIEW_MENU),
    customViewActions: getContext(CTX.CUSTOM_VIEW_ACTIONS),
    consoleOpen: getContext(CTX.CONSOLE_OPEN),
    settingsOpenReq: getContext(CTX.SETTINGS_OPEN_REQ),
    vaultSwitch: getContext(CTX.VAULT_SWITCH),
  });
</script>
