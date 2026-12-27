import { describe, it, expect } from 'vitest';
import { createBulkPulse } from '$lib/gui/reactive/bulk-pulse.svelte';

// createBulkPulse holds only $state (seq/mode) — no $derived — so its logic is
// testable by calling the methods and reading the getters directly (no mount harness).
describe('createBulkPulse', () => {

  it('starts at seq 0 with the given initial mode', () => {
    const bp = createBulkPulse('collapse');
    expect(bp.seq).toBe(0);
    expect(bp.mode).toBe('collapse');
    expect(createBulkPulse('expand').mode).toBe('expand');
  });

  it('defaults to collapse', () => {
    expect(createBulkPulse().mode).toBe('collapse');
  });

  it('expandAll → mode=expand + a new pulse (seq++)', () => {
    const bp = createBulkPulse('collapse');
    bp.expandAll();
    expect(bp.mode).toBe('expand');
    expect(bp.seq).toBe(1);
  });

  it('collapseAll → mode=collapse + a new pulse (seq++)', () => {
    const bp = createBulkPulse('expand');
    bp.collapseAll();
    expect(bp.mode).toBe('collapse');
    expect(bp.seq).toBe(1);
  });

  it('every call is a distinct pulse — seq keeps incrementing', () => {
    const bp = createBulkPulse();
    bp.expandAll();
    bp.collapseAll();
    bp.expandAll();
    expect(bp.seq).toBe(3);
    expect(bp.mode).toBe('expand');
  });

});
