import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { get } from 'svelte/store';
import { hotkeys, parseKeyCombo, matchesEvent, eventToCombo, formatCombo, isRecording, viewHotkeys } from '$lib/gui/interact/hotkeys/store';
import type { Hotkey, ParsedKey } from '$lib/gui/interact/hotkeys/types';
import { VIEW_TOOLS } from '../../tools/fixtures/view-tools';

// view-activation bindings come from the tool registry (the app defines them at boot)
beforeAll(() => { hotkeys.define(viewHotkeys(VIEW_TOOLS)); });

// helpers

function makeKeyEvent(
  opts: {
    key: string;
    code?: string;
    metaKey?: boolean;
    ctrlKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
  },
): KeyboardEvent {
  return new KeyboardEvent('keydown', {
    key: opts.key,
    code: opts.code || '',
    metaKey: opts.metaKey || false,
    ctrlKey: opts.ctrlKey || false,
    altKey: opts.altKey || false,
    shiftKey: opts.shiftKey || false,
  });
}

// tests

describe('parseKeyCombo', () => {

  it('parses Cmd+K', () => {
    const parsed: ParsedKey = parseKeyCombo('Cmd+K');
    expect(parsed.meta).toBe(true);
    expect(parsed.ctrl).toBe(false);
    expect(parsed.alt).toBe(false);
    expect(parsed.shift).toBe(false);
    expect(parsed.key).toBe('k');
  });

  it('parses Cmd+Shift+F', () => {
    const parsed: ParsedKey = parseKeyCombo('Cmd+Shift+F');
    expect(parsed.meta).toBe(true);
    expect(parsed.shift).toBe(true);
    expect(parsed.key).toBe('f');
  });

  it('parses Cmd+Alt+F', () => {
    const parsed: ParsedKey = parseKeyCombo('Cmd+Alt+F');
    expect(parsed.meta).toBe(true);
    expect(parsed.alt).toBe(true);
    expect(parsed.key).toBe('f');
  });

  it('parses Escape (no modifiers)', () => {
    const parsed: ParsedKey = parseKeyCombo('Escape');
    expect(parsed.meta).toBe(false);
    expect(parsed.ctrl).toBe(false);
    expect(parsed.alt).toBe(false);
    expect(parsed.shift).toBe(false);
    expect(parsed.key).toBe('escape');
  });

  it('parses Option as Alt', () => {
    const parsed: ParsedKey = parseKeyCombo('Cmd+Option+F');
    expect(parsed.alt).toBe(true);
    expect(parsed.meta).toBe(true);
    expect(parsed.key).toBe('f');
  });

  it('parses Ctrl modifier', () => {
    const parsed: ParsedKey = parseKeyCombo('Ctrl+S');
    expect(parsed.ctrl).toBe(true);
    expect(parsed.meta).toBe(false);
    expect(parsed.key).toBe('s');
  });

  it('parses Meta modifier', () => {
    const parsed: ParsedKey = parseKeyCombo('Meta+A');
    expect(parsed.meta).toBe(true);
    expect(parsed.key).toBe('a');
  });

  it('handles extra whitespace', () => {
    const parsed: ParsedKey = parseKeyCombo('Cmd + Shift + Z');
    expect(parsed.meta).toBe(true);
    expect(parsed.shift).toBe(true);
    expect(parsed.key).toBe('z');
  });

  it('parses single key (no modifiers)', () => {
    const parsed: ParsedKey = parseKeyCombo('Tab');
    expect(parsed.meta).toBe(false);
    expect(parsed.key).toBe('tab');
  });

  it('parses all four modifiers', () => {
    const parsed: ParsedKey = parseKeyCombo('Cmd+Ctrl+Alt+Shift+X');
    expect(parsed.meta).toBe(true);
    expect(parsed.ctrl).toBe(true);
    expect(parsed.alt).toBe(true);
    expect(parsed.shift).toBe(true);
    expect(parsed.key).toBe('x');
  });

});

