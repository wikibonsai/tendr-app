import type { Readable } from 'svelte/store';
import { writable } from 'svelte/store';

/**
 * the actions a view menu lists below its split buttons, keyed by the item a tool hosts:
 * a pane's menu lists the actions of its active item only
 */
export interface ViewActionStore extends Readable<Record<string, ViewMenuAction[]>> {
  /** list `actions` for `itemId`, replacing what that item listed before */
  set: (itemId: string, actions: ViewMenuAction[]) => void;
  /** take out the actions of `itemId`; other items keep theirs */
  remove: (itemId: string) => void;
  clear: () => void;
}

/** a view action store that lists nothing */
export function createViewActionStore(): ViewActionStore {
  const { subscribe, update } = writable<Record<string, ViewMenuAction[]>>({});

  return {
    subscribe,
    set: (itemId: string, actions: ViewMenuAction[]): void => update((all: Record<string, ViewMenuAction[]>): Record<string, ViewMenuAction[]> => ({ ...all, [itemId]: actions })),
    remove: (itemId: string): void => update((all: Record<string, ViewMenuAction[]>): Record<string, ViewMenuAction[]> => {
      const { [itemId]: _removed, ...rest } = all;
      return rest;
    }),
    clear: (): void => update((): Record<string, ViewMenuAction[]> => ({})),
  };
}
