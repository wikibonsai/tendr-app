import { describe, it, expect } from 'vitest';
import { createAutoCommitGate } from '$lib/gui/components/widget/settings/config/autosave';

/** one draft change: whether the modal is open, the draft json, and whether it should commit. */
interface Step {
  isOpen: boolean;
  draft: string;
  commits: boolean;
}

describe('createAutoCommitGate', () => {

  const testGate = (seed: string | null, steps: Step[]) => () => {
    const gate = createAutoCommitGate();
    if (seed !== null) gate.seed(seed);
    expect(steps.map((s: Step) => gate.take(s.isOpen, s.draft))).toEqual(steps.map((s: Step) => s.commits));
  };

  describe('success', () => {

    it('commits an open modal whose draft has changed from the seed', testGate('{"path":"/v"}', [
      { isOpen: true, draft: '{"path":"/v","theme":"dark"}', commits: true },
    ]));

    it('commits a change BACK to the seeded value (toggle there and back)', testGate('{"look":"classic"}', [
      { isOpen: true, draft: '{"look":"islands"}', commits: true },
      { isOpen: true, draft: '{"look":"classic"}', commits: true },
      { isOpen: true, draft: '{"look":"islands"}', commits: true },
      { isOpen: true, draft: '{"look":"classic"}', commits: true },
    ]));

  });

  describe('edge', () => {

    it('does NOT commit the just-seeded value (no redundant set on open)', testGate('{"path":"/v"}', [
      { isOpen: true, draft: '{"path":"/v"}', commits: false },
    ]));

    it('does NOT recommit the value it just committed', testGate('{"look":"classic"}', [
      { isOpen: true, draft: '{"look":"islands"}', commits: true },
      { isOpen: true, draft: '{"look":"islands"}', commits: false },
    ]));

    it('a reseed (modal reopened) resets the baseline', () => {
      const gate = createAutoCommitGate();
      gate.seed('{"look":"classic"}');
      expect(gate.take(true, '{"look":"islands"}')).toBe(true);
      gate.seed('{"look":"islands"}');
      expect(gate.take(true, '{"look":"islands"}')).toBe(false);
    });

  });

  describe('failure', () => {

    // the regression: mounted-but-closed modal (draft '{}', never seeded) must not
    // commit, or it wipes the live settings (path etc.) and breaks vault open.
    it('does NOT commit when the modal is closed, even with the empty initial draft', testGate(null, [
      { isOpen: false, draft: '{}', commits: false },
      { isOpen: false, draft: '{"path":"/v"}', commits: false },
    ]));

    it('a closed modal does not move the baseline', testGate('{"look":"classic"}', [
      { isOpen: false, draft: '{"look":"islands"}', commits: false },
      { isOpen: true, draft: '{"look":"classic"}', commits: false },
    ]));

  });

});