describe('matchesEvent', () => {

  it('Cmd+K matches metaKey+k', () => {
    const event = makeKeyEvent({ key: 'k', metaKey: true });
    expect(matchesEvent(event, 'Cmd+K')).toBe(true);
  });

  it('Cmd+K does not match k alone', () => {
    const event = makeKeyEvent({ key: 'k' });
    expect(matchesEvent(event, 'Cmd+K')).toBe(false);
  });

  it('Cmd+K does not match Cmd+Shift+K', () => {
    const event = makeKeyEvent({ key: 'k', metaKey: true, shiftKey: true });
    expect(matchesEvent(event, 'Cmd+K')).toBe(false);
  });

  it('Cmd+K does not match Cmd+Alt+K', () => {
    const event = makeKeyEvent({ key: 'k', metaKey: true, altKey: true });
    expect(matchesEvent(event, 'Cmd+K')).toBe(false);
  });

  it('Cmd+Shift+F matches metaKey+shiftKey+F', () => {
    const event = makeKeyEvent({ key: 'F', metaKey: true, shiftKey: true });
    expect(matchesEvent(event, 'Cmd+Shift+F')).toBe(true);
  });

  it('Cmd+Shift+F matches lowercase f with shift', () => {
    const event = makeKeyEvent({ key: 'f', metaKey: true, shiftKey: true });
    expect(matchesEvent(event, 'Cmd+Shift+F')).toBe(true);
  });

  it('Cmd+F does not match Cmd+Shift+F combo', () => {
    const event = makeKeyEvent({ key: 'f', metaKey: true });
    expect(matchesEvent(event, 'Cmd+Shift+F')).toBe(false);
  });

  it('Cmd+Alt+F matches macOS ƒ character', () => {
    const event = makeKeyEvent({ key: 'ƒ', metaKey: true, altKey: true });
    expect(matchesEvent(event, 'Cmd+Alt+F')).toBe(true);
  });

  it('Cmd+Alt+F also matches literal f with alt', () => {
    const event = makeKeyEvent({ key: 'f', metaKey: true, altKey: true });
    expect(matchesEvent(event, 'Cmd+Alt+F')).toBe(true);
  });

  it('Cmd+Alt+B matches macOS ∫ character', () => {
    const event = makeKeyEvent({ key: '∫', metaKey: true, altKey: true });
    expect(matchesEvent(event, 'Cmd+Alt+B')).toBe(true);
  });

  it('Cmd+Alt+B also matches literal b with alt', () => {
    const event = makeKeyEvent({ key: 'b', metaKey: true, altKey: true });
    expect(matchesEvent(event, 'Cmd+Alt+B')).toBe(true);
  });

  it('Escape matches Escape key', () => {
    const event = makeKeyEvent({ key: 'Escape' });
    expect(matchesEvent(event, 'Escape')).toBe(true);
  });

  it('Escape does not match Cmd+Escape', () => {
    const event = makeKeyEvent({ key: 'Escape', metaKey: true });
    expect(matchesEvent(event, 'Escape')).toBe(false);
  });

  it('case insensitive key matching', () => {
    const event = makeKeyEvent({ key: 'K', metaKey: true });
    expect(matchesEvent(event, 'Cmd+K')).toBe(true);
  });

  it('Ctrl in combo matches metaKey (Cmd/Ctrl unified as Mod)', () => {
    // Ctrl+S combo matches metaKey (Cmd on Mac) since Cmd/Ctrl are unified
    const metaEvent = makeKeyEvent({ key: 's', metaKey: true });
    expect(matchesEvent(metaEvent, 'Ctrl+S')).toBe(true);
  });

  it('Cmd in combo requires metaKey, not ctrlKey', () => {
    // on macOS, Cmd is metaKey — ctrlKey is the physical Ctrl key
    const ctrlEvent = makeKeyEvent({ key: 's', ctrlKey: true });
    expect(matchesEvent(ctrlEvent, 'Cmd+S')).toBe(false);
    const metaEvent = makeKeyEvent({ key: 's', metaKey: true });
    expect(matchesEvent(metaEvent, 'Cmd+S')).toBe(true);
  });

});

