/**
 * adjustDoctypeColor — per-theme tone nudge for declared doctype colors. Pins:
 *  - light theme darkens (15% toward black), dark theme lightens (10% toward white);
 *  - 3-digit hex is accepted (expanded);
 *  - non-hex input (named color, var(), color-mix()) passes through untouched — never
 *    half-applies garbage, mirroring accent's parseHex guard
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { adjustDoctypeColor, applyDoctypeColorStyles, applyReftypeColorStyles } from '$lib/gui/doctype-colors';

describe('adjustDoctypeColor', () => {

  // #22c55e = [34, 197, 94]
  it('light: darkens 15% toward black', () => {
    // 34*.85=28.9→29 (1d), 197*.85=167.45→167 (a7), 94*.85=79.9→80 (50)
    expect(adjustDoctypeColor('#22c55e', false)).toBe('#1da750');
  });

  it('dark: lightens 10% toward white', () => {
    // 34+(255-34)*.1=56.1→56 (38), 197+5.8=202.8→203 (cb), 94+16.1=110.1→110 (6e)
    expect(adjustDoctypeColor('#22c55e', true)).toBe('#38cb6e');
  });

  it('accepts 3-digit hex (expanded), returns a 6-digit hex', () => {
    const out: string = adjustDoctypeColor('#2c5', false);
    expect(out).toMatch(/^#[0-9a-f]{6}$/);
    expect(out).not.toBe('#2c5');
  });

  it('trims surrounding whitespace before parsing', () => {
    expect(adjustDoctypeColor('  #22c55e  ', false)).toBe('#1da750');
  });

  it('non-hex passes through untouched (named / var / color-mix)', () => {
    expect(adjustDoctypeColor('rebeccapurple', false)).toBe('rebeccapurple');
    expect(adjustDoctypeColor('var(--wb-node-doc)', true)).toBe('var(--wb-node-doc)');
    expect(adjustDoctypeColor('color-mix(in srgb, red, blue)', false)).toBe('color-mix(in srgb, red, blue)');
  });

});

// the global style injection (extracted +layout $effect bodies)

describe('applyDoctypeColorStyles — :root vars + class rules from t.doc.toml colors', () => {

  beforeEach(() => {
    document.getElementById('wb-doctype-colors')?.remove();
    document.documentElement.removeAttribute('style');
  });

  it('sets the slug var + emits the literal class rule (theme-nudged)', () => {
    const active = applyDoctypeColorStyles({ entry: { color: '#808080' } }, false, new Set());
    expect([...active]).toEqual(['entry']);
    const varValue: string = document.documentElement.style.getPropertyValue('--wb-doctype-entry');
    expect(varValue).not.toBe('');
    expect(varValue).not.toBe('#808080');   // nudged toward the light theme, not raw
    const css: string = document.getElementById('wb-doctype-colors')!.textContent ?? '';
    expect(css).toContain('.doctype__entry');
    expect(css).toContain('!important');
  });

  it('a doctype that LOST its color clears its var on the next run', () => {
    const first = applyDoctypeColorStyles({ entry: { color: '#808080' } }, false, new Set());
    const second = applyDoctypeColorStyles({}, false, first);
    expect([...second]).toEqual([]);
    expect(document.documentElement.style.getPropertyValue('--wb-doctype-entry')).toBe('');
  });

  it('rejects unsafe (non-literal) CSS values — config-sourced strings cannot inject', () => {
    const active = applyDoctypeColorStyles(
      { evil: { color: 'red; } body { display: none' }, ok: { color: 'rebeccapurple' } },
      false,
      new Set(),
    );
    expect([...active]).toEqual(['ok']);
    const css: string = document.getElementById('wb-doctype-colors')!.textContent ?? '';
    expect(css).not.toContain('display: none');
  });

});

describe('applyReftypeColorStyles — the attr-type twin (reftype__ + key__ per name)', () => {

  beforeEach(() => {
    document.getElementById('wb-reftype-colors')?.remove();
    document.documentElement.removeAttribute('style');
  });

  it('emits BOTH class rules per name (one class per surface) + the var', () => {
    const active = applyReftypeColorStyles({ author: { color: '#112233' } }, new Set());
    expect([...active]).toEqual(['author']);
    expect(document.documentElement.style.getPropertyValue('--wb-reftype-author')).toBe('#112233');
    const css: string = document.getElementById('wb-reftype-colors')!.textContent ?? '';
    expect(css).toContain('.reftype__author');
    expect(css).toContain('.key__author');
  });

  it('clears a removed reftype var on the next run', () => {
    const first = applyReftypeColorStyles({ author: { color: '#112233' } }, new Set());
    applyReftypeColorStyles({}, first);
    expect(document.documentElement.style.getPropertyValue('--wb-reftype-author')).toBe('');
  });

});
