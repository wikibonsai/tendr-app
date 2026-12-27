import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { hotkeys, isRecording, viewHotkeys } from '$lib/gui/interact/hotkeys/store';
import { handleGlobalKeydown, handleEditorKeydown } from '$lib/gui/interact/hotkeys/handler';
import { logged } from '../../../fixtures/logged';
import { VIEW_TOOLS } from '../../tools/fixtures/view-tools';

// view-activation bindings come from the tool registry (the app defines them at boot)
beforeAll(() => { hotkeys.define(viewHotkeys(VIEW_TOOLS)); });

// helpers

function makeKeyEvent(
  opts: {
    key: string;
    metaKey?: boolean;
    ctrlKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
  },
): KeyboardEvent {
  return new KeyboardEvent('keydown', {
    key: opts.key,
    metaKey: opts.metaKey || false,
    ctrlKey: opts.ctrlKey || false,
    altKey: opts.altKey || false,
    shiftKey: opts.shiftKey || false,
    cancelable: true,
    bubbles: true,
  });
}

// tests

describe('handleGlobalKeydown', () => {

  beforeEach(() => {
    hotkeys.resetAll();
    isRecording.set(false);
    hotkeys.unregister('global.wizard');
    hotkeys.unregister('global.searchAll');
  });

  it('fires matching global action', () => {
    const spy = vi.fn();
    hotkeys.register('global.wizard', spy);
    const event = makeKeyEvent({ key: 'k', metaKey: true });
    const handled = handleGlobalKeydown(event);
    expect(handled).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('does not fire editor actions', () => {
    const spy = vi.fn();
    hotkeys.register('editor.find', spy);
    const event = makeKeyEvent({ key: 'f', metaKey: true });
    const handled = handleGlobalKeydown(event);
    expect(handled).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });

  it('returns false when no binding matches', () => {
    const event = makeKeyEvent({ key: 'x', metaKey: true });
    const handled = handleGlobalKeydown(event);
    expect(handled).toBe(false);
  });

  it('returns false when no action registered for matching binding', () => {
    // global.wizard matches Cmd+K but no action registered
    const event = makeKeyEvent({ key: 'k', metaKey: true });
    const handled = handleGlobalKeydown(event);
    expect(handled).toBe(false);
  });

  it('respects custom key bindings', () => {
    const spy = vi.fn();
    hotkeys.register('global.wizard', spy);
    hotkeys.setKey('global.wizard', 'Cmd+P');

    // old key should not fire
    const oldEvent = makeKeyEvent({ key: 'k', metaKey: true });
    handleGlobalKeydown(oldEvent);
    expect(spy).not.toHaveBeenCalled();

    // new key should fire
    const newEvent = makeKeyEvent({ key: 'p', metaKey: true });
    handleGlobalKeydown(newEvent);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('fires searchAll on Cmd+Shift+F', () => {
    const spy = vi.fn();
    hotkeys.register('global.searchAll', spy);
    const event = makeKeyEvent({ key: 'f', metaKey: true, shiftKey: true });
    const handled = handleGlobalKeydown(event);
    expect(handled).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('fires settings on Cmd+,', () => {
    const spy = vi.fn();
    hotkeys.register('global.settings', spy);
    const event = makeKeyEvent({ key: ',', metaKey: true });
    const handled = handleGlobalKeydown(event);
    expect(handled).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('fires closeTab on Cmd+W', () => {
    const spy = vi.fn();
    hotkeys.register('global.closeTab', spy);
    const event = makeKeyEvent({ key: 'w', metaKey: true });
    const handled = handleGlobalKeydown(event);
    expect(handled).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('fires tabLeft on Cmd+Alt+ArrowLeft', () => {
    const spy = vi.fn();
    hotkeys.register('global.tabLeft', spy);
    const event = makeKeyEvent({ key: 'ArrowLeft', metaKey: true, altKey: true });
    const handled = handleGlobalKeydown(event);
    expect(handled).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('fires tabRight on Cmd+Alt+ArrowRight', () => {
    const spy = vi.fn();
    hotkeys.register('global.tabRight', spy);
    const event = makeKeyEvent({ key: 'ArrowRight', metaKey: true, altKey: true });
    const handled = handleGlobalKeydown(event);
    expect(handled).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('fires splitH on Cmd+Shift+D', () => {
    const spy = vi.fn();
    hotkeys.register('global.splitH', spy);
    const event = makeKeyEvent({ key: 'd', metaKey: true, shiftKey: true });
    const handled = handleGlobalKeydown(event);
    expect(handled).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('fires splitV on Cmd+Shift+E', () => {
    const spy = vi.fn();
    hotkeys.register('global.splitV', spy);
    const event = makeKeyEvent({ key: 'e', metaKey: true, shiftKey: true });
    const handled = handleGlobalKeydown(event);
    expect(handled).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  // view-activation bindings ship UNBOUND; a user-assigned key dispatches the action.
  it('fires viewFileTree on its assigned Cmd+Shift+1 (! on macOS)', () => {
    const spy = vi.fn();
    hotkeys.register('global.viewFileTree', spy);
    hotkeys.setKey('global.viewFileTree', 'Cmd+Shift+1');
    // macOS produces ! for Shift+1
    const event = makeKeyEvent({ key: '!', metaKey: true, shiftKey: true });
    const handled = handleGlobalKeydown(event);
    expect(handled).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('fires viewGraph on its assigned Cmd+Shift+3 (# on macOS)', () => {
    const spy = vi.fn();
    hotkeys.register('global.viewGraph', spy);
    hotkeys.setKey('global.viewGraph', 'Cmd+Shift+3');
    const event = makeKeyEvent({ key: '#', metaKey: true, shiftKey: true });
    const handled = handleGlobalKeydown(event);
    expect(handled).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('fires viewContextPhase on its assigned Cmd+Shift+8 (* on macOS)', () => {
    const spy = vi.fn();
    hotkeys.register('global.viewContextPhase', spy);
    hotkeys.setKey('global.viewContextPhase', 'Cmd+Shift+8');
    const event = makeKeyEvent({ key: '*', metaKey: true, shiftKey: true });
    const handled = handleGlobalKeydown(event);
    expect(handled).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('does NOT fire an unbound view binding (blank default)', () => {
    const spy = vi.fn();
    hotkeys.register('global.viewSearch', spy);   // ships with a blank key
    const event = makeKeyEvent({ key: '$', metaKey: true, shiftKey: true });
    handleGlobalKeydown(event);
    expect(spy).not.toHaveBeenCalled();
  });

  // failure tier: a global action may be async (e.g. global.closeTab awaits a
  // deleted-file confirm). The dispatcher invokes it fire-and-forget, so a rejection
  // must reach a reporting .catch, not float as an unhandled rejection.
  it('logs a rejecting async global action as an error (not a floating promise)', async () => {
    hotkeys.register('global.wizard', async () => { throw new Error('action blew up'); });
    const handled = handleGlobalKeydown(makeKeyEvent({ key: 'k', metaKey: true }));
    expect(handled).toBe(true);
    await Promise.resolve();   // flush the dispatcher's .catch microtask
    await Promise.resolve();
    expect(logged('error')).toContainEqual(expect.objectContaining({
      tag: '[hotkeys]', args: [expect.stringContaining('global.wizard'), expect.any(Error)] }));
  });

  it('suppresses all actions when isRecording is true', () => {
    const spy = vi.fn();
    hotkeys.register('global.wizard', spy);
    isRecording.set(true);
    const event = makeKeyEvent({ key: 'k', metaKey: true });
    const handled = handleGlobalKeydown(event);
    expect(handled).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });

  it('resumes actions when isRecording returns to false', () => {
    const spy = vi.fn();
    hotkeys.register('global.wizard', spy);
    isRecording.set(true);
    handleGlobalKeydown(makeKeyEvent({ key: 'k', metaKey: true }));
    expect(spy).not.toHaveBeenCalled();
    isRecording.set(false);
    handleGlobalKeydown(makeKeyEvent({ key: 'k', metaKey: true }));
    expect(spy).toHaveBeenCalledTimes(1);
  });

});

describe('handleEditorKeydown', () => {

  beforeEach(() => {
    hotkeys.resetAll();
    isRecording.set(false);
    hotkeys.unregister('editor.find');
    hotkeys.unregister('editor.findReplace');
    hotkeys.unregister('editor.undo');
  });

  it('fires matching editor action', () => {
    const spy = vi.fn();
    hotkeys.register('editor.find', spy);
    const event = makeKeyEvent({ key: 'f', metaKey: true });
    const handled = handleEditorKeydown(event);
    expect(handled).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('does not fire global actions', () => {
    const spy = vi.fn();
    hotkeys.register('global.wizard', spy);
    const event = makeKeyEvent({ key: 'k', metaKey: true });
    const handled = handleEditorKeydown(event);
    expect(handled).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });

  it('returns false when no binding matches', () => {
    const event = makeKeyEvent({ key: 'x', metaKey: true });
    const handled = handleEditorKeydown(event);
    expect(handled).toBe(false);
  });

  it('respects custom key bindings', () => {
    const spy = vi.fn();
    hotkeys.register('editor.find', spy);
    hotkeys.setKey('editor.find', 'Cmd+Shift+P');

    // old key (Cmd+F) should not fire
    const oldEvent = makeKeyEvent({ key: 'f', metaKey: true });
    handleEditorKeydown(oldEvent);
    expect(spy).not.toHaveBeenCalled();

    // new key (Cmd+Shift+P) should fire
    const newEvent = makeKeyEvent({ key: 'p', metaKey: true, shiftKey: true });
    handleEditorKeydown(newEvent);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('handles Cmd+Alt+F (find replace) with macOS ƒ', () => {
    const spy = vi.fn();
    hotkeys.register('editor.findReplace', spy);
    const event = makeKeyEvent({ key: 'ƒ', metaKey: true, altKey: true });
    const handled = handleEditorKeydown(event);
    expect(handled).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('handles Escape for closeSearch', () => {
    const spy = vi.fn();
    hotkeys.register('editor.closeSearch', spy);
    const event = makeKeyEvent({ key: 'Escape' });
    const handled = handleEditorKeydown(event);
    expect(handled).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('suppresses all editor actions when isRecording is true', () => {
    const spy = vi.fn();
    hotkeys.register('editor.find', spy);
    isRecording.set(true);
    const event = makeKeyEvent({ key: 'f', metaKey: true });
    const handled = handleEditorKeydown(event);
    expect(handled).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });

});
