import { describe, it, expect, vi, afterEach } from 'vitest';
import { mount, unmount, flushSync, createRawSnippet } from 'svelte';
import Modal from '$lib/gui/components/element/Modal.svelte';

/**
 * the base modal every dialog rides: backdrop, shell, one padding, and the × in its own
 * lane at the top left. Pins: content renders, ×/backdrop/Escape close it, no × (and no
 * Escape close) without an onclose, closeOnEscape=false keeps Escape for the content
 * (e.g. a hotkey recorder), and the width reaches the shell
 */

let mounted: { instance: Record<string, unknown>; target: HTMLElement } | null = null;

afterEach(() => {
  if (mounted) { unmount(mounted.instance); mounted.target.remove(); mounted = null; }
});

function mountModal(props: { onclose?: () => void; width?: string; closeOnEscape?: boolean } = {}): HTMLElement {
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const children = createRawSnippet(() => ({ render: () => '<p class="body">hello</p>' }));
  const instance: Record<string, unknown> = mount(Modal, { target, props: { ...props, children } });
  mounted = { instance, target };
  flushSync();
  return target;
}

function pressEscape(): void {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  flushSync();
}

describe('Modal', () => {

  it('renders its content inside the shell', () => {
    const target: HTMLElement = mountModal({ onclose: vi.fn() });
    expect(target.querySelector('.modal-shell .body')?.textContent).toBe('hello');
    expect(target.querySelector('.modal-backdrop')).not.toBeNull();
  });

  it('the × comes before the content, in its own lane', () => {
    const target: HTMLElement = mountModal({ onclose: vi.fn() });
    const shell: Element | null = target.querySelector('.modal-shell');
    expect(shell?.firstElementChild?.classList.contains('modal-lane')).toBe(true);
    expect(shell?.querySelector('.modal-lane .modal-close')).not.toBeNull();
  });

  it('the × closes it', () => {
    const onclose = vi.fn();
    const target: HTMLElement = mountModal({ onclose });
    (target.querySelector('.modal-close') as HTMLButtonElement).click();
    expect(onclose).toHaveBeenCalledTimes(1);
  });

  it('the backdrop closes it', () => {
    const onclose = vi.fn();
    const target: HTMLElement = mountModal({ onclose });
    (target.querySelector('.modal-backdrop') as HTMLElement).click();
    expect(onclose).toHaveBeenCalledTimes(1);
  });

  it('Escape closes it', () => {
    const onclose = vi.fn();
    mountModal({ onclose });
    pressEscape();
    expect(onclose).toHaveBeenCalledTimes(1);
  });

  it('EDGE: a key other than Escape does nothing', () => {
    const onclose = vi.fn();
    mountModal({ onclose });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(onclose).not.toHaveBeenCalled();
  });

  it('EDGE: with no onclose there is no × lane, and the backdrop and Escape do nothing', () => {
    const target: HTMLElement = mountModal();
    expect(target.querySelector('.modal-lane')).toBeNull();
    (target.querySelector('.modal-backdrop') as HTMLElement).click();
    pressEscape();
    expect(target.querySelector('.modal-shell')).not.toBeNull();
  });

  it('EDGE: closeOnEscape=false leaves Escape to the content; the × still closes it', () => {
    const onclose = vi.fn();
    const target: HTMLElement = mountModal({ onclose, closeOnEscape: false });
    pressEscape();
    expect(onclose).not.toHaveBeenCalled();
    (target.querySelector('.modal-close') as HTMLButtonElement).click();
    expect(onclose).toHaveBeenCalledTimes(1);
  });

  it('the width reaches the shell', () => {
    const target: HTMLElement = mountModal({ onclose: vi.fn(), width: '28rem' });
    expect((target.querySelector('.modal-shell') as HTMLElement).style.width).toBe('28rem');
  });

});
