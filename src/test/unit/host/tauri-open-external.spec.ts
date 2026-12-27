/**
 * shell.openExternal is where a note's link leaves the app for the OS. Link targets come
 * from note content, which may be untrusted (imported vaults, agent-written notes), so only
 * web and mail links pass. Anything the OS would run or browse locally (file://, bare
 * paths, app bundles, custom schemes) is refused before plugin-opener sees it. The
 * capability pin keeps plugin-opener's url scope as the second guard. shell.reveal shows
 * a local path in the OS file manager through the same plugin
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';

vi.mock('@tauri-apps/plugin-fs', () => ({
  readDir: vi.fn(),
  mkdir: vi.fn(),
  readTextFile: vi.fn(),
  writeTextFile: vi.fn(),
  writeFile: vi.fn(),
  rename: vi.fn(),
  remove: vi.fn(),
  exists: vi.fn(),
}));
vi.mock('@tauri-apps/api/path', () => ({ dirname: vi.fn(), basename: vi.fn(), join: vi.fn() }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ confirm: vi.fn(), save: vi.fn(), open: vi.fn() }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(), revealItemInDir: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('$lib/watch/tauri-watch', () => ({ tauriWatch: undefined }));

import * as pluginOpener from '@tauri-apps/plugin-opener';

import type { ExternalLinkPolicy } from '$lib/system/types';
import { tauriPlatform } from '$lib/host/tauri-env';

const ANY_WEB: ExternalLinkPolicy = { httpsOnly: false };
const HTTPS_ONLY: ExternalLinkPolicy = { httpsOnly: true };

interface OpenCase {
  name: string;
  url: string;
}

const OPENS: OpenCase[] = [
  { name: 'https',                    url: 'https://wikibonsai.io' },
  { name: 'http with path and query', url: 'http://example.com/a/b?c=1#d' },
  { name: 'mailto',                   url: 'mailto:someone@example.com' },
  { name: 'EDGE: uppercase scheme',   url: 'HTTPS://wikibonsai.io' },
];

const REFUSES: OpenCase[] = [
  { name: 'file url',                 url: 'file:///etc/passwd' },
  { name: 'file url to an app',       url: 'file:///Applications/Calculator.app' },
  { name: 'bare absolute path',       url: '/Applications/Calculator.app' },
  { name: 'home-relative script',     url: '~/Downloads/run.command' },
  { name: 'windows path',             url: 'C:\\Windows\\System32\\calc.exe' },
  { name: 'unc path',                 url: '\\\\host\\share\\run.exe' },
  { name: 'javascript',               url: 'javascript:alert(1)' },
  { name: 'data url',                 url: 'data:text/html,<script>alert(1)</script>' },
  { name: 'network share scheme',     url: 'smb://host/share' },
  { name: 'custom app scheme',        url: 'x-apple.systempreferences:com.apple.preference.security' },
  { name: 'EDGE: leading whitespace', url: ' file:///etc/passwd' },
  { name: 'EDGE: no host',            url: 'https://' },
  { name: 'EDGE: empty',              url: '' },
];

describe('host/tauri-env shell.openExternal: web and mail links only', () => {

  beforeEach(() => {
    vi.mocked(pluginOpener.openUrl).mockReset();
    vi.mocked(pluginOpener.openUrl).mockResolvedValue(undefined);
  });

  it.each(OPENS)('opens $name', async ({ url }) => {
    await tauriPlatform.shell.openExternal(url, ANY_WEB);
    expect(pluginOpener.openUrl).toHaveBeenCalledWith(url);
  });

  it.each(REFUSES)('FAILURE: refuses $name, naming the link, before the OS sees it', async ({ url }) => {
    await expect(tauriPlatform.shell.openExternal(url, ANY_WEB)).rejects.toThrow(url === '' ? /.+/ : url);
    expect(pluginOpener.openUrl).not.toHaveBeenCalled();
  });

  it('FAILURE: an OS refusal rejects with its original message', async () => {
    vi.mocked(pluginOpener.openUrl).mockRejectedValueOnce(new Error('no handler for https'));
    await expect(tauriPlatform.shell.openExternal('https://wikibonsai.io', ANY_WEB)).rejects.toThrow('no handler for https');
  });

});

describe('host/tauri-env shell.openExternal: https only (the Links setting)', () => {

  beforeEach(() => {
    vi.mocked(pluginOpener.openUrl).mockReset();
    vi.mocked(pluginOpener.openUrl).mockResolvedValue(undefined);
  });

  it.each([
    { name: 'https',  url: 'https://wikibonsai.io' },
    { name: 'mailto', url: 'mailto:someone@example.com' },
  ])('still opens $name', async ({ url }) => {
    await tauriPlatform.shell.openExternal(url, HTTPS_ONLY);
    expect(pluginOpener.openUrl).toHaveBeenCalledWith(url);
  });

  it('FAILURE: refuses an http link, naming it and the setting', async () => {
    await expect(tauriPlatform.shell.openExternal('http://example.com', HTTPS_ONLY))
      .rejects.toThrow(/http:\/\/example\.com.*https only/);
    expect(pluginOpener.openUrl).not.toHaveBeenCalled();
  });

  it('FAILURE: still refuses a file url', async () => {
    await expect(tauriPlatform.shell.openExternal('file:///etc/passwd', HTTPS_ONLY)).rejects.toThrow('file:///etc/passwd');
    expect(pluginOpener.openUrl).not.toHaveBeenCalled();
  });

});

describe('host/tauri-env shell.reveal: the OS file manager', () => {

  beforeEach(() => {
    vi.mocked(pluginOpener.revealItemInDir).mockReset();
    vi.mocked(pluginOpener.revealItemInDir).mockResolvedValue(undefined);
  });

  it('reveals a file path', async () => {
    await tauriPlatform.shell.reveal('/vault/notes.md');
    expect(pluginOpener.revealItemInDir).toHaveBeenCalledWith('/vault/notes.md');
  });

  it('EDGE: reveals a folder path', async () => {
    await tauriPlatform.shell.reveal('/vault/docs');
    expect(pluginOpener.revealItemInDir).toHaveBeenCalledWith('/vault/docs');
  });

  it('FAILURE: an OS refusal rejects with its original message', async () => {
    vi.mocked(pluginOpener.revealItemInDir).mockRejectedValueOnce(new Error('path does not exist'));
    await expect(tauriPlatform.shell.reveal('/vault/gone.md')).rejects.toThrow('path does not exist');
  });

});

// the second guard: plugin-opener checks openUrl against the capability's url scope, so the
// scope names exactly the schemes isExternalUrl lets through, and nothing opens local paths
describe('capabilities: plugin-opener opens web and mail links and reveals, nothing else', () => {

  interface UrlScope { url: string }
  interface ScopedPermission { identifier: string; allow?: UrlScope[] }
  interface Capability { permissions: (string | ScopedPermission)[] }

  const capability: Capability = JSON.parse(
    readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../../src-tauri/capabilities/default.json'), 'utf8'),
  ) as Capability;
  const ids: string[] = capability.permissions.map((p) => (typeof p === 'string' ? p : p.identifier));
  const openerIds: string[] = ids.filter((id) => id.startsWith('opener:'));

  it('scopes openUrl to http, https and mailto', () => {
    const openUrl: ScopedPermission | undefined = capability.permissions.find((p): p is ScopedPermission => typeof p !== 'string' && p.identifier === 'opener:allow-open-url');
    expect(openUrl?.allow?.map((a) => a.url).sort()).toEqual(['http://*', 'https://*', 'mailto:*']);
  });

  it('grants reveal', () => {
    expect(capability.permissions).toContain('opener:allow-reveal-item-in-dir');
  });

  it('grants nothing else from the opener (no default set, no tel, no open-path)', () => {
    expect(openerIds.sort()).toEqual(['opener:allow-open-url', 'opener:allow-reveal-item-in-dir']);
  });

  it('grants no shell permission (plugin-shell is gone)', () => {
    expect(ids.filter((id) => id.startsWith('shell:'))).toEqual([]);
  });

});
