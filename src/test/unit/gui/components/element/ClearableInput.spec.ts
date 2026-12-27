import { describe, it, expect, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import ClearableInput from '$lib/gui/components/element/ClearableInput.svelte';

/**
 * jsdom lacks ResizeObserver, which Svelte's `bind:clientWidth` (the input-controls
 * measurement) relies on — provide a no-op stub so the component can mount
 */
class ResizeObserverStub { observe(): void {} unobserve(): void {} disconnect(): void {} }
(globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver ??= ResizeObserverStub;

/**
 * text input with an inline clear "×" (shown only while it has text). Pins: the clear
 * button's visibility tracks the value, clicking it empties the input + notifies
 * oninput, and typing notifies oninput. (A clear IS an input change.)
 */

function mountInput(props: { value?: string; placeholder?: string; ariaLabel?: string; oninput?: () => void }): {
  input: HTMLInputElement;
  clearBtn: () => HTMLButtonElement | null;
  destroy: () => void;
} {
  const target = document.createElement('div');
  document.body.appendChild(target);
  const instance = mount(ClearableInput, { target, props });
  flushSync();
  const input = target.querySelector('input') as HTMLInputElement;
  return {
    input,
    clearBtn: () => target.querySelector('button.input-clear-btn') as HTMLButtonElement | null,
    destroy: () => { unmount(instance); target.remove(); },
  };
}

describe('ClearableInput', () => {

  it('renders placeholder + aria-label', () => {
    const h = mountInput({ placeholder: 'Search…', ariaLabel: 'search box' });
    expect(h.input.placeholder).toBe('Search…');
    expect(h.input.getAttribute('aria-label')).toBe('search box');
    h.destroy();
  });

  it('hides the clear button when empty, shows it when there is text', () => {
    const empty = mountInput({ value: '' });
    expect(empty.clearBtn()).toBeNull();
    empty.destroy();

    const filled = mountInput({ value: 'hello' });
    expect(filled.clearBtn()).not.toBeNull();
    filled.destroy();
  });

  it('clicking clear empties the input and fires oninput', () => {
    const oninput = vi.fn();
    const h = mountInput({ value: 'hello', oninput });
    h.clearBtn()!.click();
    flushSync();
    expect(h.input.value).toBe('');
    expect(oninput).toHaveBeenCalledOnce();
    // the × hides once empty
    expect(h.clearBtn()).toBeNull();
    h.destroy();
  });

  it('fires oninput on typing', () => {
    const oninput = vi.fn();
    const h = mountInput({ value: '', oninput });
    h.input.value = 'a';
    h.input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(oninput).toHaveBeenCalledOnce();
    h.destroy();
  });

});