describe('parseKeyCombo — symbol keys (+/-/=)', () => {

  it('parses Cmd++ (trailing plus is the key, not a separator)', () => {
    const parsed: ParsedKey = parseKeyCombo('Cmd++');
    expect(parsed.meta).toBe(true);
    expect(parsed.shift).toBe(false);
    expect(parsed.key).toBe('+');
  });

  it('parses Cmd+Shift++', () => {
    const parsed: ParsedKey = parseKeyCombo('Cmd+Shift++');
    expect(parsed.meta).toBe(true);
    expect(parsed.shift).toBe(true);
    expect(parsed.key).toBe('+');
  });

  it('parses Cmd+- and Cmd+Shift+-', () => {
    expect(parseKeyCombo('Cmd+-').key).toBe('-');
    expect(parseKeyCombo('Cmd+-').shift).toBe(false);
    expect(parseKeyCombo('Cmd+Shift+-').key).toBe('-');
    expect(parseKeyCombo('Cmd+Shift+-').shift).toBe(true);
  });

});

describe('matchesEvent — symbol keys match by physical code', () => {

  // zoom out / left sidebar live on the Minus key; zoom in / right sidebar on Equal.
  it('Cmd+- matches Cmd + Minus (no shift)', () => {
    const event = makeKeyEvent({ key: '-', code: 'Minus', metaKey: true });
    expect(matchesEvent(event, 'Cmd+-')).toBe(true);
  });

  it('Cmd+- does NOT match when shift is held (that is the sidebar combo)', () => {
    const event = makeKeyEvent({ key: '_', code: 'Minus', metaKey: true, shiftKey: true });
    expect(matchesEvent(event, 'Cmd+-')).toBe(false);
    expect(matchesEvent(event, 'Cmd+Shift+-')).toBe(true);
  });

  it('Cmd++ matches Cmd + Equal regardless of the produced char', () => {
    // pressing the plus/equals key without shift yields '='; the code is what matters
    const event = makeKeyEvent({ key: '=', code: 'Equal', metaKey: true });
    expect(matchesEvent(event, 'Cmd++')).toBe(true);
  });

  it('Cmd+Shift++ matches Cmd+Shift + Equal (produces "+")', () => {
    const event = makeKeyEvent({ key: '+', code: 'Equal', metaKey: true, shiftKey: true });
    expect(matchesEvent(event, 'Cmd+Shift++')).toBe(true);
    expect(matchesEvent(event, 'Cmd++')).toBe(false);   // shift distinguishes it from zoom
  });

});

describe('zoom bindings', () => {

  it('default to Cmd++ (in), Cmd+- (out), Cmd+0 (reset)', () => {
    expect(hotkeys.getKey('global.zoomIn')).toBe('Cmd++');
    expect(hotkeys.getKey('global.zoomOut')).toBe('Cmd+-');
    expect(hotkeys.getKey('global.zoomReset')).toBe('Cmd+0');
  });

});

describe('eventToCombo', () => {

  it('converts Cmd+K', () => {
    const event = makeKeyEvent({ key: 'k', metaKey: true });
    expect(eventToCombo(event)).toBe('Cmd+K');
  });

  it('converts Cmd+Shift+F', () => {
    const event = makeKeyEvent({ key: 'F', metaKey: true, shiftKey: true });
    expect(eventToCombo(event)).toBe('Cmd+Shift+F');
  });

  it('converts Cmd+Alt+G', () => {
    const event = makeKeyEvent({ key: 'g', metaKey: true, altKey: true });
    expect(eventToCombo(event)).toBe('Cmd+Alt+G');
  });

  it('converts macOS ∫ (Cmd+Alt+B) back to Cmd+Alt+B', () => {
    const event = makeKeyEvent({ key: '∫', metaKey: true, altKey: true });
    expect(eventToCombo(event)).toBe('Cmd+Alt+B');
  });

  it('returns null for lone Meta modifier', () => {
    const event = makeKeyEvent({ key: 'Meta', metaKey: true });
    expect(eventToCombo(event)).toBeNull();
  });

  it('returns null for lone Shift modifier', () => {
    const event = makeKeyEvent({ key: 'Shift', shiftKey: true });
    expect(eventToCombo(event)).toBeNull();
  });

  it('returns null for lone Alt modifier', () => {
    const event = makeKeyEvent({ key: 'Alt', altKey: true });
    expect(eventToCombo(event)).toBeNull();
  });

  it('returns null for lone Control modifier', () => {
    const event = makeKeyEvent({ key: 'Control', ctrlKey: true });
    expect(eventToCombo(event)).toBeNull();
  });

  it('converts macOS ƒ back to F', () => {
    const event = makeKeyEvent({ key: 'ƒ', metaKey: true, altKey: true });
    expect(eventToCombo(event)).toBe('Cmd+Alt+F');
  });

  it('converts Escape', () => {
    const event = makeKeyEvent({ key: 'Escape' });
    expect(eventToCombo(event)).toBe('Escape');
  });

  it('converts Enter', () => {
    const event = makeKeyEvent({ key: 'Enter' });
    expect(eventToCombo(event)).toBe('Enter');
  });

  it('converts Tab', () => {
    const event = makeKeyEvent({ key: 'Tab' });
    expect(eventToCombo(event)).toBe('Tab');
  });

  it('capitalizes single character keys', () => {
    const event = makeKeyEvent({ key: 'a', metaKey: true });
    expect(eventToCombo(event)).toBe('Cmd+A');
  });

  it('preserves multi-char key names', () => {
    const event = makeKeyEvent({ key: 'ArrowUp' });
    expect(eventToCombo(event)).toBe('ArrowUp');
  });

});

