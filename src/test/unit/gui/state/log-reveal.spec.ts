/**
 * a tree log reveal request: a toast's action or a button asks, and the tree that opens its
 * log takes it. The request stays pending until taken, and each one is handed out once
 */
import { describe, it, expect } from 'vitest';
import { get } from 'svelte/store';
import type { Unsubscriber } from 'svelte/store';

import { createLogReveal, type LogReveal } from '$lib/gui/state/log-reveal';

describe('createLogReveal', () => {

  // happy path

  it('a request stays pending until it is taken', () => {
    const reveal: LogReveal = createLogReveal();
    reveal.request();
    expect(get(reveal)).toBe(true);
    expect(reveal.take()).toBe(true);
    expect(get(reveal)).toBe(false);
  });

  it('a request is handed out once: a second take finds none', () => {
    const reveal: LogReveal = createLogReveal();
    reveal.request();
    expect(reveal.take()).toBe(true);
    expect(reveal.take()).toBe(false);
  });

  it('subscribers see the request arrive and leave', () => {
    const reveal: LogReveal = createLogReveal();
    const seen: boolean[] = [];
    const stop: Unsubscriber = reveal.subscribe((pending: boolean): void => { seen.push(pending); });
    reveal.request();
    reveal.take();
    stop();
    expect(seen).toEqual([false, true, false]);
  });

  // edge case

  it('nothing requested: nothing is pending and a take finds none', () => {
    const reveal: LogReveal = createLogReveal();
    expect(get(reveal)).toBe(false);
    expect(reveal.take()).toBe(false);
  });

  it('a repeat request before the take is one request', () => {
    const reveal: LogReveal = createLogReveal();
    reveal.request();
    reveal.request();
    expect(reveal.take()).toBe(true);
    expect(reveal.take()).toBe(false);
  });

  it('a request after a take is pending again', () => {
    const reveal: LogReveal = createLogReveal();
    reveal.request();
    reveal.take();
    reveal.request();
    expect(get(reveal)).toBe(true);
  });

});
