/**
 * tests for the activity-rail helpers: which actions sit on the left and right rails,
 * and moving actions within or between them. (The vertical drop-slot geometry lives
 * in the shared slotFromPointer / slotIndicatorPos in interact/dnd, covered by
 * pointer-drag.spec.ts.) The .svelte component wires the drag machine + rendering
 */
import { describe, it, expect } from 'vitest';
import { DEFAULT_RAILS, moveToRail, orderActivityRails } from '$lib/gui/components/widget/activity-bar';
import type { ActivityRails, RailSide } from '$lib/gui/components/widget/activity-bar';

const KNOWN: string[] = ['zen', 'graph', 'daily', 'jot', 'wizard'];

describe('activity rails', () => {

  describe('DEFAULT_RAILS', () => {

    it('zen + graph on the left; wizard, jot, daily on the right', () => {
      expect(DEFAULT_RAILS).toEqual({ left: ['zen', 'graph'], right: ['wizard', 'jot', 'daily'] });
    });

  });

  describe('orderActivityRails()', () => {

    const testOrder = (saved: Partial<ActivityRails> | undefined, known: string[], expd: ActivityRails) => () => {
      expect(orderActivityRails(saved, known, DEFAULT_RAILS)).toEqual(expd);
    };

    describe('success', () => {

      it('nothing saved: the defaults', testOrder(undefined, KNOWN, {
        left: ['zen', 'graph'],
        right: ['wizard', 'jot', 'daily'],
      }));

      it('keeps a saved layout as-is', testOrder({ left: ['daily', 'zen'], right: ['graph', 'wizard', 'jot'] }, KNOWN, {
        left: ['daily', 'zen'],
        right: ['graph', 'wizard', 'jot'],
      }));

      it('a saved empty rail stays empty', testOrder({ left: ['zen', 'graph', 'wizard', 'jot', 'daily'], right: [] }, KNOWN, {
        left: ['zen', 'graph', 'wizard', 'jot', 'daily'],
        right: [],
      }));

    });

    describe('edge', () => {

      it('a known id missing from the saved layout joins its default rail', testOrder({ left: ['graph'], right: ['jot', 'daily'] }, KNOWN, {
        left: ['graph', 'zen'],
        right: ['jot', 'daily', 'wizard'],
      }));

      it('a known id with no default joins the left rail', testOrder({ left: ['zen'], right: [] }, ['zen', 'search'], {
        left: ['zen', 'search'],
        right: [],
      }));

      it('drops saved ids that are no longer known actions', testOrder({ left: ['zen', 'obsolete'], right: ['gone', 'jot'] }, ['zen', 'jot'], {
        left: ['zen'],
        right: ['jot'],
      }));

      it('an id saved on both rails stays on the left only', testOrder({ left: ['zen', 'graph'], right: ['graph', 'wizard', 'jot', 'daily'] }, KNOWN, {
        left: ['zen', 'graph'],
        right: ['wizard', 'jot', 'daily'],
      }));

      it('a saved layout missing one rail fills that rail from its defaults', testOrder({ left: ['zen', 'graph'] }, KNOWN, {
        left: ['zen', 'graph'],
        right: ['wizard', 'jot', 'daily'],
      }));

    });

  });

  describe('moveToRail()', () => {

    const RAILS: ActivityRails = { left: ['zen', 'graph'], right: ['wizard', 'jot', 'daily'] };

    const testMove = (dragged: string[], side: RailSide, slot: number, expd: ActivityRails) => () => {
      expect(moveToRail(RAILS, dragged, side, slot)).toEqual(expd);
    };

    describe('success', () => {

      it('reorders within a rail', testMove(['daily'], 'right', 0, {
        left: ['zen', 'graph'],
        right: ['daily', 'wizard', 'jot'],
      }));

      it('moves left to right at the slot', testMove(['graph'], 'right', 1, {
        left: ['zen'],
        right: ['wizard', 'graph', 'jot', 'daily'],
      }));

      it('moves right to left at the end', testMove(['jot'], 'left', 2, {
        left: ['zen', 'graph', 'jot'],
        right: ['wizard', 'daily'],
      }));

    });

    describe('edge', () => {

      it('emptying a rail leaves it empty', testMove(['zen', 'graph'], 'right', 3, {
        left: [],
        right: ['wizard', 'jot', 'daily', 'zen', 'graph'],
      }));

      it('a slot past the end appends', testMove(['zen'], 'right', 99, {
        left: ['graph'],
        right: ['wizard', 'jot', 'daily', 'zen'],
      }));

      it('does not mutate the input rails', () => {
        const rails: ActivityRails = { left: ['zen'], right: ['jot'] };
        moveToRail(rails, ['zen'], 'right', 0);
        expect(rails).toEqual({ left: ['zen'], right: ['jot'] });
      });

    });

    describe('failure', () => {

      it('no known dragged ids: an unchanged copy', testMove(['nope'], 'left', 0, {
        left: ['zen', 'graph'],
        right: ['wizard', 'jot', 'daily'],
      }));

    });

  });

});