describe('hotkeys store', () => {

  beforeEach(() => {
    hotkeys.resetAll();
  });

  describe('defaults', () => {

    it('has default bindings', () => {
      const bindings = get(hotkeys);
      expect(bindings.length).toBeGreaterThan(0);
    });

    it('includes global.wizard', () => {
      const bindings = get(hotkeys);
      const wizard = bindings.find(b => b.id === 'global.wizard');
      expect(wizard).toBeDefined();
      expect(wizard!.key).toBe('Cmd+K');
      expect(wizard!.category).toBe('global');
      expect(wizard!.enabled).toBe(true);
    });

    it('includes editor.find', () => {
      const bindings = get(hotkeys);
      const find = bindings.find(b => b.id === 'editor.find');
      expect(find).toBeDefined();
      expect(find!.key).toBe('Cmd+F');
      expect(find!.category).toBe('editor');
    });

    it('includes all expected bindings', () => {
      const bindings = get(hotkeys);
      const ids = bindings.map(b => b.id);
      // global
      expect(ids).toContain('global.wizard');
      expect(ids).toContain('global.searchAll');
      expect(ids).toContain('global.settings');
      expect(ids).toContain('global.closeTab');
      expect(ids).toContain('global.tabLeft');
      expect(ids).toContain('global.tabRight');
      expect(ids).toContain('global.splitH');
      expect(ids).toContain('global.splitV');
      // view activation
      expect(ids).toContain('global.viewFileTree');
      expect(ids).toContain('global.viewEditor');
      expect(ids).toContain('global.viewGraph');
      expect(ids).toContain('global.viewSearch');
      expect(ids).toContain('global.viewOutline');
      expect(ids).toContain('global.viewKnowtree');
      expect(ids).toContain('global.viewContextFore');
      expect(ids).toContain('global.viewContextBack');
      expect(ids).toContain('global.viewContextPhase');
      // editor
      expect(ids).toContain('editor.find');
      expect(ids).toContain('editor.findReplace');
      expect(ids).toContain('editor.findNext');
      expect(ids).toContain('editor.findPrev');
      expect(ids).toContain('editor.closeSearch');
      expect(ids).toContain('editor.undo');
      expect(ids).toContain('editor.redo');
    });

    it('getDefaults returns copies (not references)', () => {
      const defaults = hotkeys.getDefaults();
      defaults[0].key = 'MODIFIED';
      expect(hotkeys.getKey(defaults[0].id)).not.toBe('MODIFIED');
    });

  });

  describe('getKey / setKey', () => {

    it('getKey returns the key combo for an action', () => {
      expect(hotkeys.getKey('global.wizard')).toBe('Cmd+K');
    });

    it('getKey returns empty string for unknown id', () => {
      expect(hotkeys.getKey('nonexistent.action')).toBe('');
    });

    it('setKey updates a binding', () => {
      hotkeys.setKey('global.wizard', 'Cmd+P');
      expect(hotkeys.getKey('global.wizard')).toBe('Cmd+P');
    });

    it('setKey does not affect other bindings', () => {
      const before = hotkeys.getKey('editor.find');
      hotkeys.setKey('global.wizard', 'Cmd+P');
      expect(hotkeys.getKey('editor.find')).toBe(before);
    });

    it('setKey updates the store reactively', () => {
      hotkeys.setKey('global.wizard', 'Cmd+P');
      const bindings = get(hotkeys);
      expect(bindings.find(b => b.id === 'global.wizard')!.key).toBe('Cmd+P');
    });

  });

  describe('resetKey / resetAll', () => {

    it('resetKey restores a single binding to default', () => {
      hotkeys.setKey('global.wizard', 'Cmd+P');
      hotkeys.resetKey('global.wizard');
      expect(hotkeys.getKey('global.wizard')).toBe('Cmd+K');
    });

    it('resetKey does not affect other customized bindings', () => {
      hotkeys.setKey('global.wizard', 'Cmd+P');
      hotkeys.setKey('editor.find', 'Cmd+Shift+F');
      hotkeys.resetKey('global.wizard');
      expect(hotkeys.getKey('editor.find')).toBe('Cmd+Shift+F');
    });

    it('resetKey is safe for unknown id', () => {
      hotkeys.resetKey('nonexistent');
      // should not throw
    });

    it('resetAll restores all bindings', () => {
      hotkeys.setKey('global.wizard', 'Cmd+P');
      hotkeys.setKey('editor.find', 'Cmd+Shift+F');
      hotkeys.setKey('editor.undo', 'Cmd+Y');
      hotkeys.resetAll();
      expect(hotkeys.getKey('global.wizard')).toBe('Cmd+K');
      expect(hotkeys.getKey('editor.find')).toBe('Cmd+F');
      expect(hotkeys.getKey('editor.undo')).toBe('Cmd+Z');
    });

  });

  describe('findConflict', () => {

    it('detects conflict with existing binding', () => {
      const conflict = hotkeys.findConflict('editor.find', 'Cmd+K');
      expect(conflict).toBe('global.wizard');
    });

    it('returns null when no conflict', () => {
      const conflict = hotkeys.findConflict('editor.find', 'Cmd+Shift+X');
      expect(conflict).toBeNull();
    });

    it('does not conflict with self', () => {
      const conflict = hotkeys.findConflict('global.wizard', 'Cmd+K');
      expect(conflict).toBeNull();
    });

    it('detects conflict after setKey', () => {
      hotkeys.setKey('editor.undo', 'Cmd+Shift+X');
      const conflict = hotkeys.findConflict('editor.find', 'Cmd+Shift+X');
      expect(conflict).toBe('editor.undo');
    });

  });

  describe('serialization', () => {

    it('serialize returns empty object when no changes', () => {
      const serialized = hotkeys.serialize();
      expect(Object.keys(serialized).length).toBe(0);
    });

    it('serialize only includes changed bindings', () => {
      hotkeys.setKey('global.wizard', 'Cmd+P');
      const serialized = hotkeys.serialize();
      expect(serialized['global.wizard']).toBe('Cmd+P');
      expect(Object.keys(serialized).length).toBe(1);
    });

    it('serialize includes multiple changes', () => {
      hotkeys.setKey('global.wizard', 'Cmd+P');
      hotkeys.setKey('editor.find', 'Ctrl+F');
      const serialized = hotkeys.serialize();
      expect(Object.keys(serialized).length).toBe(2);
    });

    it('serialize excludes bindings reset to default', () => {
      hotkeys.setKey('global.wizard', 'Cmd+P');
      hotkeys.resetKey('global.wizard');
      const serialized = hotkeys.serialize();
      expect(Object.keys(serialized).length).toBe(0);
    });

    it('deserialize restores custom bindings', () => {
      hotkeys.deserialize({ 'global.wizard': 'Cmd+P', 'editor.find': 'Cmd+Shift+F' });
      expect(hotkeys.getKey('global.wizard')).toBe('Cmd+P');
      expect(hotkeys.getKey('editor.find')).toBe('Cmd+Shift+F');
    });

    it('deserialize leaves unchanged bindings at default', () => {
      hotkeys.deserialize({ 'global.wizard': 'Cmd+P' });
      expect(hotkeys.getKey('editor.undo')).toBe('Cmd+Z');
    });

    it('round-trip: serialize then deserialize preserves state', () => {
      hotkeys.setKey('global.wizard', 'Cmd+P');
      hotkeys.setKey('editor.find', 'Ctrl+F');
      const saved = hotkeys.serialize();
      hotkeys.resetAll();
      hotkeys.deserialize(saved);
      expect(hotkeys.getKey('global.wizard')).toBe('Cmd+P');
      expect(hotkeys.getKey('editor.find')).toBe('Ctrl+F');
    });

    it('deserialize remaps a key saved under a renamed id (viewContextIntegrate → viewContextPhase)', () => {
      hotkeys.deserialize({ 'global.viewContextIntegrate': 'Cmd+Shift+8' });
      expect(hotkeys.getKey('global.viewContextPhase')).toBe('Cmd+Shift+8');
    });

    it('deserialize prefers a key saved under the current id over the renamed one', () => {
      hotkeys.deserialize({
        'global.viewContextPhase': 'Cmd+Shift+7',
        'global.viewContextIntegrate': 'Cmd+Shift+8',
      });
      expect(hotkeys.getKey('global.viewContextPhase')).toBe('Cmd+Shift+7');
    });

    it('deserialize ignores unknown ids', () => {
      hotkeys.deserialize({ 'unknown.action': 'Cmd+X' });
      // should not throw or add unknown bindings
      const bindings = get(hotkeys);
      expect(bindings.find(b => b.id === 'unknown.action')).toBeUndefined();
    });

  });

  describe('actions', () => {

    it('register and getAction', () => {
      let called = false;
      hotkeys.register('global.wizard', () => { called = true; });
      const action = hotkeys.getAction('global.wizard');
      expect(action).toBeDefined();
      action!();
      expect(called).toBe(true);
    });

    it('unregister removes action', () => {
      hotkeys.register('global.wizard', () => {});
      hotkeys.unregister('global.wizard');
      expect(hotkeys.getAction('global.wizard')).toBeUndefined();
    });

    it('getAction returns undefined for unregistered id', () => {
      expect(hotkeys.getAction('nonexistent')).toBeUndefined();
    });

    it('register overwrites previous action', () => {
      let first = false;
      let second = false;
      hotkeys.register('global.wizard', () => { first = true; });
      hotkeys.register('global.wizard', () => { second = true; });
      hotkeys.getAction('global.wizard')!();
      expect(first).toBe(false);
      expect(second).toBe(true);
    });

  });

});

