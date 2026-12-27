/**
 * tests for the shared lazy mermaid pipeline (getMermaid / renderMermaidSvg).
 *
 * The module holds process-wide state (the `tried` guard, the loaded lib, the
 * svg cache), so each test loads a FRESH instance via vi.resetModules + a
 * per-test vi.doMock of the optional `mermaid` dep. Three tiers: the dep is
 * present (render + cache + theme keying), absent (import throws → no-op), and
 * the diagram itself is bad (render rejects → null, source stays visible)
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

type MermaidMock = {
  initialize: ReturnType<typeof vi.fn>;
  render: ReturnType<typeof vi.fn>;
};

/**
 * load a fresh copy of the module with `mermaid` either mocked present or made
 * to throw on import (simulating the dep being absent / not installed)
 */
async function loadModule(mermaid: MermaidMock | 'absent') {
  vi.resetModules();
  if (mermaid === 'absent') {
    vi.doMock('mermaid', () => { throw new Error('Cannot find package mermaid'); });
  } else {
    vi.doMock('mermaid', () => ({ default: mermaid }));
  }
  return import('$lib/gui/markdown/mermaid');
}

function presentMock(): MermaidMock {
  return {
    initialize: vi.fn(),
    render: vi.fn(async (id: string, src: string) => ({ svg: `<svg id="${id}">${src}</svg>` })),
  };
}

afterEach(() => {
  vi.doUnmock('mermaid');
  vi.resetModules();
  document.documentElement.removeAttribute('data-theme');
});

describe('mermaid pipeline', () => {

  describe('getMermaid; dep present', () => {

    it('returns the lib and initializes it exactly once across calls', async () => {
      const mock = presentMock();
      const mod = await loadModule(mock);
      expect(await mod.getMermaid()).toBe(mock);
      expect(await mod.getMermaid()).toBe(mock);   // second call: cached, no re-init
      expect(mock.initialize).toHaveBeenCalledTimes(1);
    });

    it('initializes with the dark theme when data-theme=dark', async () => {
      document.documentElement.setAttribute('data-theme', 'dark');
      const mock = presentMock();
      const mod = await loadModule(mock);
      await mod.getMermaid();
      expect(mock.initialize).toHaveBeenCalledWith(expect.objectContaining({ theme: 'dark', startOnLoad: false }));
    });

  });

  describe('getMermaid; dep absent (import throws)', () => {

    it('returns null and does not retry the import on later calls', async () => {
      const mod = await loadModule('absent');
      expect(await mod.getMermaid()).toBeNull();
      expect(await mod.getMermaid()).toBeNull();   // `tried` guard holds
    });

  });

  describe('renderMermaidSvg; success path + cache', () => {

    it('renders a diagram to svg', async () => {
      const mock = presentMock();
      const mod = await loadModule(mock);
      const svg = await mod.renderMermaidSvg('graph TD; A-->B');
      expect(svg).toContain('graph TD; A-->B');
      expect(mock.render).toHaveBeenCalledTimes(1);
    });

    it('serves an unchanged diagram from cache (no second render)', async () => {
      const mock = presentMock();
      const mod = await loadModule(mock);
      await mod.renderMermaidSvg('graph TD; A-->B');
      await mod.renderMermaidSvg('graph TD; A-->B');
      expect(mock.render).toHaveBeenCalledTimes(1);
    });

    it('keys the cache by theme, so a theme flip re-renders', async () => {
      const mock = presentMock();
      const mod = await loadModule(mock);
      await mod.renderMermaidSvg('graph TD; A-->B');             // light
      document.documentElement.setAttribute('data-theme', 'dark');
      await mod.renderMermaidSvg('graph TD; A-->B');             // dark: distinct key
      expect(mock.render).toHaveBeenCalledTimes(2);
    });

  });

  describe('renderMermaidSvg; failure tier', () => {

    it('returns null when the dep is absent (source stays visible)', async () => {
      const mod = await loadModule('absent');
      expect(await mod.renderMermaidSvg('graph TD; A-->B')).toBeNull();
    });

    it('returns null when render rejects on a bad diagram', async () => {
      const mock = presentMock();
      mock.render.mockRejectedValue(new Error('Parse error on line 1'));
      const mod = await loadModule(mock);
      expect(await mod.renderMermaidSvg('not a diagram')).toBeNull();
    });

    it('does not cache a failed render (a later fix renders fresh)', async () => {
      const mock = presentMock();
      mock.render.mockRejectedValueOnce(new Error('Parse error'));
      const mod = await loadModule(mock);
      expect(await mod.renderMermaidSvg('graph TD; A-->B')).toBeNull();   // first: throws
      const svg = await mod.renderMermaidSvg('graph TD; A-->B');          // retry: succeeds
      expect(svg).toContain('graph TD; A-->B');
      expect(mock.render).toHaveBeenCalledTimes(2);
    });

  });

});

