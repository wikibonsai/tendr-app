/**
 * Tests for the app look: 'classic' or 'islands'.
 *
 * The look is orthogonal to the color theme: it rides its own `<html data-look>`
 * attribute, so every palette theme works under both looks. An absent setting is the
 * islands look; a present but unknown value is reported as an error (not silently
 * treated as islands) so a corrupt or hand-edited settings.json is visible.
 */
import { describe, it, expect } from 'vitest';
import { applyLook, DEFAULT_LOOK, resolveLook } from '$lib/gui/state/look';
import type { LookResolution } from '$lib/gui/state/look';

describe('look', () => {

  describe('resolveLook()', () => {

    const testResolve = (saved: unknown, expd: LookResolution) => () => {
      expect(resolveLook(saved)).toEqual(expd);
    };

    describe('success', () => {

      it('classic', testResolve('classic', { look: 'classic' }));

      it('islands', testResolve('islands', { look: 'islands' }));

    });

    describe('edge', () => {

      it('absent setting resolves to the default (islands)', testResolve(undefined, { look: 'islands' }));

      it('default is islands', () => {
        expect(DEFAULT_LOOK).toBe('islands');
      });

    });

    describe('failure', () => {

      it('unknown string falls back to islands and reports the bad value', testResolve('isles', {
        look: 'islands',
        error: 'unknown look "isles" (expected: classic, islands)',
      }));

      it('non-string falls back to islands and reports the bad value', testResolve(true, {
        look: 'islands',
        error: 'unknown look "true" (expected: classic, islands)',
      }));

      it('null falls back to islands and reports the bad value', testResolve(null, {
        look: 'islands',
        error: 'unknown look "null" (expected: classic, islands)',
      }));

    });

  });

  describe('applyLook()', () => {

    const testApply = (look: 'classic' | 'islands', expd: string) => () => {
      const root: HTMLElement = document.createElement('html');
      applyLook(root, look);
      expect(root.getAttribute('data-look')).toBe(expd);
    };

    it('islands sets data-look="islands"', testApply('islands', 'islands'));

    it('classic sets data-look="classic"', testApply('classic', 'classic'));

    it('switching replaces the previous look', () => {
      const root: HTMLElement = document.createElement('html');
      applyLook(root, 'islands');
      applyLook(root, 'classic');
      expect(root.getAttribute('data-look')).toBe('classic');
    });

  });

});