describe('matchesEvent — shift+number variants', () => {

  it('Cmd+Shift+1 matches ! key on macOS', () => {
    const event = makeKeyEvent({ key: '!', metaKey: true, shiftKey: true });
    expect(matchesEvent(event, 'Cmd+Shift+1')).toBe(true);
  });

  it('Cmd+Shift+2 matches @ key on macOS', () => {
    const event = makeKeyEvent({ key: '@', metaKey: true, shiftKey: true });
    expect(matchesEvent(event, 'Cmd+Shift+2')).toBe(true);
  });

  it('Cmd+Shift+3 matches # key', () => {
    const event = makeKeyEvent({ key: '#', metaKey: true, shiftKey: true });
    expect(matchesEvent(event, 'Cmd+Shift+3')).toBe(true);
  });

  it('Cmd+Shift+8 matches * key', () => {
    const event = makeKeyEvent({ key: '*', metaKey: true, shiftKey: true });
    expect(matchesEvent(event, 'Cmd+Shift+8')).toBe(true);
  });

  it('Cmd+Shift+1 also matches literal 1 with shift', () => {
    const event = makeKeyEvent({ key: '1', metaKey: true, shiftKey: true });
    expect(matchesEvent(event, 'Cmd+Shift+1')).toBe(true);
  });

});

