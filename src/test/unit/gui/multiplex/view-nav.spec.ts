import { describe, it, expect } from 'vitest';
import { pickAdjacentPane, isClosableTab, type PaneRect } from '$lib/gui/multiplex/view-nav';

/**
 * 2x2 grid of panes (100x100 each):
 *   A(0,0)   B(100,0)
 *   C(0,100) D(100,100)
 */
const grid: PaneRect[] = [
  { id: 'A', left: 0,   top: 0,   width: 100, height: 100 },
  { id: 'B', left: 100, top: 0,   width: 100, height: 100 },
  { id: 'C', left: 0,   top: 100, width: 100, height: 100 },
  { id: 'D', left: 100, top: 100, width: 100, height: 100 },
];

describe('pickAdjacentPane', () => {

  it('moves right/left/down/up to the aligned neighbor', () => {
    expect(pickAdjacentPane('A', grid, 'right')).toBe('B');
    expect(pickAdjacentPane('B', grid, 'left')).toBe('A');
    expect(pickAdjacentPane('A', grid, 'down')).toBe('C');
    expect(pickAdjacentPane('C', grid, 'up')).toBe('A');
    expect(pickAdjacentPane('D', grid, 'left')).toBe('C');
    expect(pickAdjacentPane('D', grid, 'up')).toBe('B');
  });

  it('returns null when nothing lies in that direction', () => {
    expect(pickAdjacentPane('A', grid, 'left')).toBeNull();
    expect(pickAdjacentPane('A', grid, 'up')).toBeNull();
    expect(pickAdjacentPane('D', grid, 'right')).toBeNull();
    expect(pickAdjacentPane('D', grid, 'down')).toBeNull();
  });

  it('prefers the aligned pane over a farther/offset one', () => {
    // three panes to the right of A: aligned R1, and two vertically-offset R2/R3
    const panes: PaneRect[] = [
      { id: 'A',  left: 0,   top: 100, width: 100, height: 100 },
      { id: 'R1', left: 100, top: 100, width: 100, height: 100 }, // directly right
      { id: 'R2', left: 100, top: 0,   width: 100, height: 100 }, // right + up
      { id: 'R3', left: 120, top: 300, width: 100, height: 100 }, // right + far down
    ];
    expect(pickAdjacentPane('A', panes, 'right')).toBe('R1');
  });

  it('returns null for an unknown active pane', () => {
    expect(pickAdjacentPane('Z', grid, 'right')).toBeNull();
  });

  // A (full height) | B/D (stacked middle column) | C (full height)
  //   ------------
  //   |  |  B  | |
  //   |A |-----|C|
  //   |  |  D  | |
  //   ------------
  it('moves right from a tall pane to the adjacent stacked pane, not the centre-aligned far one', () => {
    const panes: PaneRect[] = [
      { id: 'A', left: 0,   top: 0,   width: 100, height: 200 },
      { id: 'B', left: 100, top: 0,   width: 100, height: 100 },
      { id: 'D', left: 100, top: 100, width: 100, height: 100 },
      { id: 'C', left: 200, top: 0,   width: 100, height: 200 },
    ];
    // B is listed before D, so the top pane wins the gap-0 tie — but crucially not C
    expect(pickAdjacentPane('A', panes, 'right')).toBe('B');
    // from the middle column, right goes to C
    expect(pickAdjacentPane('B', panes, 'right')).toBe('C');
    expect(pickAdjacentPane('D', panes, 'right')).toBe('C');
    // and back left to the tall pane
    expect(pickAdjacentPane('B', panes, 'left')).toBe('A');
    expect(pickAdjacentPane('C', panes, 'left')).toBe('B');
    // within the column, up/down move between B and D
    expect(pickAdjacentPane('B', panes, 'down')).toBe('D');
    expect(pickAdjacentPane('D', panes, 'up')).toBe('B');
  });

  it('picks the nearest of stacked candidates on the same side', () => {
    const panes: PaneRect[] = [
      { id: 'A',    left: 0,   top: 0, width: 100, height: 100 },
      { id: 'near', left: 100, top: 0, width: 100, height: 100 },
      { id: 'far',  left: 300, top: 0, width: 100, height: 100 },
    ];
    expect(pickAdjacentPane('A', panes, 'right')).toBe('near');
  });

});

describe('isClosableTab — ⌘W closes content tabs, not tool panes (I1)', () => {

  it('content views (Editor, Media) are closable', () => {
    expect(isClosableTab('Editor')).toBe(true);
    expect(isClosableTab('Media')).toBe(true);
  });

  it('tool panes are NOT closable', () => {
    for (const t of ['FileTree', 'Knowtree', 'Search', 'Outline', 'Tags', 'Graph', 'ContextFore', 'ContextBack', 'ContextPhase', 'DailyNote']) {
      expect(isClosableTab(t)).toBe(false);
    }
  });

  it('an unknown type defaults to protected (not closable)', () => {
    expect(isClosableTab('SomethingNew')).toBe(false);
  });

});
