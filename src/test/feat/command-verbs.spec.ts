/**
 * jot + the read trio (find / list / tree) THROUGH THE REAL APP STACK (feat tier): they
 * ride the same synth the app composes: real config core (so [jot] + doctype landing come
 * from real toml), real caudex (indexVault-seeded), real in-mem fs. These commands need no
 * app wiring of their own: the sources the app passes carry everything (jotFormat, tree,
 * describeRef)
 */
import { describe, it, expect } from 'vitest';

import type { CheckResult, DelDest, DoctorResult, LintResult, kernel } from '@wikibonsai/synth-core';

import { setupVault } from './harness';
import type { VaultHandle } from './harness';

describe('feat: the jot command (capture into the catch-all)', () => {

  it('creates the inbox on first jot (final bytes: id + the jot line), then appends', async () => {
    const v: VaultHandle = await setupVault({ seed: { '/vault/notes/.keep': '' } });

    const first = await v.synth.cmd.jot('first thought');
    expect(first.created).toBe(true);
    const inbox: string = first.uri;
    expect(v.files.has(inbox)).toBe(true);
    expect(v.files.get(inbox)).toMatch(/- first thought/);

    const second = await v.synth.cmd.jot('second thought');
    expect(second.created).toBe(false);
    expect(second.uri).toBe(inbox);
    const body: string = v.files.get(inbox) ?? '';
    expect(body).toMatch(/- first thought/);
    expect(body).toMatch(/- second thought/);
  });

  it('a filename captures into THAT note', async () => {
    const v: VaultHandle = await setupVault({ seed: { '/vault/notes/.keep': '' } });
    await v.synth.cmd.add('target');
    const result = await v.synth.cmd.jot('remember this', { name: 'target' });
    expect(result.created).toBe(false);
    expect(v.files.get(result.uri)).toMatch(/- remember this/);
  });

});

describe('feat: the read trio (find / list / tree) over the scanned vault', () => {

  it('find answers exact-stem uris; list enumerates with doctypes', async () => {
    const v: VaultHandle = await setupVault({ seed: { '/vault/notes/.keep': '' } });
    await v.synth.cmd.add('alpha');

    const found = await v.synth.cmd.find('alpha');
    expect(found.found).toHaveLength(1);
    expect(found.found[0]).toMatch(/alpha\.md$/);

    const listed = await v.synth.cmd.list();
    expect(listed.notes.map((n) => n.name)).toContain('alpha');
    const alpha = listed.notes.find((n) => n.name === 'alpha');
    expect(alpha?.uri).toMatch(/alpha\.md$/);
  });

  it('tree projects the bonsai as kernel nodes (root + members)', async () => {
    const v: VaultHandle = await setupVault({
      seed: {
        '/vault/tree/index/i.root.md': '- [[alpha]]\n',
        '/vault/alpha.md': ': title :: Alpha\n',
        '/vault/notes/.keep': '',
      },
    });
    const result = await v.synth.cmd.tree();
    expect(result.nodes.map((n) => n.name)).toContain('alpha');
    expect(result.nodes.every((n) => n.kind === 'doc')).toBe(true);
  });

});

describe('feat: the move command (addresses move; names ripple only when they change)', () => {

  it('a pure address move relocates the file and leaves every link alone', async () => {
    const v: VaultHandle = await setupVault({ seed: { '/vault/notes/.keep': '' } });
    await v.synth.cmd.add('alpha');
    await v.synth.cmd.add('beta');
    await v.fileOps.update('/vault/beta.md', 'see [[alpha]]');

    const result = await v.synth.cmd.move('/vault/alpha.md', '/vault/notes/alpha.md');
    expect(result.moves).toEqual([{ from: '/vault/alpha.md', to: '/vault/notes/alpha.md' }]);
    expect(result.changed).toEqual([]);
    expect(v.files.has('/vault/alpha.md')).toBe(false);
    expect(v.files.has('/vault/notes/alpha.md')).toBe(true);
    expect(v.files.get('/vault/beta.md')).toContain('[[alpha]]');
    expect(v.caudex.describeRef('alpha').uri).toBe('/vault/notes/alpha.md');
  });

  it('a basename-changing move ripples the links (move IS a rename)', async () => {
    const v: VaultHandle = await setupVault({ seed: { '/vault/notes/.keep': '' } });
    await v.synth.cmd.add('alpha');
    await v.synth.cmd.add('beta');
    await v.fileOps.update('/vault/beta.md', 'see [[alpha]]');

    const result = await v.synth.cmd.move('/vault/alpha.md', '/vault/notes/omega.md');
    expect(v.files.get('/vault/beta.md')).toContain('[[omega]]');
    expect(result.changed).toContain('/vault/beta.md');
    expect(v.caudex.describeRef('omega').uri).toBe('/vault/notes/omega.md');
    expect(v.caudex.describeRef('alpha').uri).toBe(null);
  });

});

