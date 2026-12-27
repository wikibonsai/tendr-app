import { describe, it, expect } from 'vitest';
import { knowtreeStatusView } from '$lib/gui/tools/tree/know/status';

// the render decision behind KnowtreeStatus.svelte (the knowtree's badge and its popover):
// a build error is one error with the command's message; warnings count the diagnostics
// and show the grouped list; a clean tree shows nothing.
describe('knowtreeStatusView', () => {

  it('warnings: a warn badge counting them, the label in words, the grouped list as the detail', () => {
    const warn: string = 'orphaned branch file:\n'
                       + '\n'
                       + '- i.book\n'
                       + '- i.lost\n';
    expect(knowtreeStatusView(null, warn, 2)).toEqual({
      kind: 'warn',
      count: 2,
      label: '2 warnings: open the knowtree log',
      detail: warn,
    });
  });

  it('one warning reads singular', () => {
    expect(knowtreeStatusView(null, 'orphaned branch file: - i.book', 1)?.label).toBe('1 warning: open the knowtree log');
  });

  it('a build error: an error badge with no count, the error as the detail', () => {
    expect(knowtreeStatusView('tree: no root index found', null, 0)).toEqual({
      kind: 'error',
      count: null,
      label: 'the knowtree build failed: open the knowtree log',
      detail: 'tree: no root index found',
    });
  });

  // edge

  it('a build error takes precedence over warnings', () => {
    const view = knowtreeStatusView('tree: improper indentation found', 'orphaned branch file: - i.book', 1);
    expect(view?.kind).toBe('error');
    expect(view?.count).toBeNull();
    expect(view?.detail).toBe('tree: improper indentation found');
  });

  it('neither error nor warning shows nothing', () => {
    expect(knowtreeStatusView(null, null, 0)).toBeNull();
  });

});
