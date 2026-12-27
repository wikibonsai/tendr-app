import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';

import AsyncLoadHarness, { type AsyncLoadHarnessApi } from './fixtures/AsyncLoadHarness.svelte';
import { reactiveProps } from '../tools/fixtures/reactive-props.svelte';
import { logged } from '../../fixtures/logged';

/**
 * asyncLoad: a view's data loads off the render path, with its own loading, done and error
 * state. A key change marks it loading at once; the load starts after the frame paints; a
 * result lands only while its key is still current
 */

interface Pending {
  key: string;
  resolve: (value: string) => void;
  reject: (error: Error) => void;
}

interface Harness {
  api: AsyncLoadHarnessApi;
  props: { loadKey: string };
  /** every load started, in order, each still settleable */
  started: Pending[];
  destroy: () => void;
}

/** mount with a load the spec settles by hand */
function mountPending(loadKey: string): Harness {
  const started: Pending[] = [];
  return mountWith(loadKey, started, (key: string): Promise<string> => new Promise<string>((resolve, reject): void => {
    started.push({ key, resolve, reject });
  }));
}

function mountWith(loadKey: string, started: Pending[], load: (key: string) => string | Promise<string>): Harness {
  let api: AsyncLoadHarnessApi | undefined;
  const props = reactiveProps({ loadKey, load, onapi: (a: AsyncLoadHarnessApi): void => { api = a; } });
  const target: HTMLElement = document.body.appendChild(document.createElement('div'));
  const instance: Record<string, unknown> = mount(AsyncLoadHarness, { target, props });
  flushSync();
  return { api: api!, props, started, destroy: (): void => { unmount(instance); target.remove(); } };
}

/** past the next paint: the frame callback, then the task after it */
function paint(): void {
  vi.runAllTimers();
  flushSync();
}

/** let a settled load's callbacks run, then render */
async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  flushSync();
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('asyncLoad', () => {

  // success

  it('starts loading at mount, and runs the load only after the frame paints', () => {
    const h: Harness = mountPending('a');
    expect(h.api.loaded().status).toBe('loading');
    expect(h.started).toEqual([]);
    paint();
    expect(h.started.map((p: Pending): string => p.key)).toEqual(['a']);
    h.destroy();
  });

  it('a resolved load lands as done with its value', async () => {
    const h: Harness = mountPending('a');
    paint();
    h.started[0].resolve('value of a');
    await settle();
    expect(h.api.loaded().status).toBe('done');
    expect(h.api.loaded().value).toBe('value of a');
    expect(h.api.loaded().error).toBeNull();
    h.destroy();
  });

  it('a load that answers at once lands in the task that ran it', () => {
    const h: Harness = mountWith('a', [], (key: string): string => `value of ${key}`);
    paint();
    expect(h.api.loaded().status).toBe('done');
    expect(h.api.loaded().value).toBe('value of a');
    h.destroy();
  });

  // edge

  it('EDGE: a key change marks it loading at once and keeps the last value shown while the new load runs', async () => {
    const h: Harness = mountPending('a');
    paint();
    h.started[0].resolve('value of a');
    await settle();
    h.props.loadKey = 'b';
    flushSync();
    expect(h.api.loaded().status).toBe('loading');
    expect(h.api.loaded().value).toBe('value of a');
    h.destroy();
  });

  it('EDGE: a load that lands after a newer key started never shows', async () => {
    const h: Harness = mountPending('a');
    paint();
    h.props.loadKey = 'b';
    flushSync();
    paint();
    h.started[0].resolve('value of a');
    await settle();
    expect(h.api.loaded().status).toBe('loading');
    expect(h.api.loaded().value).toBeNull();
    h.started[1].resolve('value of b');
    await settle();
    expect(h.api.loaded().status).toBe('done');
    expect(h.api.loaded().value).toBe('value of b');
    h.destroy();
  });

  it('EDGE: keys that change before the frame paints start only the last one\'s load', () => {
    const h: Harness = mountPending('a');
    h.props.loadKey = 'b';
    flushSync();
    h.props.loadKey = 'c';
    flushSync();
    paint();
    expect(h.started.map((p: Pending): string => p.key)).toEqual(['c']);
    h.destroy();
  });

  it('EDGE: an unchanged key starts no new load', async () => {
    const h: Harness = mountPending('a');
    paint();
    h.started[0].resolve('value of a');
    await settle();
    h.props.loadKey = 'a';
    flushSync();
    paint();
    expect(h.started).toHaveLength(1);
    expect(h.api.loaded().status).toBe('done');
    h.destroy();
  });

  it('EDGE: an unmount drops the load in flight', async () => {
    const h: Harness = mountPending('a');
    paint();
    h.destroy();
    h.started[0].resolve('value of a');
    await settle();
    expect(document.querySelector('.probe')).toBeNull();
  });

  it('EDGE: an unmount before the frame paints never starts the load', () => {
    const h: Harness = mountPending('a');
    h.destroy();
    paint();
    expect(h.started).toEqual([]);
  });

  // failure

  it('FAILURE: a rejected load shows its error, logs it, and the next key loads again', async () => {
    const h: Harness = mountPending('a');
    paint();
    h.started[0].reject(new Error('index unavailable'));
    await settle();
    expect(h.api.loaded().status).toBe('error');
    expect(h.api.loaded().error).toBe('index unavailable');
    expect(logged('error')).toContainEqual(expect.objectContaining({
      tag: '[view]',
      args: ['data load failed:', expect.objectContaining({ message: 'index unavailable' })],
    }));
    h.props.loadKey = 'b';
    flushSync();
    expect(h.api.loaded().status).toBe('loading');
    expect(h.api.loaded().error).toBeNull();
    paint();
    h.started[1].resolve('value of b');
    await settle();
    expect(h.api.loaded().status).toBe('done');
    expect(h.api.loaded().value).toBe('value of b');
    h.destroy();
  });

  it('FAILURE: a load that throws shows its error', () => {
    const h: Harness = mountWith('a', [], (): string => { throw new Error('scan failed'); });
    paint();
    expect(h.api.loaded().status).toBe('error');
    expect(h.api.loaded().error).toBe('scan failed');
    h.destroy();
  });

  it('FAILURE: a stale rejection after a newer key started never shows', async () => {
    const h: Harness = mountPending('a');
    paint();
    h.props.loadKey = 'b';
    flushSync();
    h.started[0].reject(new Error('index unavailable'));
    await settle();
    expect(h.api.loaded().status).toBe('loading');
    expect(h.api.loaded().error).toBeNull();
    h.destroy();
  });

});
