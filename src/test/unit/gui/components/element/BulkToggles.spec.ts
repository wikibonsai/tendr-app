import { describe, it, expect, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import BulkToggles from '$lib/gui/components/element/BulkToggles.svelte';

/**
 * the shared expand-all / collapse-all button pair. Presentational: each host passes
 * its own handlers + a noun for the tooltips. Pins the two-button layout (collapse
 * LEFT, expand RIGHT), the tooltip wording, and that each button fires its handler
 */

interface Props {
  onexpand: () => void;
  oncollapse: () => void;
  noun?: string;
}

function mountToggles(props: Props): { buttons: HTMLButtonElement[]; destroy: () => void } {
  const target = document.createElement('div');
  document.body.appendChild(target);
  const instance = mount(BulkToggles, { target, props });
  flushSync();
  const buttons = Array.from(target.querySelectorAll('button.bulk-toggle')) as HTMLButtonElement[];
  return { buttons, destroy: () => { unmount(instance); target.remove(); } };
}

describe('BulkToggles', () => {

  it('renders exactly two buttons: collapse then expand', () => {
    const h = mountToggles({ onexpand: vi.fn(), oncollapse: vi.fn() });
    expect(h.buttons).toHaveLength(2);
    expect(h.buttons[0].title).toBe('Collapse all');
    expect(h.buttons[1].title).toBe('Expand all');
    h.destroy();
  });

  it('uses the noun in both tooltips', () => {
    const h = mountToggles({ onexpand: vi.fn(), oncollapse: vi.fn(), noun: 'folders' });
    expect(h.buttons[0].title).toBe('Collapse folders');
    expect(h.buttons[1].title).toBe('Expand folders');
    h.destroy();
  });

  it('fires oncollapse for the left button, onexpand for the right', () => {
    const onexpand = vi.fn();
    const oncollapse = vi.fn();
    const h = mountToggles({ onexpand, oncollapse });
    h.buttons[0].click();
    expect(oncollapse).toHaveBeenCalledOnce();
    expect(onexpand).not.toHaveBeenCalled();
    h.buttons[1].click();
    expect(onexpand).toHaveBeenCalledOnce();
    h.destroy();
  });

});
