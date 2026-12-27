/** a focus item the rig drives: it sets the focused item id, and the deferred id follows one idle tick later, as in the app */
import type { Writable } from 'svelte/store';

import { createDeferred } from '$lib/gui/reactive/deferred';
import type { FocusItem } from '$lib/gui/state/focus-item';

export function rigFocusItem(focusItemId: Writable<string>): FocusItem {
  return { focusItemId, deferredFocusItemId: createDeferred(focusItemId, '') };
}
