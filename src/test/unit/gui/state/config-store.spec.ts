/**
 * config store: the signals only. Config reads go to `synth.config`, so the store has no
 * hand-written list of core accessors to fall out of date
 */
import { describe, it, expect } from 'vitest';
import { configErrorFile, configErrorParts, createConfigSignals, createConfigStore } from '$lib/gui/state/config';
import * as synthesis from '@wikibonsai/synth-core';

/** minimal platform stub: only path.join + fs.exists/readTextFile are used */
function makePlatform() {
  return {
    path: { join: async (...parts: string[]) => parts.join('/') },
    fs: {
      exists: async (_p: string) => false,
      readTextFile: async (_p: string) => '',
    },
  } as any;
}

function makeStore(platform: unknown) {
  const signals = createConfigSignals();
  const core: synthesis.ConfigCore = synthesis.compose(
    {
      io: platform as any,
      parse: { parseFiles: async (): Promise<synthesis.myco.mkdn.ParseAllResult> => ({ data: {}, errors: [] }) },
    },
    { getVaultPath: () => '', onConfig: signals.onChange },
  ).config;
  return { store: createConfigStore(signals), core };
}

describe('createConfigStore', () => {

  it('holds the signals only', () => {
    const { store } = makeStore(makePlatform());
    expect(Object.keys(store).sort()).toEqual(['error', 'errorDismissed', 'loading', 'subscribe']);
  });

});

describe('createConfigStore — load failure posture', () => {

  function makeFailablePlatform() {
    const files: Record<string, string> = {};
    const platform = {
      path: { join: async (...parts: string[]): Promise<string> => parts.join('/') },
      fs: {
        exists: async (p: string): Promise<boolean> => p in files,
        readTextFile: async (p: string): Promise<string> => files[p],
      },
    } as any;
    return { files, platform };
  }

  it('FAILURE: a rejected core load surfaces on the error signal AND still rethrows', async () => {
    const { files, platform } = makeFailablePlatform();
    files['/vault/config.toml'] = '[vault\n'
                                + 'broken';
    const { store, core } = makeStore(platform);

    let surfaced: string | null = null;
    store.error.subscribe((e: string | null): void => { surfaced = e; });

    await expect(core.load('/vault')).rejects.toThrow(/config\.toml/);
    expect(surfaced).toMatch(/config\.toml/);
  });

  it('RECOVERY: a later clean load clears the error signal', async () => {
    const { files, platform } = makeFailablePlatform();
    files['/vault/config.toml'] = '[vault\n'
                                + 'broken';
    const { store, core } = makeStore(platform);

    let surfaced: string | null = null;
    store.error.subscribe((e: string | null): void => { surfaced = e; });

    await expect(core.load('/vault')).rejects.toThrow();
    files['/vault/config.toml'] = '[vault]\n'
                                + 'title = "Fixed"';
    await core.load('/vault');
    expect(surfaced).toBeNull();
  });

});

describe('configErrorFile — the file a load failure names', () => {

  async function failWith(file: string): Promise<string> {
    const platform = {
      path: { join: async (...parts: string[]): Promise<string> => parts.join('/') },
      fs: {
        exists: async (p: string): Promise<boolean> => p === `/vault/${file}`,
        readTextFile: async (): Promise<string> => '[broken',
      },
    };
    const { core } = makeStore(platform);
    return core.load('/vault').then(
      (): never => { throw new Error('the load should have rejected'); },
      (e: Error): string => e.message,
    );
  }

  it.each(['config.toml', 't.doc.toml', 't.attr.toml', 't.doc.yaml', 't.attr.yml'])('names %s from the real core message', async (file: string) => {
    expect(configErrorFile(await failWith(file))).toBe(file);
  });

  it('EDGE: a failure naming no config file answers null', () => {
    expect(configErrorFile('EACCES: denied')).toBeNull();
  });

});

describe('configErrorParts', () => {

  it('splits the summary line from the excerpt the parser points into; the toast title already says config', () => {
    const msg: string = 'config: failed to load config.toml: Invalid character, expected "=" at row 3, col 5, pos 24:\n'
                      + '2: name = "x"\n'
                      + '3> asdf\n'
                      + '       ^\n'
                      + '4: foo = 1\n'
                      + '\n';
    expect(configErrorParts(msg)).toEqual({
      head: 'failed to load config.toml: Invalid character, expected "=" at row 3, col 5, pos 24:',
      excerpt: '2: name = "x"\n'
             + '3> asdf\n'
             + '       ^\n'
             + '4: foo = 1',
    });
  });

  it('EDGE: a one-line message has no excerpt', () => {
    expect(configErrorParts('config: failed to load config.toml: EACCES')).toEqual({
      head: 'failed to load config.toml: EACCES',
      excerpt: null,
    });
  });

  it('EDGE: other prefixes stay (they name the file kind)', () => {
    expect(configErrorParts('almanac-types: failed to load t.doc.toml: boom').head)
      .toBe('almanac-types: failed to load t.doc.toml: boom');
  });

  it('EDGE: trailing blank lines alone are not an excerpt', () => {
    expect(configErrorParts('config: boom\n'
                          + '\n').excerpt).toBeNull();
  });

});