describe('matchesEvent — arrow keys', () => {

  it('Cmd+Alt+ArrowLeft matches', () => {
    const event = makeKeyEvent({ key: 'ArrowLeft', metaKey: true, altKey: true });
    expect(matchesEvent(event, 'Cmd+Alt+ArrowLeft')).toBe(true);
  });

  it('Cmd+Alt+ArrowRight matches', () => {
    const event = makeKeyEvent({ key: 'ArrowRight', metaKey: true, altKey: true });
    expect(matchesEvent(event, 'Cmd+Alt+ArrowRight')).toBe(true);
  });

  it('ArrowLeft alone does not match Cmd+Alt+ArrowLeft', () => {
    const event = makeKeyEvent({ key: 'ArrowLeft' });
    expect(matchesEvent(event, 'Cmd+Alt+ArrowLeft')).toBe(false);
  });

});

describe('eventToCombo — shift+number reversal', () => {

  it('converts ! back to Cmd+Shift+1', () => {
    const event = makeKeyEvent({ key: '!', metaKey: true, shiftKey: true });
    expect(eventToCombo(event)).toBe('Cmd+Shift+1');
  });

  it('converts @ back to Cmd+Shift+2', () => {
    const event = makeKeyEvent({ key: '@', metaKey: true, shiftKey: true });
    expect(eventToCombo(event)).toBe('Cmd+Shift+2');
  });

  it('converts * back to Cmd+Shift+8', () => {
    const event = makeKeyEvent({ key: '*', metaKey: true, shiftKey: true });
    expect(eventToCombo(event)).toBe('Cmd+Shift+8');
  });

});

