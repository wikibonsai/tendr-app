import { describe, it, expect, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import InputClearBtn from '$lib/gui/components/element/InputClearBtn.svelte';

/**
 * the clear-input "×" button. Conditionally rendered by `visible`, fires `onclear`,
 * labels itself from `title`, and drops its absolute pinning when `inline`
 */

interface Props {
  visible: boolean;
  onclear: () => void;
  title?: string;
  inline?: boolean;
}

function mountBtn(props: Props): { btn: HTMLButtonElement | null; destroy: () => void } {
  const target = document.createElement('div');
  document.body.appendChild(target);
  const instance = mount(InputClearBtn, { target, props });
  flushSync();
  const btn = target.querySelector('button.input-clear-btn') as HTMLButtonElement | null;
  return { btn, destroy: () => { unmount(instance); target.remove(); } };
}

describe('InputClearBtn', () => {

  it('renders nothing when not visible', () => {
    const h = mountBtn({ visible: false, onclear: vi.fn() });
    expect(h.btn).toBeNull();
    h.destroy();
  });

  it('renders the button when visible', () => {
    const h = mountBtn({ visible: true, onclear: vi.fn() });
    expect(h.btn).not.toBeNull();
    h.destroy();
  });

  it('fires onclear when clicked', () => {
    const onclear = vi.fn();
    const h = mountBtn({ visible: true, onclear });
    h.btn!.click();
    expect(onclear).toHaveBeenCalledOnce();
    h.destroy();
  });

  it('uses title for both the tooltip and the aria-label', () => {
    const h = mountBtn({ visible: true, onclear: vi.fn(), title: 'Clear search' });
    expect(h.btn!.getAttribute('title')).toBe('Clear search');
    expect(h.btn!.getAttribute('aria-label')).toBe('Clear search');
    h.destroy();
  });

  it('applies the inline class only when inline', () => {
    const plain = mountBtn({ visible: true, onclear: vi.fn() });
    expect(plain.btn!.classList.contains('inline')).toBe(false);
    plain.destroy();

    const inline = mountBtn({ visible: true, onclear: vi.fn(), inline: true });
    expect(inline.btn!.classList.contains('inline')).toBe(true);
    inline.destroy();
  });

});
