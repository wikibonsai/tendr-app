import { describe, it, expect } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import ConfigSyncBadge from '$lib/gui/components/element/ConfigSyncBadge.svelte';

/**
 * the "syncs to config.toml" badge. Presentational; the only behavior is the title
 * tooltip (default copy or a caller override) + its accessible role/label
 */

function mountBadge(props: { title?: string }): { badge: HTMLElement; destroy: () => void } {
  const target = document.createElement('div');
  document.body.appendChild(target);
  const instance = mount(ConfigSyncBadge, { target, props });
  flushSync();
  const badge = target.querySelector('.config-badge') as HTMLElement;
  return { badge, destroy: () => { unmount(instance); target.remove(); } };
}

describe('ConfigSyncBadge', () => {

  it('renders an accessible image role with a label', () => {
    const h = mountBadge({});
    expect(h.badge.getAttribute('role')).toBe('img');
    expect(h.badge.getAttribute('aria-label')).toBe('syncs to config.toml');
    h.destroy();
  });

  it('defaults to the shared-config explanation tooltip', () => {
    const h = mountBadge({});
    expect(h.badge.getAttribute('title')).toContain('config.toml');
    h.destroy();
  });

  it('accepts a title override', () => {
    const h = mountBadge({ title: 'Custom explanation' });
    expect(h.badge.getAttribute('title')).toBe('Custom explanation');
    h.destroy();
  });

});
