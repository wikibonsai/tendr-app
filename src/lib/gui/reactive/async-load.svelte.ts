/**
 * asyncLoad: a view's data, loaded off the render path with its own loading, done and error
 * state, so what changes the view (a tool click, a nav) paints before the data is computed.
 *
 * A key change marks the state loading at once and the load starts after the next frame
 * paints. While it runs, the last loaded value stays shown, so a reload never blanks the view.
 * A result lands only while its key is still current: a newer key or an unmount drops it, and
 * a key that changes again before the frame paints never starts its load. A load may answer at
 * once (a synchronous index read) or with a promise (work off the main thread); a throw or a
 * rejection becomes the error state, and is logged.
 *
 * The key must name every input the load reads: the load reads its inputs when it starts, and
 * only a key change starts it, so a key that misses an input shows stale data. The key is
 * compared by value, so an input that recomputes to the same key starts nothing
 *
 * Usage (in a component's init):
 *   const refs = asyncLoad(() => `${lens}|${filename}`, () => loadRefs(synth, filename, lens));
 *   // refs.status, refs.value, refs.error
 */
import { twine } from '@wikibonsai/synth-core';

import { log } from '$lib/system/logger';

export interface Loaded<T> {
  /** 'loading' until the current key's load lands, then 'done' or 'error' */
  readonly status: 'loading' | 'done' | 'error';
  /** the last value that landed, shown while a newer load runs; null before the first lands */
  readonly value: T | null;
  /** why the current key's load failed; null unless the status is 'error' */
  readonly error: string | null;
}

/** run `run` after the next frame paints: a frame callback, then a task after it; answers its cancel */
function afterPaint(run: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  if (typeof requestAnimationFrame !== 'function') {
    timer = setTimeout(run, 0);
    return (): void => { if (timer !== null) clearTimeout(timer); };
  }
  const frame: number = requestAnimationFrame((): void => { timer = setTimeout(run, 0); });
  return (): void => {
    cancelAnimationFrame(frame);
    if (timer !== null) clearTimeout(timer);
  };
}

export function asyncLoad<T>(key: () => string, load: () => T | Promise<T>): Loaded<T> {
  let status: 'loading' | 'done' | 'error' = $state('loading');
  let value: T | null = $state(null);
  let error: string | null = $state(null);
  // a derived key notifies only when its value changes
  const current: string = $derived(key());

  // reads only the key and writes only the state, so it never feeds back into itself
  $effect((): (() => void) => {
    void current;
    status = 'loading';
    error = null;
    let live: boolean = true;
    const land = (next: T): void => {
      if (!live) return;
      value = next;
      status = 'done';
    };
    const fail = (err: unknown): void => {
      if (!live) return;
      log.scope('view').error('data load failed:', err);
      error = twine.errMsg(err);
      status = 'error';
    };
    const cancel: () => void = afterPaint((): void => {
      let result: T | Promise<T>;
      try {
        result = load();
      } catch (err: unknown) {
        fail(err);
        return;
      }
      if (result instanceof Promise) {
        result.then(land, fail);
      } else {
        land(result);
      }
    });
    return (): void => {
      live = false;
      cancel();
    };
  });

  return {
    get status(): 'loading' | 'done' | 'error' { return status; },
    get value(): T | null { return value; },
    get error(): string | null { return error; },
  };
}
