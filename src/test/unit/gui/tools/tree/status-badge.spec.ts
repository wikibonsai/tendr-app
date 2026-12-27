/**
 * the tree status badge (gui/tools/tree/StatusBadge.svelte): a button at a tree root row's
 * right end that opens a popover with the tree's log. The badge shows the sigil, and the
 * count when there is one; its accessible name is the label and it reports whether the
 * popover is open. The popover closes on Escape (focus returns to the badge), on a click
 * outside, on the badge again, and on its close button; a click inside leaves it open
 */
import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import StatusBadgeHarness from './fixtures/StatusBadgeHarness.svelte';

interface Mounted {
  target: HTMLElement;
  badge: HTMLButtonElement;
  popover: () => HTMLElement | null;
  destroy: () => void;
}

interface HarnessProps {
  name: string;
  kind: 'error' | 'warn';
  count: number | null;
  label: string;
  body: string;
  open?: boolean;
}

const ERROR: HarnessProps = { name: 'index', kind: 'error', count: 4, label: '4 files share a filename: open the index log', body: 'four copies' };

let teardowns: Array<() => void> = [];

function mountBadge(props: HarnessProps): Mounted {
  const target: HTMLElement = document.body.appendChild(document.createElement('div'));
  const instance: Record<string, unknown> = mount(StatusBadgeHarness, { target, props });
  flushSync();
  const badge: HTMLButtonElement | null = target.querySelector<HTMLButtonElement>(`[data-testid="${props.name}-badge"]`);
  if (!badge) throw new Error('no badge mounted');
  const destroy = (): void => { unmount(instance); target.remove(); };
  teardowns.push(destroy);
  return {
    target,
    badge,
    popover: (): HTMLElement | null => target.querySelector<HTMLElement>(`[data-testid="${props.name}-popover"]`),
    destroy,
  };
}

function click(el: Element | null): void {
  if (!el) throw new Error('nothing to click');
  (el as HTMLElement).click();
  flushSync();
}

function pressEscape(): void {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  flushSync();
}

afterEach(() => {
  for (const t of teardowns) t();
  teardowns = [];
});

describe('the badge', () => {

  it('shows the sigil and the count, in the kind\'s tint', () => {
    const h: Mounted = mountBadge(ERROR);
    expect(h.badge.classList.contains('error')).toBe(true);
    expect(h.badge.querySelector('svg')).not.toBeNull();
    expect(h.badge.querySelector('.count')?.textContent).toBe('4');
  });

  it('a warn badge carries the warn tint', () => {
    const h: Mounted = mountBadge({ ...ERROR, name: 'knowtree', kind: 'warn', count: 3, label: '3 warnings: open the knowtree log' });
    expect(h.badge.classList.contains('warn')).toBe(true);
    expect(h.badge.querySelector('.count')?.textContent).toBe('3');
  });

  it('a single error shows the sigil with no number', () => {
    const h: Mounted = mountBadge({ ...ERROR, count: null, label: 'the index build failed: open the index log' });
    expect(h.badge.querySelector('svg')).not.toBeNull();
    expect(h.badge.querySelector('.count')).toBeNull();
  });

  it('is a button named by the label, and reports the popover closed', () => {
    const h: Mounted = mountBadge(ERROR);
    expect(h.badge.tagName).toBe('BUTTON');
    expect(h.badge.getAttribute('aria-label')).toBe('4 files share a filename: open the index log');
    expect(h.badge.getAttribute('aria-expanded')).toBe('false');
    expect(h.popover()).toBeNull();
  });

});

describe('the popover', () => {

  it('a click on the badge opens it, with the log title and the content, and the badge reports it open', () => {
    const h: Mounted = mountBadge(ERROR);
    click(h.badge);
    expect(h.popover()?.querySelector('.popover-title')?.textContent).toBe('index log');
    expect(h.popover()?.querySelector('.popover-kind')?.textContent).toBe('error');
    expect(h.popover()?.querySelector('.body')?.textContent).toBe('four copies');
    expect(h.badge.getAttribute('aria-expanded')).toBe('true');
  });

  it('a click on the badge again closes it', () => {
    const h: Mounted = mountBadge(ERROR);
    click(h.badge);
    click(h.badge);
    expect(h.popover()).toBeNull();
    expect(h.badge.getAttribute('aria-expanded')).toBe('false');
  });

  it('its close button closes it', () => {
    const h: Mounted = mountBadge(ERROR);
    click(h.badge);
    click(h.popover()?.querySelector('.popover-close') ?? null);
    expect(h.popover()).toBeNull();
  });

  it('Escape closes it and returns focus to the badge', () => {
    const h: Mounted = mountBadge(ERROR);
    click(h.badge);
    (h.popover()?.querySelector<HTMLElement>('.inside') as HTMLElement).focus();
    pressEscape();
    expect(h.popover()).toBeNull();
    expect(document.activeElement).toBe(h.badge);
  });

  it('a click outside closes it', () => {
    const h: Mounted = mountBadge(ERROR);
    click(h.badge);
    click(h.target.querySelector('.outside'));
    expect(h.popover()).toBeNull();
  });

  // edge

  it('a click inside leaves it open', () => {
    const h: Mounted = mountBadge(ERROR);
    click(h.badge);
    click(h.popover()?.querySelector('.inside') ?? null);
    expect(h.popover()).not.toBeNull();
  });

  it('Escape with the popover closed changes nothing', () => {
    const h: Mounted = mountBadge(ERROR);
    pressEscape();
    expect(h.popover()).toBeNull();
    expect(h.badge.getAttribute('aria-expanded')).toBe('false');
  });

  it('the owner can open it (a toast or a reveal request)', () => {
    const h: Mounted = mountBadge({ ...ERROR, open: true });
    expect(h.popover()).not.toBeNull();
    expect(h.badge.getAttribute('aria-expanded')).toBe('true');
  });

  it('is a dialog named by the log title', () => {
    const h: Mounted = mountBadge(ERROR);
    click(h.badge);
    expect(h.popover()?.getAttribute('role')).toBe('dialog');
    expect(h.popover()?.getAttribute('aria-label')).toBe('index log');
  });

});