describe('formatCombo', () => {

  it('replaces Alt with Option on macOS', () => {
    // formatCombo uses navigator.userAgent to detect macOS
    // in jsdom, userAgent is not macOS, so Alt stays as Alt
    const result = formatCombo('Cmd+Alt+F');
    // either 'Cmd+Option+F' (mac) or 'Ctrl+Alt+F' (non-mac)
    expect(result === 'Cmd+Option+F' || result === 'Ctrl+Alt+F').toBe(true);
  });

  it('leaves Escape unchanged', () => {
    const result = formatCombo('Escape');
    expect(result).toBe('Escape');
  });

  it('handles Cmd+Shift+F', () => {
    const result = formatCombo('Cmd+Shift+F');
    // either stays as Cmd+Shift+F (mac) or becomes Ctrl+Shift+F (non-mac)
    expect(result === 'Cmd+Shift+F' || result === 'Ctrl+Shift+F').toBe(true);
  });

});

describe('isRecording', () => {

  beforeEach(() => {
    isRecording.set(false);
  });

  it('defaults to false', () => {
    expect(get(isRecording)).toBe(false);
  });

  it('can be set to true', () => {
    isRecording.set(true);
    expect(get(isRecording)).toBe(true);
  });

  it('can be toggled back to false', () => {
    isRecording.set(true);
    isRecording.set(false);
    expect(get(isRecording)).toBe(false);
  });

});

describe('new keybinding defaults', () => {

  beforeEach(() => {
    hotkeys.resetAll();
  });

  it('global.settings defaults to Cmd+,', () => {
    expect(hotkeys.getKey('global.settings')).toBe('Cmd+,');
  });

  it('global.closeTab defaults to Cmd+W', () => {
    expect(hotkeys.getKey('global.closeTab')).toBe('Cmd+W');
  });

  it('global.tabLeft defaults to Cmd+Alt+ArrowLeft', () => {
    expect(hotkeys.getKey('global.tabLeft')).toBe('Cmd+Alt+ArrowLeft');
  });

  it('global.tabRight defaults to Cmd+Alt+ArrowRight', () => {
    expect(hotkeys.getKey('global.tabRight')).toBe('Cmd+Alt+ArrowRight');
  });

  it('global.splitH defaults to Cmd+Shift+D', () => {
    expect(hotkeys.getKey('global.splitH')).toBe('Cmd+Shift+D');
  });

  it('global.splitV defaults to Cmd+Shift+E', () => {
    expect(hotkeys.getKey('global.splitV')).toBe('Cmd+Shift+E');
  });

  it('view activation bindings ship unbound (blank key — the user assigns their own)', () => {
    expect(hotkeys.getKey('global.viewFileTree')).toBe('');
    expect(hotkeys.getKey('global.viewEditor')).toBe('');
    expect(hotkeys.getKey('global.viewGraph')).toBe('');
    expect(hotkeys.getKey('global.viewSearch')).toBe('');
    expect(hotkeys.getKey('global.viewOutline')).toBe('');
    expect(hotkeys.getKey('global.viewKnowtree')).toBe('');
    expect(hotkeys.getKey('global.viewContextFore')).toBe('');
    expect(hotkeys.getKey('global.viewContextBack')).toBe('');
    expect(hotkeys.getKey('global.viewContextPhase')).toBe('');
  });

});