describe('feat: the status command (dossier over the real stack)', () => {

  it('answers state + tree arms + the scanned fans', async () => {
    const v: VaultHandle = await setupVault({ seed: { '/vault/notes/.keep': '' } });
    await v.synth.cmd.add('alpha');
    await v.synth.cmd.add('beta');
    await v.fileOps.update(
      '/vault/beta.md',
      ': genre :: [[alpha]]\n'
    + '\n'
    + 'see [[alpha]]',
    );

    const r = await v.synth.cmd.status('alpha');
    expect(r.state).toBe('live');
    expect(r.back.attrs).toEqual({ genre: ['beta'] });
    expect(r.back.links).toEqual(['beta']);
  });

  it('refuses a void name (no dossier for the unknown)', async () => {
    const v: VaultHandle = await setupVault({ seed: { '/vault/notes/.keep': '' } });
    await expect(v.synth.cmd.status('missing')).rejects.toThrow(/no node named/);
  });

});

describe('feat: the delete command (trash is a capability; refs zombie by design)', () => {

  it('mode rm deletes end-to-end: file gone, index gone, inbound refs now zombie', async () => {
    const v: VaultHandle = await setupVault({ seed: { '/vault/notes/.keep': '' }, delDest: (): DelDest => 'rm' });
    await v.synth.cmd.add('alpha');
    await v.synth.cmd.add('beta');
    await v.fileOps.update('/vault/beta.md', 'see [[alpha]]');

    const r = await v.synth.cmd.delete('alpha');
    expect(r).toEqual({ name: 'alpha', uri: '/vault/alpha.md' });
    expect(v.files.has('/vault/alpha.md')).toBe(false);
    expect(v.caudex.describeRef('alpha').uri).toBe(null);
    // the reference survives UNREWRITTEN — alpha is a zombie now, by design
    expect(v.files.get('/vault/beta.md')).toContain('[[alpha]]');
  });

  it('default trash REFUSES loudly when the host has no trash capability (never silent rm)', async () => {
    const v: VaultHandle = await setupVault({ seed: { '/vault/notes/.keep': '' } });
    v.fs.trashFile = undefined;
    await v.synth.cmd.add('alpha');
    await expect(v.synth.cmd.delete('alpha')).rejects.toThrow(/trash is not wired/);
    expect(v.files.has('/vault/alpha.md')).toBe(true);   // nothing was unlinked
  });

});

describe('feat: rehead + retype (the vault-wide renames absorbed from file-ops)', () => {

  it('rehead rewrites the heading AND every [[name#header]] ref', async () => {
    const v: VaultHandle = await setupVault({ seed: { '/vault/notes/.keep': '' } });
    await v.synth.cmd.add('alpha');
    await v.fileOps.update(
      '/vault/alpha.md',
      '# Intro\n'
    + '\n'
    + 'body',
    );
    await v.synth.cmd.add('beta');
    await v.fileOps.update('/vault/beta.md', 'see [[alpha#Intro]]');

    const r = await v.synth.cmd.rehead('alpha', 'Intro', 'Overview');
    expect(r.changed.sort()).toEqual(['/vault/alpha.md', '/vault/beta.md']);
    expect(v.files.get('/vault/alpha.md')).toContain('# Overview');
    expect(v.files.get('/vault/beta.md')).toContain('[[alpha#Overview]]');
  });

  it('retype attr-kind renames caml keys vault-wide; doc-kind refuses', async () => {
    const v: VaultHandle = await setupVault({ seed: { '/vault/notes/.keep': '' } });
    await v.synth.cmd.add('alpha');
    await v.fileOps.update('/vault/alpha.md', ': genre :: [[beta]]\n');

    const r = await v.synth.cmd.retype('genre', 'topic', 'attr');
    expect(r.changed).toEqual(['/vault/alpha.md']);
    expect(v.files.get('/vault/alpha.md')).toContain(': topic ::');

    await expect(v.synth.cmd.retype('entry', 'article', 'doc')).rejects.toThrow(/not implemented/);
  });

});

