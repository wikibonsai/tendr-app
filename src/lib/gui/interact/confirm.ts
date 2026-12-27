/**
 * confirm store — one promise-based confirmation modal shared across the app (delete,
 * duplicate-on-create, unsaved-close, missing-index, change-file-type, …).
 *
 *   const value = await confirm.ask({ type, title, message, actions });
 *
 * `ask()` resolves to the chosen action's `value`. Each `type` has a show/hide toggle
 * (settings.confirmPrompts, default = show). When a type is SILENCED, `ask()` resolves
 * immediately — with no modal — to the PROCEED action (`req.proceed`, else `actions[0]`,
 * the affirmative one every call site lists first). The "don't show again" checkbox
 * silences the type, but ONLY when the user picked the proceed action: checking it while
 * cancelling must never arm an auto-proceed (auto-delete). Each type is an independent
 * bucket, so silencing deletes never affects dup or close prompts. A single
 * <ConfirmDialog> host subscribes to this store and calls `choose()` / `dismiss()`; no
 * per-call-site dialog instances. Settings lists every type as an on/off toggle
 */
import { writable, get, type Readable } from 'svelte/store';
import type * as synthesis from '@wikibonsai/synth-core';

/** known confirmation modal-types → human labels, for the Settings on/off toggle list */
export const CONFIRM_TYPES: Record<string, string> = {
  'file-delete': 'File deletion',
  'folder-delete': 'Folder deletion',
  'tree-remove': 'Remove from tree',
  'index-create': 'Create index file',
  'file-ext-change': 'Change file extension',
  'unsaved-close': 'Close unsaved file',
  'unsaved-close-view': 'Close view with unsaved files',
  'deleted-close': 'Close deleted file',
};

/**
 * the confirmation toggles grouped for the Settings list: OS-level file operations first,
 * then WikiBonsai-specific (index / tree / vault) operations. The single source of order +
 * grouping (SettingsPageFiles renders from this, labels from CONFIRM_TYPES)
 */
export const CONFIRM_GROUPS: { title: string; types: string[] }[] = [
  { title: 'File operations', types: ['file-delete', 'folder-delete', 'file-ext-change', 'unsaved-close', 'unsaved-close-view', 'deleted-close'] },
  { title: 'Knowledge base', types: ['index-create', 'tree-remove'] },
];

/** one button in the modal. `value` is what `ask()` resolves to; `variant` styles it */
export interface ConfirmAction {
  label: string;
  value: string;
  variant?: 'primary' | 'danger' | 'default';
}

export interface ConfirmRequest {
  /** modal-type key — the per-type "don't show again" bucket (e.g. 'file-delete') */
  type: string;
  title: string;
  message: string;
  /** action buttons, in display order (first = proceed/affirmative, last = cancel/dismiss) */
  actions: ConfirmAction[];
  /** value auto-applied when this type is silenced; defaults to the first action's value */
  proceed?: string;
  /** value returned on backdrop/Escape dismiss; defaults to the last action's value */
  dismiss?: string;
  /** offer the "don't show again" checkbox (default true) */
  remember?: boolean;
  /** show a text input, prefilled with this value (see `askName`) */
  input?: string;
}

/** a name input's request (see `askName`): the text it opens holding, and the confirm button's label */
export interface NameRequest {
  title: string;
  message: string;
  value: string;
  /** what the confirm button says the name does ("Create", "Move") */
  label: string;
}

export interface ConfirmState {
  open: boolean;
  request: ConfirmRequest | null;
}

export interface ConfirmDeps {
  /** whether a type's confirmation is silenced (toggle off → auto-proceed, no modal) */
  isSilenced: (type: string) => boolean;
  /** silence (true) or un-silence (false) a type's confirmation */
  setSilenced: (type: string, silenced: boolean) => void;
  /** the settings default for a taken name; unwired = ask */
  nameConflictDefault?: () => string;
  /** the delete setting; unwired = trash, the setting's own default */
  delDest?: () => synthesis.DelDest;
}

