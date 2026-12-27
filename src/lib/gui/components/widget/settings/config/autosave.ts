/**
 * the SettingsModal auto-save gate. A settings-draft change is committed to the live
 * store ONLY while the modal is open, and only when it differs from the LAST value the
 * gate let through (the seed on open, then each commit). Comparing against the last
 * commit, not the seed, is what lets a change back to the opening value commit.
 * The isOpen gate is load-bearing: the modal mounts closed with an EMPTY initial
 * draft ('{}'), and without the gate that empty draft would be committed over the
 * live settings on mount, wiping settings.path and breaking vault open
 */
export interface AutoCommitGate {
  /** the settings json the draft was seeded with (modal open). */
  seed(json: string): void;
  /** should this draft json commit? a true answer becomes the new baseline. */
  take(isOpen: boolean, draftJson: string): boolean;
}

export function createAutoCommitGate(): AutoCommitGate {
  let last: string = '';
  return {
    seed(json: string): void {
      last = json;
    },
    take(isOpen: boolean, draftJson: string): boolean {
      if (!isOpen || draftJson === last) return false;
      last = draftJson;
      return true;
    },
  };
}
