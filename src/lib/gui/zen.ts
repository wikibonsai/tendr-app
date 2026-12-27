/**
 * zen-mode tool selection. Zen is the `/zen` fullscreen route; a `?view=` query
 * param names the tool it hosts. Tools opt in through the registry's `zen` flag.
 * Editor is the default (the generic zen hotkey opens the bare route)
 */
import type { PathnameWithSearchOrHash } from '$app/types';

import { ROUTE_ZEN } from '$lib/const';
import type { Tool } from '$lib/gui/tools/tool-contract';

/** the tool zen hosts when `?view=` names none it can host */
const DEFAULT_ZEN_TOOL: string = 'Editor';

/**
 * resolve the `?view=` param to the zen tool it names; anything else falls
 * back to Editor. Throws if the registry has no zen Editor
 */
export function resolveZenView(param: string | null | undefined, tools: Tool[]): Tool {
  const zenTools: Tool[] = tools.filter((t: Tool): boolean => t.zen === true && t.enabled !== false);
  const fallback: Tool | undefined = zenTools.find((t: Tool): boolean => t.id === DEFAULT_ZEN_TOOL);
  if (!fallback) {
    throw new Error(`zen: the default tool '${DEFAULT_ZEN_TOOL}' is not a registered, enabled zen tool`);
  }
  return zenTools.find((t: Tool): boolean => t.id === param) ?? fallback;
}

/** build the zen route URL for a tool id (Editor is the bare route) */
export function zenUrl(toolId: string): PathnameWithSearchOrHash {
  return toolId === DEFAULT_ZEN_TOOL ? ROUTE_ZEN : `${ROUTE_ZEN}?view=${encodeURIComponent(toolId)}`;
}
