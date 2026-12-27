/**
 * pure form logic for the VaultPickerView modal — the WELCOME-SURFACE "create a
 * new vault" flow (design--init.md). NOT the in-vault create-from-doctype
 * Wizard: init executes before a vault exists.
 *
 * There is no config window: the modal asks vault name + location
 * + an OPTIONAL starter — nothing else. Fresh inits send trug-default
 * answers (config is editable post-init); starters carry their own configs
 * (starter-config-wins). The cli keeps its interactive prompts
 */

/** the modal's three questions: name, location, starter */
export interface VaultPickerForm {
  /** location (cli: `[location]`) */
  parentDir: string;
  name: string;
  /** welcome-row starter ('none' = fresh init) — drives the CTA command */
  starter: string;
  /** inline non-empty-target confirmation (cli's overwrite prompt) */
  confirmOverwrite: boolean;
}

/** what the target dir looks like on disk (probed by the host) */
export interface TargetProbe {
  exists: boolean;
  nonEmpty: boolean;
  isVault: boolean;
  /** the probe failed: the folder's state is unknown, so the user must confirm */
  error: string | null;
}

/** answers in trug InitAnswers shape */
export interface VaultPickerAnswers {
  mode: 'user' | 'agent';
  owner: string;
  agent?: string;
  root: string;
  attrs: 'caml' | 'yaml';
  configFormat: 'toml' | 'yaml';
  starter: string;
}

export const DEFAULT_ROOT = 'i.root';

/**
 * the form the modal opens with and resets to on close: no starter, so Create
 * with a name and a location runs a fresh init, which writes a bare .tendr
 * marker only (cmd.init)
 */
export function blankForm(): VaultPickerForm {
  return {
    parentDir: '',
    name: '',
    starter: 'none',
    confirmOverwrite: false,
  };
}

/** live path preview: <parent>/<name> (empty until both are given) */
export function targetPath(form: VaultPickerForm): string {
  if (!form.parentDir || !form.name) { return ''; }
  return form.parentDir.replace(/\/+$/, '') + '/' + form.name;
}

export interface FormValidation {
  ok: boolean;
  /** true when the state is unrecoverable in this form (e.g. already a vault) */
  blocked?: boolean;
  reason?: string;
}

/** location + probe checks — the WHOLE form's validation (no config fields) */
export function validateLocation(form: VaultPickerForm, probe: TargetProbe): FormValidation {
  if (!form.parentDir) { return { ok: false, reason: 'choose a location' }; }
  if (!form.name) { return { ok: false, reason: 'name the vault' }; }
  if (form.name.includes('/')) { return { ok: false, reason: 'vault name must be a single folder name' }; }
  if (probe.isVault) {
    return { ok: false, blocked: true, reason: 'this folder is already a vault — open it instead' };
  }
  if (probe.error && !form.confirmOverwrite) {
    return { ok: false, reason: `could not check the target folder (${probe.error}): confirm to use it anyway` };
  }
  if (probe.exists && probe.nonEmpty && !form.confirmOverwrite) {
    return { ok: false, reason: 'target folder is not empty — confirm to use it anyway' };
  }
  return { ok: true };
}

/**
 * starter-driven vault-name autofill: picking a starter fills an EMPTY or
 * previously-auto name with the starter name; a user-typed name is never
 * clobbered. Back to 'none' clears only the auto-filled value
 */
export function autoName(currentName: string, prevStarter: string, nextStarter: string): string {
  const wasAuto: boolean = currentName === '' || currentName === prevStarter;
  if (!wasAuto) { return currentName; }
  return nextStarter === 'none' ? '' : nextStarter;
}

/**
 * trug-shaped defaults — what a fresh init sends (mirrors the cli's
 * prompt defaults; config is editable post-init, not a modal wall)
 */
export function defaultAnswers(): VaultPickerAnswers {
  return {
    mode: 'user',
    owner: '',
    root: DEFAULT_ROOT,
    attrs: 'caml',
    configFormat: 'toml',
    starter: 'none',
  };
}
