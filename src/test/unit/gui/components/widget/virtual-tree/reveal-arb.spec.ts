import { describe, it, expect } from 'vitest';
import { initRevealArb, planReveal } from '$lib/gui/components/widget/virtual-tree/reveal-arb';

describe('planReveal — follow reveal arbitration (restore-vs-reveal on remount)', () => {

  it('swallows the boot active key on (re)mount — return-to-view restores scroll, no jump', () => {
    const r = planReveal(initRevealArb(), 'note-a');
    expect(r.reveal).toBe(false);       // do NOT reveal on mount
    expect(r.arb.bootKey).toBe('note-a');
    expect(r.arb.armed).toBe(false);
  });

  it('does not reveal while the active key stays the boot key (e.g. a refresh)', () => {
    const boot = planReveal(initRevealArb(), 'note-a').arb;
    expect(planReveal(boot, 'note-a').reveal).toBe(false);
  });

  it('reveals on a real navigation (key changes from the boot key)', () => {
    const boot = planReveal(initRevealArb(), 'note-a').arb;
    const r = planReveal(boot, 'note-b');
    expect(r.reveal).toBe(true);        // file selection reveals
    expect(r.arb.armed).toBe(true);
  });

  it('keeps revealing on every subsequent navigation once armed', () => {
    let s = planReveal(initRevealArb(), 'note-a'); // boot (swallowed)
    s = planReveal(s.arb, 'note-b'); expect(s.reveal).toBe(true); // nav → armed
    s = planReveal(s.arb, 'note-c'); expect(s.reveal).toBe(true);
    s = planReveal(s.arb, 'note-d'); expect(s.reveal).toBe(true);
  });

  it('never reveals for a null active key', () => {
    expect(planReveal(initRevealArb(), null).reveal).toBe(false);
    const armed = planReveal(planReveal(initRevealArb(), 'a').arb, 'b').arb;
    expect(planReveal(armed, null).reveal).toBe(false);
  });

});
