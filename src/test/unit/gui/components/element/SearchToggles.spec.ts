import { describe, it, expect, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import SearchToggles from '$lib/gui/components/element/SearchToggles.svelte';

/**
 * the search match-case toggle (the only kept toggle — regex/whole-word live in query
 * syntax). Pins: reflects `caseSensitive` as the `.active` class, and a click flips the
 * button state + notifies via `onchange`
 */

function mountToggles(props: { caseSensitive?: boolean; onchange?: () => void }): {
  btn: HTMLButtonElement;
  destroy: () => void;
} {
  const target = document.createElement('div');
  document.body.appendChild(target);
  const instance = mount(SearchToggles, { target, props });
  flushSync();
  const btn = target.querySelector('button.toggle-btn') as HTMLButtonElement;
  return { btn, destroy: () => { unmount(instance); target.remove(); } };
}

describe('SearchToggles', () => {

  it('renders inactive by default', () => {
    const h = mountToggles({});
    expect(h.btn.textContent?.trim()).toBe('Aa');
    expect(h.btn.classList.contains('active')).toBe(false);
    h.destroy();
  });

  it('reflects caseSensitive=true as the active class', () => {
    const h = mountToggles({ caseSensitive: true });
    expect(h.btn.classList.contains('active')).toBe(true);
    h.destroy();
  });

  it('a click turns it active and notifies onchange', () => {
    const onchange = vi.fn();
    const h = mountToggles({ caseSensitive: false, onchange });
    h.btn.click();
    flushSync();
    expect(h.btn.classList.contains('active')).toBe(true);
    expect(onchange).toHaveBeenCalledOnce();
    h.destroy();
  });

  it('toggles back off on a second click', () => {
    const onchange = vi.fn();
    const h = mountToggles({ caseSensitive: false, onchange });
    h.btn.click();
    flushSync();
    h.btn.click();
    flushSync();
    expect(h.btn.classList.contains('active')).toBe(false);
    expect(onchange).toHaveBeenCalledTimes(2);
    h.destroy();
  });

});
