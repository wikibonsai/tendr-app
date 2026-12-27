/**
 * tests for the localStorage port (system/local-storage.ts): reads and writes go
 * through one path that names the two expected conditions. No `localStorage`
 * global (SSR/prerender) is a legitimate empty: null back, nothing logged. A
 * THROWING localStorage (site data blocked, quota exceeded) is a failure: the
 * fallback is still returned, but the failure reaches the logger so the dock
 * can show it
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readLocalStorage, writeLocalStorage, removeLocalStorage } from '$lib/system/local-storage';
import { logged } from '../fixtures/logged';

function blockedStorage(): Storage {
  const boom = (): never => { throw new DOMException('site data blocked', 'SecurityError'); };
  return { getItem: boom, setItem: boom, removeItem: boom } as unknown as Storage;
}

function memoryStorage(): Storage {
  const m: Map<string, string> = new Map<string, string>();
  return {
    getItem: (k: string): string | null => m.get(k) ?? null,
    setItem: (k: string, v: string): void => { m.set(k, v); },
    removeItem: (k: string): void => { m.delete(k); },
  } as unknown as Storage;
}

interface Case {
  name: string;
  storage: Storage | undefined;
  run: () => string | null | void;
  expected: string | null | void;
  warns: boolean;
}

const CASES: Case[] = [
  { name: 'read round-trips a written value', storage: memoryStorage(),
    run: (): string | null => { writeLocalStorage('k', 'v'); return readLocalStorage('k'); },
    expected: 'v', warns: false },
  { name: 'read of a missing key is null', storage: memoryStorage(),
    run: (): string | null => readLocalStorage('missing'), expected: null, warns: false },
  { name: 'remove drops the key', storage: memoryStorage(),
    run: (): string | null => { writeLocalStorage('k', 'v'); removeLocalStorage('k'); return readLocalStorage('k'); },
    expected: null, warns: false },
  { name: 'no localStorage global (SSR): read is null, nothing logged', storage: undefined,
    run: (): string | null => readLocalStorage('k'), expected: null, warns: false },
  { name: 'no localStorage global (SSR): write is a no-op, nothing logged', storage: undefined,
    run: (): void => writeLocalStorage('k', 'v'), expected: undefined, warns: false },
  { name: 'blocked read: null AND a warn naming the key', storage: blockedStorage(),
    run: (): string | null => readLocalStorage('k'), expected: null, warns: true },
  { name: 'blocked write: no throw AND a warn naming the key', storage: blockedStorage(),
    run: (): void => writeLocalStorage('k', 'v'), expected: undefined, warns: true },
  { name: 'blocked remove: no throw AND a warn naming the key', storage: blockedStorage(),
    run: (): void => removeLocalStorage('k'), expected: undefined, warns: true },
];

describe('local-storage port', () => {

  afterEach(() => { vi.unstubAllGlobals(); });

  for (const c of CASES) {
    it(c.name, () => {
      vi.stubGlobal('localStorage', c.storage);
      expect(c.run()).toBe(c.expected);
      const warns = logged('warn').filter((e) => e.tag === '[storage]');
      if (c.warns) {
        expect(warns).toHaveLength(1);
        expect(String(warns[0].args[0])).toContain('k');
        expect(warns[0].args.at(-1)).toBeInstanceOf(DOMException);
      } else {
        expect(warns).toHaveLength(0);
      }
    });
  }

});
