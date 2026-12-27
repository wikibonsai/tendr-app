import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { get, writable } from 'svelte/store';
import { createDeferred } from '$lib/gui/reactive/deferred';

describe('createDeferred', () => {

  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('starts at the initial value, not the source value', () => {
    const source = writable('a');
    const deferred = createDeferred(source, '');
    // subscribe to activate the start notifier
    const seen: string[] = [];
    const unsub = deferred.subscribe((v) => seen.push(v));
    expect(seen[0]).toBe(''); // initial, before the deferred tick fires
    unsub();
  });

  it('does NOT update synchronously when the source changes', () => {
    const source = writable('a');
    const deferred = createDeferred(source, '');
    const unsub = deferred.subscribe(() => {});
    source.set('b');
    expect(get(deferred)).toBe(''); // still the initial value — deferral pending
    unsub();
  });

  it('updates to the source value after the idle tick', () => {
    const source = writable('a');
    const deferred = createDeferred(source, '');
    const seen: string[] = [];
    const unsub = deferred.subscribe((v) => seen.push(v));
    source.set('b');
    vi.runAllTimers(); // flush the deferred callback (setTimeout fallback in jsdom)
    expect(get(deferred)).toBe('b');
    unsub();
  });

  it('coalesces rapid changes — only the LAST value settles', () => {
    const source = writable('a');
    const deferred = createDeferred(source, '');
    const seen: string[] = [];
    const unsub = deferred.subscribe((v) => seen.push(v));
    source.set('b');
    source.set('c');
    source.set('d'); // rapid nav through tabs
    vi.runAllTimers();
    expect(get(deferred)).toBe('d');
    // intermediate 'b'/'c' never emitted — panes recompute once, at the destination
    expect(seen).toEqual(['', 'd']);
    unsub();
  });

  it('cancels a pending deferral on teardown (no set after unsubscribe)', () => {
    const source = writable('a');
    const deferred = createDeferred(source, '');
    const seen: string[] = [];
    const unsub = deferred.subscribe((v) => seen.push(v));
    source.set('b');
    unsub(); // leave before the tick fires
    vi.runAllTimers();
    expect(seen).toEqual(['']); // 'b' was cancelled
  });

});