describe('feat: graft + prune (the tree writes land in index files, the tree re-syncs)', () => {

  it('graft places an orphan under a parent; the caudex tree picks it up', async () => {
    const v: VaultHandle = await setupVault({
      seed: {
        '/vault/tree/index/i.root.md': '- [[alpha]]\n',
        '/vault/alpha.md': ': title :: Alpha\n',
        '/vault/orphan.md': ': title :: Orphan\n',
        '/vault/notes/.keep': '',
      },
    });
    const r = await v.synth.cmd.graft('orphan', 'alpha');
    expect(r.index).toBe('/vault/tree/index/i.root.md');
    expect(v.files.get('/vault/tree/index/i.root.md')).toContain('  - [[orphan]]');
    const tree = await v.synth.cmd.tree();
    expect(tree.nodes.map((n) => n.name)).toContain('orphan');
  });

  it('prune removes the subtree from the index file; the tree follows', async () => {
    const v: VaultHandle = await setupVault({
      seed: {
        '/vault/tree/index/i.root.md': '- [[alpha]]\n'
                                     + '  - [[beta]]\n',
        '/vault/alpha.md': ': title :: Alpha\n',
        '/vault/beta.md': ': title :: Beta\n',
        '/vault/notes/.keep': '',
      },
    });
    const r = await v.synth.cmd.prune('alpha');
    expect(r.single).toBe(false);
    expect(v.files.get('/vault/tree/index/i.root.md')).not.toContain('[[alpha]]');
    const tree = await v.synth.cmd.tree();
    expect(tree.nodes.map((n) => n.name)).not.toContain('beta');
  });

});

describe('feat: the check command (does the vault compile, over the real cores)', () => {

  it('a duplicate outline entry flags as a tree error, once per occurrence', async () => {
    const v: VaultHandle = await setupVault({
      seed: {
        '/vault/tree/index/i.bonsai.md': '- [[alpha]]\n'
                                       + '- [[alpha]]\n',
        '/vault/alpha.md': ': title :: Alpha\n',
        '/vault/notes/.keep': '',
      },
    });
    const r: CheckResult = await v.synth.cmd.check();
    const dups: kernel.Diagnostic[] = r.diagnostics.filter((d: kernel.Diagnostic): boolean => d.rule === 'duplicate-entity');
    expect(dups.map((d: kernel.Diagnostic): [string, string, number | undefined] => [d.scope, d.severity, d.line])).toEqual([
      ['tree', 'error', 1],
      ['tree', 'error', 2],
    ]);
    // a doc's missing schema attrs are lint's finding: the index doc here has none of its own
    expect(r.diagnostics.filter((d: kernel.Diagnostic): boolean => d.rule === 'attr-missing')).toEqual([]);
  });

});