export interface ConfirmController {
  subscribe: Readable<ConfirmState>['subscribe'];
  /** ask the user; resolves to the chosen action value (or the remembered one, immediately) */
  ask: (req: ConfirmRequest) => Promise<string>;
  /** ask for a name under the caller's button label; resolves to the trimmed text, or null on cancel, dismiss or empty */
  askName: (req: NameRequest) => Promise<string | null>;
  /** the settings default for a taken name ('ask' = show the dialog) */
  nameConflictDefault: () => string;
  /** the delete setting, read at each call (the taken name dialog says what Overwrite does) */
  delDest: () => synthesis.DelDest;
  /** host → the text input changed */
  setInput: (text: string) => void;
  /** host → the user picked `value`; if `dontShowAgain`, remember it for this type */
  choose: (value: string, dontShowAgain: boolean) => void;
  /** host → backdrop/Escape dismiss (never remembers) */
  dismiss: () => void;
}

export function createConfirm(deps: ConfirmDeps): ConfirmController {
  const state = writable<ConfirmState>({ open: false, request: null });
  let resolver: ((v: string) => void) | null = null;
  let typed: string = '';

  function ask(req: ConfirmRequest): Promise<string> {
    if (deps.isSilenced(req.type)) return Promise.resolve(proceedValue(req));   // silenced → auto-proceed
    // a prior pending ask (if any) is superseded — resolve it to its dismiss value first.
    if (resolver) { const stale = resolver; resolver = null; stale(dismissValue(get(state).request)); }
    return new Promise<string>((resolve) => {
      resolver = resolve;
      state.set({ open: true, request: req });
    });
  }

  async function askName(req: NameRequest): Promise<string | null> {
    typed = req.value;
    const choice: string = await ask({
      type: 'name-input',
      remember: false,
      title: req.title,
      message: req.message,
      input: req.value,
      actions: [
        { label: req.label, value: 'ok', variant: 'primary' },
        { label: 'Cancel', value: 'cancel' },
      ],
      dismiss: 'cancel',
    });
    return choice === 'ok' ? (typed.trim() || null) : null;
  }

  function setInput(text: string): void { typed = text; }

  function settle(value: string, remember: boolean): void {
    const req: ConfirmRequest | null = get(state).request;
    // "don't show again" silences the type — but only when PROCEEDING, so a checked-box
    // cancel never arms a future auto-proceed (e.g. silent auto-delete).
    if (req && remember && value === proceedValue(req)) deps.setSilenced(req.type, true);
    state.set({ open: false, request: null });
    const r = resolver; resolver = null;
    r?.(value);
  }

  function choose(value: string, dontShowAgain: boolean): void { settle(value, dontShowAgain); }
  function dismiss(): void { settle(dismissValue(get(state).request), false); }

  function nameConflictDefault(): string { return deps.nameConflictDefault?.() ?? 'ask'; }
  function delDest(): synthesis.DelDest { return deps.delDest?.() ?? 'trash'; }

  return { subscribe: state.subscribe, ask, askName, setInput, nameConflictDefault, delDest, choose, dismiss };
}

/** the value a dismiss resolves to: the request's `dismiss`, else its last action, else '' */
function dismissValue(req: ConfirmRequest | null): string {
  if (!req) return '';
  return req.dismiss ?? req.actions[req.actions.length - 1]?.value ?? '';
}

/** the value a silenced type auto-applies: the request's `proceed`, else its first action */
function proceedValue(req: ConfirmRequest): string {
  return req.proceed ?? req.actions[0]?.value ?? '';
}

/** quoted filenames as a confirm message lists them: "a.md", "a.md" and "b.md", "a.md", "b.md" and "c.md" */
export function namesList(filenames: string[]): string {
  const quoted: string[] = filenames.map((name: string): string => `"${name}"`);
  if (quoted.length === 1) return quoted[0];
  return `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}`;
}
