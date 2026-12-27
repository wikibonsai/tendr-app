import { describe, it, expect } from 'vitest';
import {
  blankForm,
  targetPath,
  validateLocation,
  defaultAnswers,
  autoName,
  type VaultPickerForm,
  type TargetProbe,
} from '$lib/gui/components/widget/vault-picker/form';

/**
 * pure form logic for the VaultPickerView modal (welcome surface, PRE-vault —
 * distinct from the in-vault create-from-doctype Wizard). No config window: the
 * modal is location-only (parent dir + vault name); fresh inits ride trug-default
 * answers, starters carry their own configs
 */

const filled = (over: Partial<VaultPickerForm> = {}): VaultPickerForm => ({
  ...blankForm(),
  parentDir: '/vaults',
  name: 'my-vault',
  ...over,
});

const CLEAN: TargetProbe = { exists: false, nonEmpty: false, isVault: false, error: null };

describe('vault-picker form', () => {

  // target path

  it('target path joins parent + name; empty pieces yield empty path', () => {
    expect(targetPath(filled())).toBe('/vaults/my-vault');
    expect(targetPath(filled({ parentDir: '/vaults/' }))).toBe('/vaults/my-vault');
    expect(targetPath(filled({ name: '' }))).toBe('');
    expect(targetPath(filled({ parentDir: '' }))).toBe('');
  });

  // validation (location-only — the whole form)

  it('a clean filled form validates', () => {
    expect(validateLocation(filled(), CLEAN)).toEqual({ ok: true });
  });

  it('location and name are required', () => {
    expect(validateLocation(filled({ parentDir: '' }), CLEAN).ok).toBe(false);
    expect(validateLocation(filled({ name: '' }), CLEAN).ok).toBe(false);
  });

  it('name must be a single path segment', () => {
    const v = validateLocation(filled({ name: 'a/b' }), CLEAN);
    expect(v.ok).toBe(false);
    expect(v.reason).toContain('name');
  });

  it('an existing vault target BLOCKS (open instead)', () => {
    const v = validateLocation(filled(), { exists: true, nonEmpty: true, isVault: true, error: null });
    expect(v.ok).toBe(false);
    expect(v.blocked).toBe(true);
    expect(v.reason).toContain('already a vault');
  });

  it('a non-empty non-vault target requires explicit confirmation', () => {
    const probe: TargetProbe = { exists: true, nonEmpty: true, isVault: false, error: null };
    expect(validateLocation(filled(), probe).ok).toBe(false);
    expect(validateLocation(filled({ confirmOverwrite: true }), probe).ok).toBe(true);
  });

  it('FAILURE: a failed probe requires confirmation and names the error', () => {
    const probe: TargetProbe = { exists: true, nonEmpty: true, isVault: false, error: 'fs down' };
    expect(validateLocation(filled(), probe)).toEqual({
      ok: false,
      reason: 'could not check the target folder (fs down): confirm to use it anyway',
    });
    expect(validateLocation(filled({ confirmOverwrite: true }), probe)).toEqual({ ok: true });
  });

  it('EDGE: a probe error still reads as not checked, even when the folder looked empty', () => {
    const probe: TargetProbe = { exists: true, nonEmpty: false, isVault: false, error: 'EACCES' };
    expect(validateLocation(filled(), probe).reason).toContain('could not check the target folder (EACCES)');
  });

  // opening starter

  it('a blank form starts with no starter', () => {
    expect(blankForm().starter).toBe('none');
  });

  // starter-driven name autofill (fills empty/auto names, never user edits)

  it('choosing a starter fills an empty or previously-auto name', () => {
    expect(autoName('', 'none', 'minima')).toBe('minima');
    expect(autoName('minima', 'minima', 'bk.how-to-read-a-book')).toBe('bk.how-to-read-a-book');
  });

  it('a user-typed name survives starter changes', () => {
    expect(autoName('my-vault', 'none', 'minima')).toBe('my-vault');
    expect(autoName('my-vault', 'minima', 'none')).toBe('my-vault');
  });

  it('switching back to none clears only an auto-filled name', () => {
    expect(autoName('minima', 'minima', 'none')).toBe('');
  });

  // default answers (trug InitAnswers parity — what a fresh init sends)

  it('fresh-init defaults: user mode, i.root root, caml + toml', () => {
    expect(defaultAnswers()).toEqual({
      mode: 'user',
      owner: '',
      root: 'i.root',
      attrs: 'caml',
      configFormat: 'toml',
      starter: 'none',
    });
  });

});