describe('mermaid pipeline: the load is reported', () => {

  function mockLogger(): ReturnType<typeof vi.fn> {
    const warn: ReturnType<typeof vi.fn> = vi.fn();
    vi.doMock('$lib/system/logger', () => ({ log: { scope: () => ({ warn, info: vi.fn(), debug: vi.fn(), error: vi.fn() }) } }));
    return warn;
  }

  afterEach(() => {
    vi.doUnmock('$lib/system/logger');
  });

  it('a lib that loads logs no warning', async () => {
    const warn: ReturnType<typeof vi.fn> = mockLogger();
    const mod = await loadModule(presentMock());
    expect(await mod.getMermaid()).not.toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('FAILURE: a failed import is logged once with its error, and later calls stay quiet', async () => {
    const warn: ReturnType<typeof vi.fn> = mockLogger();
    const mod = await loadModule('absent');
    await mod.getMermaid();
    await mod.getMermaid();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.any(String), expect.any(Error));
  });

});

describe('mermaid pipeline: diagrams follow the page theme', () => {

  const SRC: string = 'graph TD; A-->B';

  /** a mermaid whose render reads the theme when it runs (after `gate`), as mermaid's queued render does */
  function themedMock(gate: Promise<void> = Promise.resolve()): MermaidMock {
    let active: string = '';
    return {
      initialize: vi.fn((config: { theme: string }): void => {
        active = config.theme;
      }),
      render: vi.fn(async (id: string, src: string): Promise<{ svg: string }> => {
        await gate;
        return { svg: `<svg id="${id}" data-mermaid-theme="${active}">${src}</svg>` };
      }),
    };
  }

  it('a render after a switch to dark uses the dark theme', async () => {
    const mod = await loadModule(themedMock());
    expect(await mod.renderMermaidSvg(SRC)).toContain('data-mermaid-theme="default"');
    document.documentElement.setAttribute('data-theme', 'dark');
    expect(await mod.renderMermaidSvg(SRC)).toContain('data-mermaid-theme="dark"');
  });

  it('a render after a switch back to light uses the default theme', async () => {
    document.documentElement.setAttribute('data-theme', 'dark');
    const mod = await loadModule(themedMock());
    expect(await mod.renderMermaidSvg(SRC)).toContain('data-mermaid-theme="dark"');
    document.documentElement.setAttribute('data-theme', 'light');
    expect(await mod.renderMermaidSvg(SRC)).toContain('data-mermaid-theme="default"');
  });

  it('EDGE: every dark palette theme renders dark, not only the one named dark', async () => {
    document.documentElement.setAttribute('data-theme', 'dark-forest');
    const mod = await loadModule(themedMock());
    expect(await mod.renderMermaidSvg(SRC)).toContain('data-mermaid-theme="dark"');
  });

  it('EDGE: a render asked for before a switch keeps its own theme, in its result and in the cache', async () => {
    let release: () => void = (): void => {};
    const gate: Promise<void> = new Promise<void>((resolve: () => void): void => {
      release = resolve;
    });
    const mock: MermaidMock = themedMock(gate);
    const mod = await loadModule(mock);
    const light: Promise<string | null> = mod.renderMermaidSvg(SRC);
    await vi.waitFor((): void => {
      expect(mock.render).toHaveBeenCalledTimes(1);
    });
    document.documentElement.setAttribute('data-theme', 'dark');
    const dark: Promise<string | null> = mod.renderMermaidSvg(SRC);
    release();
    expect(await light).toContain('data-mermaid-theme="default"');
    expect(await dark).toContain('data-mermaid-theme="dark"');
    document.documentElement.setAttribute('data-theme', 'light');
    expect(await mod.renderMermaidSvg(SRC)).toContain('data-mermaid-theme="default"');
  });

});