describe('feat: the lint command (index file formatting over the real cores)', () => {

  it('a missing bullet flags as a tree warn; a duplicate is one outline-unparsed error; a doc missing its schema attrs warns per attr', async () => {
    const v: VaultHandle = await setupVault({
      seed: {
        '/vault/tree/index/i.bonsai.md': '- [[alpha]]\n'
                                       + '- [[alpha]]\n'
                                       + '[[beta]]\n',
        '/vault/alpha.md': ': title :: Alpha\n',
        '/vault/notes/.keep': '',
      },
    });
    const r: LintResult = await v.synth.cmd.lint();
    expect(r.diagnostics.map((d: kernel.Diagnostic): [string, string, string, number | undefined] => [d.scope, d.severity, d.rule, d.line])).toEqual([
      ['tree', 'error', 'outline-unparsed', undefined],
      ['tree', 'warn', 'markdown-bullet', 3],
      ['types', 'warn', 'attr-missing', undefined],
      ['types', 'warn', 'attr-missing', undefined],
    ]);
    // the index doctype's schema is [title, summary]; alpha (root doctype, [title]) has its title
    const missing: kernel.Diagnostic[] = r.diagnostics.filter((d: kernel.Diagnostic): boolean => d.rule === 'attr-missing');
    expect(missing.map((d: kernel.Diagnostic): [string | undefined, string] => [d.file, d.message])).toEqual([
      ['i.bonsai', 'expected attr "title" is missing'],
      ['i.bonsai', 'expected attr "summary" is missing'],
    ]);
  });

});

describe('feat: the doctor command (semantic health, coming soon)', () => {

  it('a stub: the empty diagnostics list, even over a vault that fails check', async () => {
    const v: VaultHandle = await setupVault({
      seed: {
        '/vault/tree/index/i.root.md': '- [[alpha]]\n'
                                     + '- [[alpha]]\n',
        '/vault/alpha.md': ': title :: Alpha\n',
        '/vault/notes/.keep': '',
      },
    });
    const r: DoctorResult = await v.synth.cmd.doctor();
    expect(r).toEqual({ diagnostics: [] });
  });

});

describe('feat: the search command (where is this said, through the real stack)', () => {

  it('answers passages with the owning node; errors stay empty on a clean query', async () => {
    const v: VaultHandle = await setupVault({
      seed: {
        '/vault/tree/index/i.bonsai.md': '- [[alpha]]\n',
        '/vault/alpha.md': ': title :: Alpha\n'
                         + '\n'
                         + 'the garden grows wild\n',
        '/vault/notes/.keep': '',
      },
    });
    const r = await v.synth.cmd.search('garden');
    expect(r.hits.some((h) => h.uri === '/vault/alpha.md' && h.text.includes('garden'))).toBe(true);
    expect(r.hits[0].name).toBeTruthy();
    expect(r.errors).toEqual([]);
  });

  it('an invalid regex is ANSWERED as an error in the result through the whole stack', async () => {
    const v: VaultHandle = await setupVault({
      seed: {
        '/vault/tree/index/i.bonsai.md': '- [[alpha]]\n',
        '/vault/alpha.md': ': title :: Alpha\n',
        '/vault/notes/.keep': '',
      },
    });
    const r = await v.synth.cmd.search('/[unclosed/');
    expect(r.hits).toEqual([]);
    expect(r.errors[0]).toMatch(/invalid regex/i);
  });

});

describe('feat: the init command (init a vault OUTSIDE the open one)', () => {

  it('a fresh init lands the bare marker under the new root; the open vault is untouched', async () => {
    const v: VaultHandle = await setupVault({
      seed: {
        '/vault/tree/index/i.bonsai.md': '- [[alpha]]\n',
        '/vault/alpha.md': ': title :: Alpha\n',
        '/vault/notes/.keep': '',
      },
    });
    const before: number = v.files.size;
    const r = await v.synth.cmd.init('/new-vault');
    expect(r.status).toBe('initialized');
    expect(r.starter).toBe('');
    expect(v.files.has('/new-vault/.tendr/starter.json')).toBe(false);
    expect(v.files.get('/new-vault/.tendr/.gitignore')).toContain('!starter.json');
    expect(v.files.size).toBe(before + 1);
  });

  it('an init onto a vault refuses loudly', async () => {
    const v: VaultHandle = await setupVault({
      seed: {
        '/vault/tree/index/i.bonsai.md': '- [[alpha]]\n',
        '/vault/alpha.md': ': title :: Alpha\n',
        '/new-vault/.tendr/.gitignore': '*\n',
        '/vault/notes/.keep': '',
      },
    });
    await expect(v.synth.cmd.init('/new-vault')).rejects.toThrow(/already a vault/);
  });

});
