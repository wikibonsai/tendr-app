/**
 * `cmd.jot` over the real stack, as the wizard calls it: the note comes from the caller's
 * doctype and/or filename, or the inbox
 */
import { describe, it, expect } from 'vitest';

import { setupVault } from './harness';
import type { VaultHandle } from './harness';

const DOC_TOML: string = '[doc]\n'
                       + 'path = "/"\n'
                       + '\n'
                       + '[log]\n'
                       + 'prefix = "log."\n'
                       + 'path = "/daily/"\n'
                       + 'attrs = ["title"]\n';

describe('cmd.jot: a doctype and a filename', () => {

  it('creates the note under the doctype: its folder, prefix and scaffold', async () => {
    const v: VaultHandle = await setupVault({ docToml: DOC_TOML });
    const res = await v.synth.cmd.jot('a thought', { doctype: 'log', name: '2026-11-06' });
    expect(res).toEqual({ uri: '/vault/daily/log.2026-11-06.md', created: true });
    const content: string = v.files.get(res.uri) ?? '';
    expect(content).toMatch(/title/);
    expect(content).toMatch(/- a thought\n$/);
  });

  it('appends on the second jot rather than making a sibling', async () => {
    const v: VaultHandle = await setupVault({ docToml: DOC_TOML });
    await v.synth.cmd.jot('one', { doctype: 'log', name: '2026-11-06' });
    const res = await v.synth.cmd.jot('two', { doctype: 'log', name: '2026-11-06' });
    expect(res).toEqual({ uri: '/vault/daily/log.2026-11-06.md', created: false });
    expect(v.files.get(res.uri)).toMatch(/one[\s\S]*two/);
  });

  it('refuses an unknown doctype', async () => {
    const v: VaultHandle = await setupVault({ docToml: DOC_TOML });
    await expect(v.synth.cmd.jot('a thought', { doctype: 'nope' })).rejects.toThrow('no doctype "nope"');
  });

});

describe('cmd.jot: no target', () => {

  it('scaffolds a missing inbox and appends the line', async () => {
    const v: VaultHandle = await setupVault();
    const res = await v.synth.cmd.jot('a thought');
    expect(res.created).toBe(true);
    expect(v.files.get(res.uri)).toMatch(/- a thought\n$/);
  });

  it('a filename appends to that note', async () => {
    const v: VaultHandle = await setupVault({ seed: { '/vault/todos.md': '- old\n' } });
    const res = await v.synth.cmd.jot('buy milk', { name: 'todos' });
    expect(res).toEqual({ uri: '/vault/todos.md', created: false });
    expect(v.files.get('/vault/todos.md')).toContain('buy milk');
  });

});
