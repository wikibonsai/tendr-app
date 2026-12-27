import { describe, it, expect, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import RootCell from '$lib/gui/tools/tree/RootCell.svelte';

interface Mounted {
  cell: HTMLElement;
  target: HTMLElement;
  destroy: () => void;
}

interface RootProps {
  name: string;
  selected?: boolean;
  dropInside?: boolean;
  title?: string;
  hoverStyle?: string;
  onselect?: () => void;
  onopen?: () => void;
  oncontextmenu?: (e: MouseEvent) => void;
}

function mountRoot(props: RootProps): Mounted {
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const instance: Record<string, unknown> = mount(RootCell, { target, props });
  flushSync();
  const cell = target.querySelector('.root-cell') as HTMLElement;
  return { cell, target, destroy: (): void => { unmount(instance); target.remove(); } };
}

describe('RootCell', () => {

  it('renders the root name + title', () => {
    const h = mountRoot({ name: 'my-vault', title: 'root folder' });
    expect(h.cell.querySelector('.root-name')?.textContent).toBe('my-vault');
    expect(h.cell.getAttribute('title')).toBe('root folder');
    h.destroy();
  });

  it('reflects the selected create-target state as a class', () => {
    const h = mountRoot({ name: 'v', selected: false });
    expect(h.cell.classList.contains('selected')).toBe(false);
    h.destroy();

    const h2 = mountRoot({ name: 'v', selected: true });
    expect(h2.cell.classList.contains('selected')).toBe(true);
    h2.destroy();
  });

  it('marks a drop inside the root while a drag is over it', () => {
    const h = mountRoot({ name: 'v', dropInside: true });
    expect(h.cell.classList.contains('drop-inside')).toBe(true);
    h.destroy();
  });

  it('carries no drop mark at rest', () => {
    const h = mountRoot({ name: 'v' });
    expect(h.cell.classList.contains('drop-inside')).toBe(false);
    h.destroy();
  });

  it('click selects the root (so a create targets it)', () => {
    const onselect = vi.fn();
    const h = mountRoot({ name: 'v', onselect });
    h.cell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onselect).toHaveBeenCalledOnce();
    h.destroy();
  });

  it('clicking the NAME text opens the root (not just selects) when openable', () => {
    // ruled 2026-09-19: a slight divergence from child rows — the root's text
    // is a direct open affordance; the rest of the cell still selects
    const onselect = vi.fn();
    const onopen = vi.fn();
    const h = mountRoot({ name: 'v', onselect, onopen });
    (h.cell.querySelector('.root-name') as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onopen).toHaveBeenCalledOnce();
    expect(onselect).not.toHaveBeenCalled();
    h.destroy();
  });

  it('name click falls through to select when the root cannot open (file tree)', () => {
    const onselect = vi.fn();
    const h = mountRoot({ name: 'v', onselect });
    (h.cell.querySelector('.root-name') as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onselect).toHaveBeenCalledOnce();
    h.destroy();
  });

  it('double-click opens the root', () => {
    const onopen = vi.fn();
    const h = mountRoot({ name: 'v', onopen });
    h.cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(onopen).toHaveBeenCalledOnce();
    h.destroy();
  });

  it('right-click invokes the context-menu handler with the event', () => {
    const oncontextmenu = vi.fn();
    const h = mountRoot({ name: 'v', oncontextmenu });
    h.cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    expect(oncontextmenu).toHaveBeenCalledOnce();
    expect(oncontextmenu.mock.calls[0][0]).toBeInstanceOf(MouseEvent);
    h.destroy();
  });

  it('carries the doctype hover-style onto the cell (root tints like child rows)', () => {
    // knowtree passes doctypeHoverStyle(rootName) — the cell's name rules read
    // var(--hover-doctype, --wb-syntax-wiki), so root hover/select tints to the
    // root doctype's color instead of always-default-green
    const h = mountRoot({ name: 'v', hoverStyle: '--hover-doctype: #d4a017;' });
    expect(h.cell.getAttribute('style')).toContain('--hover-doctype: #d4a017');
    h.destroy();
  });

  it('no hover-style → no inline style (file tree root, undeclared doctypes)', () => {
    const h = mountRoot({ name: 'v' });
    expect(h.cell.getAttribute('style') || '').not.toContain('--hover-doctype');
    h.destroy();
  });

  it('omits the leading slot when none is provided', () => {
    const h = mountRoot({ name: 'v' });
    expect(h.cell.querySelector('.root-leading')).toBeNull();
    h.destroy();
  });

  it('is safe to activate with no handlers wired (all callbacks optional)', () => {
    const h = mountRoot({ name: 'v' });
    expect(() => {
      h.cell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      h.cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      h.cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    }).not.toThrow();
    h.destroy();
  });

});
