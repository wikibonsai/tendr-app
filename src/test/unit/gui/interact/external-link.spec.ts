/**
 * a plain `<a href>` in rendered note content must never navigate the webview: a click
 * leaves the app through shell.openExternal, which decides what may open. Wiki links and
 * in-page `#fragment` links stay with the preview
 */
import { describe, it, expect, vi } from 'vitest';
import type { ExternalLinkPolicy, ShellAdapter } from '$lib/system/types';
import { externalHref, openExternalLink } from '$lib/gui/interact/external-link';

interface HrefCase {
  name: string;
  html: string;
  expected: string | null;
}

const HREFS: HrefCase[] = [
  { name: 'a web link',                    html: '<a id="t" href="https://wikibonsai.io">x</a>',        expected: 'https://wikibonsai.io' },
  { name: 'a mail link',                   html: '<a id="t" href="mailto:someone@example.com">x</a>',   expected: 'mailto:someone@example.com' },
  { name: 'EDGE: a click inside the link', html: '<a href="https://wikibonsai.io"><strong id="t">x</strong></a>', expected: 'https://wikibonsai.io' },
  { name: 'EDGE: a relative href, verbatim', html: '<a id="t" href="./other.md">x</a>',                 expected: './other.md' },
  { name: 'EDGE: a file url (the host refuses it)', html: '<a id="t" href="file:///etc/passwd">x</a>',  expected: 'file:///etc/passwd' },
  { name: 'a wiki link',                   html: '<a id="t" class="wiki" href="/note">x</a>',           expected: null },
  { name: 'a wiki link by its fname',      html: '<a id="t" data-wiki-fname="note" href="/note">x</a>', expected: null },
  { name: 'an in-page fragment',           html: '<a id="t" href="#heading">x</a>',                     expected: null },
  { name: 'an anchor with no href',        html: '<a id="t">x</a>',                                     expected: null },
  { name: 'plain text',                    html: '<p id="t">x</p>',                                     expected: null },
];

describe('gui/interact/external-link: externalHref', () => {

  it.each(HREFS)('$name', ({ html, expected }) => {
    const root: HTMLDivElement = document.createElement('div');
    root.innerHTML = html;
    expect(externalHref(root.querySelector('#t') as Element)).toBe(expected);
  });

});

describe('gui/interact/external-link: openExternalLink', () => {

  const POLICY: ExternalLinkPolicy = { httpsOnly: true };

  function fakeShell(openExternal: (url: string, policy: ExternalLinkPolicy) => Promise<void>): ShellAdapter {
    return { reveal: vi.fn(), openExternal: vi.fn(openExternal) };
  }

  it('opens the link through the shell, with the policy', async () => {
    const shell: ShellAdapter = fakeShell(async (): Promise<void> => undefined);
    const fail = vi.fn<(title: string, error: unknown) => void>();
    openExternalLink(shell, 'https://wikibonsai.io', POLICY, fail);
    await vi.waitFor(() => expect(shell.openExternal).toHaveBeenCalledWith('https://wikibonsai.io', POLICY));
    await Promise.resolve();
    expect(fail).not.toHaveBeenCalled();
  });

  it('FAILURE: a refused link tells the user, naming the link and keeping the original error', async () => {
    const error: Error = new Error('refused to open file:///etc/passwd');
    const shell: ShellAdapter = fakeShell(async (): Promise<void> => { throw error; });
    const fail = vi.fn<(title: string, error: unknown) => void>();
    openExternalLink(shell, 'file:///etc/passwd', POLICY, fail);
    await vi.waitFor(() => expect(fail).toHaveBeenCalledWith('Could not open file:///etc/passwd', error));
  });

});
