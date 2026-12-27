/**
 * view zoom — browser-style whole-view scaling.
 *
 * Applies a CSS `zoom` factor to the document root (WKWebView scales layout like a
 * browser's Cmd+/Cmd-). The level persists to localStorage so it survives reloads
 */

import { writable, get } from 'svelte/store';

import { twine } from '@wikibonsai/synth-core';

import { readLocalStorage, writeLocalStorage } from '$lib/system/local-storage';

const MIN = 0.5;   // 50%
const MAX = 2.0;   // 200%
const STEP = 0.1;  // 10% per keystroke
const STORAGE_KEY = 'zoomLevel';

/** current zoom as a ratio (1 = 100%) */
export const zoomLevel = writable<number>(1);

function clampLevel(level: number): number {
  const rounded: number = Math.round(level * 100) / 100;   // avoid float drift (0.1 steps)
  return twine.clamp(rounded, MIN, MAX);
}

/** apply a zoom factor to the document root. Safe to call during SSR (no-ops) */
export function applyZoom(level: number): void {
  if (typeof document === 'undefined') return;
  // `zoom` isn't in the typed CSSStyleDeclaration but WebKit/Chromium support it.
  (document.documentElement.style as unknown as Record<string, string>).zoom = String(level);
}

function commit(level: number): void {
  const v: number = clampLevel(level);
  zoomLevel.set(v);
  applyZoom(v);
  writeLocalStorage(STORAGE_KEY, String(v));
}

export function zoomIn(): void { commit(get(zoomLevel) + STEP); }
export function zoomOut(): void { commit(get(zoomLevel) - STEP); }
export function zoomReset(): void { commit(1); }

/** restore the saved zoom (or 100%) and apply it. Call once at app startup */
export function initZoom(): void {
  const saved: number = parseFloat(readLocalStorage(STORAGE_KEY) ?? '');
  commit(Number.isNaN(saved) ? 1 : saved);
}