describe('sidebar toggle bindings', () => {

  it('default to Cmd+Shift+- (left) and Cmd+Shift++ (right)', () => {
    expect(hotkeys.getKey('global.toggleLeftSidebar')).toBe('Cmd+Shift+-');
    expect(hotkeys.getKey('global.toggleRightSidebar')).toBe('Cmd+Shift++');
  });

  it('are global bindings so they show in the hotkeys menu', () => {
    const all = get(hotkeys);
    const left = all.find(b => b.id === 'global.toggleLeftSidebar');
    const right = all.find(b => b.id === 'global.toggleRightSidebar');
    expect(left?.category).toBe('global');
    expect(right?.category).toBe('global');
    expect(left?.label).toBe('Toggle Left Sidebar');
    expect(right?.label).toBe('Toggle Right Sidebar');
  });

  it('do not collide with any other default binding key', () => {
    const all = get(hotkeys);
    for (const id of ['global.toggleLeftSidebar', 'global.toggleRightSidebar']) {
      const key = all.find(b => b.id === id)?.key;
      const others = all.filter(b => b.id !== id && b.key === key).map(b => b.id);
      expect(others).toEqual([]);
    }
  });

});

describe('view hotkeys from tools', () => {

  beforeEach(() => {
    hotkeys.resetAll();
  });

  it('viewHotkeys builds one unbound view binding per viewHotkey tool, labeled with its title', () => {
    const bindings: Hotkey[] = viewHotkeys(VIEW_TOOLS);
    expect(bindings.find(b => b.tool === 'Search')).toEqual({
      id: 'global.viewSearch', label: 'Search Files', category: 'global', group: 'view',
      tool: 'Search', key: '', enabled: true,
    });
    expect(bindings.map(b => b.tool)).not.toContain('Media');
    expect(bindings).toHaveLength(VIEW_TOOLS.filter(t => t.viewHotkey).length);
  });

  it('the static defaults carry no view bindings (the registry owns them)', async () => {
    vi.resetModules();
    const fresh = await import('$lib/gui/interact/hotkeys/store');
    expect(fresh.hotkeys.getDefaults().filter(b => b.group === 'view')).toEqual([]);
  });

  it('defined bindings join the defaults: resetKey, resetAll, and serialize treat them as defaults', () => {
    hotkeys.setKey('global.viewTags', 'Cmd+Shift+1');
    expect(hotkeys.serialize()).toEqual({ 'global.viewTags': 'Cmd+Shift+1' });
    hotkeys.resetKey('global.viewTags');
    expect(hotkeys.getKey('global.viewTags')).toBe('');
    hotkeys.setKey('global.viewTags', 'Cmd+Shift+1');
    hotkeys.resetAll();
    expect(hotkeys.getKey('global.viewTags')).toBe('');
  });

  it('re-defining the same bindings replaces them (no duplicates) and keeps a custom key', () => {
    hotkeys.setKey('global.viewTags', 'Cmd+Shift+1');
    hotkeys.define(viewHotkeys(VIEW_TOOLS));
    const tags: Hotkey[] = get(hotkeys).filter(b => b.id === 'global.viewTags');
    expect(tags).toHaveLength(1);
    expect(tags[0].key).toBe('Cmd+Shift+1');
    expect(hotkeys.getDefaults().filter(b => b.id === 'global.viewTags')).toHaveLength(1);
  });

  it('a binding that claims a static default id throws (two owners for one action)', () => {
    const clash: Hotkey = { id: 'global.wizard', label: 'X', category: 'global', group: 'view', key: '', enabled: true };
    expect(() => hotkeys.define([clash])).toThrow(/global\.wizard/);
    expect(get(hotkeys).filter(b => b.id === 'global.wizard')).toHaveLength(1);
  });

});
