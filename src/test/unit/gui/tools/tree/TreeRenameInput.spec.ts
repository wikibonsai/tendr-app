import { describe, it, expect, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import TreeRenameInput from '$lib/gui/tools/tree/TreeRenameInput.svelte';

interface Mounted {
  input: HTMLInputElement;
  target: HTMLElement;
  destroy: () => void;
}

interface InputProps {
  value: string;
  onplaced?: (rect: DOMRect) => void;
  hint?: string | null;
  note?: string | null;
  suffix?: string;
  placeholder?: string;
  selectAll?: boolean;
  selectStem?: boolean;
  oncommit?: () => void;
  oncancel?: () => void;
}

function mountInput(props: InputProps): Mounted {
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const instance: Record<string, unknown> = mount(TreeRenameInput, { target, props });
  flushSync();
  const input = target.querySelector('input.tree-rename-input') as HTMLInputElement;
  return { input, target, destroy: (): void => { unmount(instance); target.remove(); } };
}

describe('TreeRenameInput', () => {

  it('renders a themed input seeded with the value + placeholder', () => {
    const h = mountInput({ value: 'note', placeholder: 'name…' });
    expect(h.input).not.toBeNull();
    expect(h.input.value).toBe('note');
    expect(h.input.placeholder).toBe('name…');
    h.destroy();
  });

  it('autofocuses on mount', () => {
    const h = mountInput({ value: 'note' });
    expect(document.activeElement).toBe(h.input);
    h.destroy();
  });

  it('selectAll selects the whole value (rename); default leaves no range (create)', () => {
    const h = mountInput({ value: 'hello', selectAll: true });
    expect(h.input.selectionStart).toBe(0);
    expect(h.input.selectionEnd).toBe('hello'.length);
    h.destroy();

    const h2 = mountInput({ value: 'hello' });
    expect(h2.input.selectionStart).toBe(h2.input.selectionEnd); // no selection range
    h2.destroy();
  });

  it('selectStem selects the name before its last dot', () => {
    const h = mountInput({ value: 'archive.tar.gz', selectStem: true });
    expect([h.input.selectionStart, h.input.selectionEnd]).toEqual([0, 'archive.tar'.length]);
    h.destroy();
  });

  it('selectStem selects a name with no dot whole', () => {
    const h = mountInput({ value: 'README', selectStem: true });
    expect([h.input.selectionStart, h.input.selectionEnd]).toEqual([0, 'README'.length]);
    h.destroy();
  });

  it('selectStem selects a dotfile name whole', () => {
    const h = mountInput({ value: '.gitignore', selectStem: true });
    expect([h.input.selectionStart, h.input.selectionEnd]).toEqual([0, '.gitignore'.length]);
    h.destroy();
  });

  // commit + cancel live HERE, once, so both trees settle the same way

  it('Enter commits once, and keeps the key from the window handlers', () => {
    const oncommit = vi.fn();
    const oncancel = vi.fn();
    const h = mountInput({ value: 'x', oncommit, oncancel });
    const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    const stop = vi.spyOn(ev, 'stopPropagation');
    h.input.dispatchEvent(ev);
    expect(oncommit).toHaveBeenCalledOnce();
    expect(oncancel).not.toHaveBeenCalled();
    expect(ev.defaultPrevented).toBe(true);
    expect(stop).toHaveBeenCalled();
    h.destroy();
  });

  it('Escape cancels once, and keeps the key from the window (exit fullscreen)', () => {
    const oncommit = vi.fn();
    const oncancel = vi.fn();
    const h = mountInput({ value: 'x', oncommit, oncancel });
    const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    const stop = vi.spyOn(ev, 'stopPropagation');
    h.input.dispatchEvent(ev);
    expect(oncancel).toHaveBeenCalledOnce();
    expect(oncommit).not.toHaveBeenCalled();
    expect(ev.defaultPrevented).toBe(true);
    expect(stop).toHaveBeenCalled();
    h.destroy();
  });

  it('other keys are left to the input (typing never commits or cancels)', () => {
    const oncommit = vi.fn();
    const oncancel = vi.fn();
    const h = mountInput({ value: 'x', oncommit, oncancel });
    const ev = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
    h.input.dispatchEvent(ev);
    expect(oncommit).not.toHaveBeenCalled();
    expect(oncancel).not.toHaveBeenCalled();
    expect(ev.defaultPrevented).toBe(false);
    h.destroy();
  });

  it('clicking away (blur) cancels', () => {
    const oncancel = vi.fn();
    const h = mountInput({ value: 'x', oncancel });
    h.input.dispatchEvent(new FocusEvent('blur'));
    expect(oncancel).toHaveBeenCalledOnce();
    h.destroy();
  });

  it('autofocus on mount is not a cancel', () => {
    const oncancel = vi.fn();
    const h = mountInput({ value: 'x', oncancel });
    flushSync();
    expect(document.activeElement).toBe(h.input);
    expect(oncancel).not.toHaveBeenCalled();
    h.destroy();
  });

  // the trap: confirming unmounts the input, and an unmounting input blurs
  it('the blur after Enter is not a cancel', () => {
    const oncommit = vi.fn();
    const oncancel = vi.fn();
    const h = mountInput({ value: 'x', oncommit, oncancel });
    h.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    h.input.dispatchEvent(new FocusEvent('blur'));
    expect(oncommit).toHaveBeenCalledOnce();
    expect(oncancel).not.toHaveBeenCalled();
    h.destroy();
  });

  it('the blur after Escape does not cancel twice', () => {
    const oncancel = vi.fn();
    const h = mountInput({ value: 'x', oncancel });
    h.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    h.input.dispatchEvent(new FocusEvent('blur'));
    expect(oncancel).toHaveBeenCalledOnce();
    h.destroy();
  });

  it('a second blur (focus pulled away during unmount) does not cancel twice', () => {
    const oncancel = vi.fn();
    const h = mountInput({ value: 'x', oncancel });
    h.input.dispatchEvent(new FocusEvent('blur'));
    h.input.dispatchEvent(new FocusEvent('blur'));
    expect(oncancel).toHaveBeenCalledOnce();
    h.destroy();
  });

  it('once settled, Enter no longer commits (no double-fire into the command)', () => {
    const oncommit = vi.fn();
    const oncancel = vi.fn();
    const h = mountInput({ value: 'x', oncommit, oncancel });
    h.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    h.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(oncommit).toHaveBeenCalledOnce();
    h.destroy();
  });

  // "pick another name" reopens the input as a NEW instance: it must start unsettled
  it('a reopened input starts fresh: its own blur cancels', () => {
    const first = vi.fn();
    const h1 = mountInput({ value: 'x', oncancel: first });
    h1.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    h1.destroy();
    const second = vi.fn();
    const h2 = mountInput({ value: 'x', oncancel: second });
    expect(second).not.toHaveBeenCalled();
    h2.input.dispatchEvent(new FocusEvent('blur'));
    expect(second).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
    h2.destroy();
  });

  it('swallows click (stopPropagation) so editing never triggers the underlying row', () => {
    // NB: onclick is a Svelte-delegated event, so the guarantee is expressed by
    // the handler calling stopPropagation (which a sibling delegated row handler
    // honors) — not observable via a native ancestor listener in jsdom.
    const h = mountInput({ value: 'x' });
    const ev = new MouseEvent('click', { bubbles: true });
    const stop = vi.spyOn(ev, 'stopPropagation');
    h.input.dispatchEvent(ev);
    expect(stop).toHaveBeenCalled();
    h.destroy();
  });

  // the tree's rows clip their overflow, so the hint has to live outside them
  it('shows a hint on document.body, outside anything that clips', () => {
    const h = mountInput({ value: 'x', hint: 'name exists, try another' });
    const hint: Element | null = document.body.querySelector('[role="status"]');
    expect(hint?.textContent).toBe('name exists, try another');
    expect(hint?.parentElement).toBe(document.body);
    expect(h.target.querySelector('[role="status"]')).toBeNull();
    h.destroy();
  });

  it('places the hint just under the input', () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
                   .mockReturnValue({ left: 40, bottom: 100, top: 80 } as DOMRect);
    const h = mountInput({ value: 'x', hint: 'taken' });
    const hint = document.body.querySelector('[role="status"]') as HTMLElement;
    expect(hint.style.left).toBe('40px');
    expect(hint.style.top).toBe('104px');
    h.destroy();
    rect.mockRestore();
  });

  it('flips the hint above an input at the bottom of the window', () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
                   .mockReturnValue({ left: 40, bottom: window.innerHeight - 2, top: window.innerHeight - 22 } as DOMRect);
    const h = mountInput({ value: 'x', hint: 'taken' });
    const hint = document.body.querySelector('[role="status"]') as HTMLElement;
    expect(parseFloat(hint.style.top)).toBeLessThan(window.innerHeight - 22);
    h.destroy();
    rect.mockRestore();
  });

  it('removes the hint with the input', () => {
    const h = mountInput({ value: 'x', hint: 'taken' });
    h.destroy();
    expect(document.body.querySelector('[role="status"]')).toBeNull();
  });

  it('reports where it sits, so a hint can flash there after it closes', () => {
    const onplaced = vi.fn();
    const h = mountInput({ value: 'x', onplaced });
    expect(onplaced).toHaveBeenCalledOnce();
    h.destroy();
  });

  it('shows no hint by default', () => {
    const h = mountInput({ value: 'x' });
    expect(document.body.querySelector('[role="status"]')).toBeNull();
    h.destroy();
  });

  // a note stays for the whole edit; a hint flashes and fades
  it('shows a note from the moment it opens, placed under the input', () => {
    const rect: DOMRect = { left: 40, top: 80, bottom: 100 } as DOMRect;
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect);
    const h = mountInput({ value: 'x', note: 'editing the filename' });
    const note = document.body.querySelector('[role="status"]') as HTMLElement;
    expect(note.textContent).toBe('editing the filename');
    expect(note.style.left).toBe('40px');
    expect(note.style.top).toBe('104px');
    spy.mockRestore();
    h.destroy();
  });

  it('keeps a note from fading', () => {
    const h = mountInput({ value: 'x', note: 'editing the filename' });
    expect(document.body.querySelector('[role="status"]')?.classList.contains('persist')).toBe(true);
    h.destroy();
  });

  it('lets a hint fade', () => {
    const h = mountInput({ value: 'x', hint: 'taken' });
    expect(document.body.querySelector('[role="status"]')?.classList.contains('persist')).toBe(false);
    h.destroy();
  });

  it('shows the hint in place of the note, one pill at a time', () => {
    const h = mountInput({ value: 'x', note: 'editing the filename', hint: 'taken' });
    const pills: NodeListOf<Element> = document.body.querySelectorAll('[role="status"]');
    expect(pills.length).toBe(1);
    expect(pills[0].textContent).toBe('taken');
    h.destroy();
  });

  it('removes the note with the input', () => {
    const h = mountInput({ value: 'x', note: 'editing the filename' });
    h.destroy();
    expect(document.body.querySelector('[role="status"]')).toBeNull();
  });

  it('shows a suffix after the input, outside the value', () => {
    const h = mountInput({ value: 'note', suffix: '.md' });
    expect(h.input.nextElementSibling?.textContent).toBe('.md');
    expect(h.input.value).toBe('note');
    h.destroy();
  });

  it('shows no suffix by default', () => {
    const h = mountInput({ value: 'note' });
    expect(h.target.querySelector('.tree-rename-suffix')).toBeNull();
    h.destroy();
  });

});
