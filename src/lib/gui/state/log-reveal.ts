/**
 * a request to open a tree's log popover (a toast's action, a button pointing at the other
 * tree; tools/tree/reveal.ts asks). The store holds the request and owns taking it: it stays
 * pending until a tree takes it, so a tree that mounts after the request (a tab opened just
 * now) still sees it, and `take` hands each request out once, so a tree that mounts again does
 * not replay it. Subscribers read whether a request is pending
 */
import { get, writable } from 'svelte/store';
import type { Readable, Writable } from 'svelte/store';

export interface LogReveal extends Readable<boolean> {
  /** ask the tree to open its log; a request already pending stays one request */
  request(): void;
  /** take the pending request: true once per request, false when none is pending */
  take(): boolean;
}

export function createLogReveal(): LogReveal {
  const pending: Writable<boolean> = writable(false);
  return {
    subscribe: pending.subscribe,
    request: (): void => pending.set(true),
    take: (): boolean => {
      if (!get(pending)) return false;
      pending.set(false);
      return true;
    },
  };
}
