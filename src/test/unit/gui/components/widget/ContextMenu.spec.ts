import { describe, it, expect, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import ContextMenu from '$lib/gui/components/widget/ContextMenu.svelte';
import { addComponentCss } from '../../../fixtures/component-css';
import { hoverText } from '../../../fixtures/hover';

type MenuEntry =
  | { label: string; onclick: () => void; disabled?: boolean; danger?: boolean; title?: string }
  | { separator: true };

interface MenuProps {
  open: boolean;
  x?: number;
  y?: number;
  items: MenuEntry[];
  onclose: () => void;
}

interface Mounted {
  root: HTMLElement;
  menu: () => HTMLElement | null;
  items: () => HTMLElement[];
  destroy: () => void;
}

function mountMenu(props: MenuProps): Mounted {
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const instance: Record<string, unknown> = mount(ContextMenu, { target, props: { x: 0, y: 0, ...props } });
  flushSync();
  return {
    root: target,
    menu: (): HTMLElement | null => target.querySelector('.context-menu'),
    items: (): HTMLElement[] => Array.from(target.querySelectorAll('.context-menu li')),
    destroy: (): void => { unmount(instance); target.remove(); },
  };
}

describe('ContextMenu', () => {

  it('renders nothing when closed', () => {
    const h = mountMenu({ open: false, items: [{ label: 'A', onclick: (): void => {} }], onclose: (): void => {} });
    expect(h.menu()).toBeNull();
    h.destroy();
  });

  it('renders nothing when open but there are no actionable items', () => {
    const h = mountMenu({ open: true, items: [], onclose: (): void => {} });
    expect(h.menu()).toBeNull();
    h.destroy();
  });

  it('renders item labels and positions the menu at (x, y) when open', () => {
    const h = mountMenu({
      open: true, x: 12, y: 34,
      items: [{ label: 'Rename', onclick: (): void => {} }, { label: 'Delete', onclick: (): void => {} }],
      onclose: (): void => {},
    });
    const menu = h.menu();
    expect(menu).not.toBeNull();
    expect(h.items().map((li: HTMLElement): string => (li.textContent ?? '').trim())).toEqual(['Rename', 'Delete']);
    // jsdom has no layout (rect = 0) so clampToViewport is a no-op — the menu keeps x/y
    expect(menu!.style.left).toBe('12px');
    expect(menu!.style.top).toBe('34px');
    h.destroy();
  });

  it('renders a separator as an <hr> between items', () => {
    const h = mountMenu({
      open: true,
      items: [{ label: 'A', onclick: (): void => {} }, { separator: true }, { label: 'B', onclick: (): void => {} }],
      onclose: (): void => {},
    });
    expect(h.root.querySelectorAll('.context-menu hr').length).toBe(1);
    expect(h.items().length).toBe(2);
    h.destroy();
  });

  it('clicking an item runs its onclick then closes', () => {
    const onclick = vi.fn();
    const onclose = vi.fn();
    const h = mountMenu({ open: true, items: [{ label: 'Go', onclick }], onclose });
    h.items()[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onclick).toHaveBeenCalledOnce();
    expect(onclose).toHaveBeenCalledOnce();
    h.destroy();
  });

  it('a disabled item neither runs its handler nor closes', () => {
    const onclick = vi.fn();
    const onclose = vi.fn();
    const h = mountMenu({ open: true, items: [{ label: 'Nope', onclick, disabled: true }], onclose });
    const li = h.items()[0];
    expect(li.classList.contains('disabled')).toBe(true);
    li.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onclick).not.toHaveBeenCalled();
    expect(onclose).not.toHaveBeenCalled();
    h.destroy();
  });

  it('an item with a title shows it on hover; one without has no title', () => {
    const h = mountMenu({
      open: true,
      items: [
        { label: 'Nope', onclick: (): void => {}, disabled: true, title: 'missing: /v has no .tendr folder, so it is not a vault' },
        { label: 'Fine', onclick: (): void => {} },
      ],
      onclose: (): void => {},
    });
    expect(h.items()[0].getAttribute('title')).toBe('missing: /v has no .tendr folder, so it is not a vault');
    expect(h.items()[1].hasAttribute('title')).toBe(false);
    h.destroy();
  });

  it('happy path: a disabled item with a title shows that title on hover', () => {
    const removeCss: () => void = addComponentCss('src/lib/gui/components/widget/ContextMenu.svelte');
    const h = mountMenu({ open: true, items: [{ label: 'Nope', onclick: (): void => {}, disabled: true, title: 'why not' }], onclose: (): void => {} });
    expect(hoverText(h.items()[0])).toBe('why not');
    h.destroy();
    removeCss();
  });

  it('edge case: inside an element with a title, an item without one shows no tooltip on hover', () => {
    const removeCss: () => void = addComponentCss('src/lib/gui/components/widget/ContextMenu.svelte');
    const h = mountMenu({
      open: true,
      items: [{ label: 'Fine', onclick: (): void => {} }, { label: 'Nope', onclick: (): void => {}, disabled: true }],
      onclose: (): void => {},
    });
    h.root.setAttribute('title', 'the header around the menu');
    expect(hoverText(h.items()[0])).toBe('');
    expect(hoverText(h.items()[1])).toBe('');
    h.destroy();
    removeCss();
  });

  it('marks danger items with a class', () => {
    const h = mountMenu({ open: true, items: [{ label: 'Delete', onclick: (): void => {}, danger: true }], onclose: (): void => {} });
    expect(h.items()[0].classList.contains('danger')).toBe(true);
    h.destroy();
  });

  it('closes on an outside click', () => {
    const onclose = vi.fn();
    const h = mountMenu({ open: true, items: [{ label: 'A', onclick: (): void => {} }], onclose });
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onclose).toHaveBeenCalled();
    h.destroy();
  });

  it('does NOT close when clicking inside the menu chrome (non-item)', () => {
    const onclose = vi.fn();
    const h = mountMenu({ open: true, items: [{ label: 'A', onclick: (): void => {} }], onclose });
    h.menu()!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onclose).not.toHaveBeenCalled();
    h.destroy();
  });

  it('closes on Escape', () => {
    const onclose = vi.fn();
    const h = mountMenu({ open: true, items: [{ label: 'A', onclick: (): void => {} }], onclose });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onclose).toHaveBeenCalled();
    h.destroy();
  });

});
