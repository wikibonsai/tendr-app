/**
 * per-vault window size + fullscreen persistence, extracted from routes/+page.svelte.
 *
 * On start() it restores the window to the size/fullscreen the vault was last left
 * in (from multiplex.json), then listens for resizes and persists the new size —
 * but only while windowed, so the size to return to on exiting fullscreen isn't
 * clobbered by the fullscreen dimensions.
 *
 * The Tauri window is injected as a plain-number WindowAdapter (the component adapts
 * appWindow + LogicalSize), and the saved-state accessors + persist hook are injected,
 * so the restore branching and the resize handler (fullscreen gate + physical→logical
 * rounding) stay unit-testable without Tauri. Restore and listen are separately
 * try/caught: on a non-Tauri host the restore no-ops but start() still resolves
 */
import { log } from '$lib/system/logger';

const wlog = log.scope('window');

export interface WindowAdapter {
  setFullscreen(on: boolean): Promise<void>;
  /** resize to a LOGICAL width/height */
  setSize(w: number, h: number): Promise<void>;
  isFullscreen(): Promise<boolean>;
  /** device pixel ratio — resize payloads are physical, divide by this for logical */
  scaleFactor(): Promise<number>;
  /** subscribe to resizes (physical size); resolves to an unlisten fn */
  onResized(handler: (size: { width: number; height: number }) => void): Promise<() => void>;
}

export interface WindowStateDeps {
  window: WindowAdapter;
  /** saved logical window size for this vault, or null if none saved yet */
  getSavedSize(): { w: number; h: number } | null;
  /** was the vault last left fullscreen */
  getSavedFullscreen(): boolean;
  /** persist a new logical window size */
  setSavedSize(w: number, h: number): void;
  /** persist the fullscreen flag */
  setSavedFullscreen(fs: boolean): void;
  /** request a (debounced) layout save after a resize */
  onPersist(): void;
  /** size to use when nothing is saved (default 1000×700) */
  defaultSize?: { w: number; h: number };
}

export interface WindowStatePersistence {
  /** restore the saved size/fullscreen, then start persisting on resize */
  start(): Promise<void>;
  /** stop persisting (detach the resize listener; safe if never attached) */
  stop(): void;
}

export function createWindowStatePersistence(deps: WindowStateDeps): WindowStatePersistence {
  const win = deps.window;
  const DEFAULT = deps.defaultSize ?? { w: 1000, h: 700 };
  let unlisten: (() => void) | null = null;

  return {
    async start(): Promise<void> {
      const ws = deps.getSavedSize() ?? DEFAULT;
      const wasFullscreen: boolean = deps.getSavedFullscreen();
      try {
        if (wasFullscreen) {
          // reopen fullscreen if the workspace was left that way
          await win.setFullscreen(true);
        } else {
          // ensure we're windowed (e.g. arriving from the vault picker, or macOS
          // restored the app fullscreen against our saved state), then restore size
          await win.setFullscreen(false);
          await win.setSize(ws.w, ws.h);
        }
      } catch (e: unknown) {
        wlog.warn('window restore failed (window API unavailable or unsupported):', e);
      }
      try {
        unlisten = await win.onResized(async (size) => {
          // persist fullscreen state; only overwrite the saved windowed size when NOT
          // fullscreen, so the size to return to on exit isn't clobbered by the
          // fullscreen dimensions.
          const fs: boolean = await win.isFullscreen();
          deps.setSavedFullscreen(fs);
          if (!fs) {
            const sf: number = await win.scaleFactor();
            deps.setSavedSize(Math.round(size.width / sf), Math.round(size.height / sf));
          }
          deps.onPersist();
        });
      } catch (e: unknown) {
        wlog.warn('resize listener not attached (window API unavailable or unsupported):', e);
      }
    },
    stop(): void {
      unlisten?.();
      unlisten = null;
    },
  };
}
