/**
 * a `![[note#header]]` embed in the preview renders only that header's section
 * (twine.getHeaderSection). A header the note does not have renders the parser's
 * error content, the same as a note that does not resolve
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: (path: string): string => 'asset://localhost/' + encodeURIComponent(path),
}));

import type MarkdownIt from 'markdown-it';
import type * as synthesis from '@wikibonsai/synth-core';
import { setupMarkdownIt, type RenderEnv } from '$lib/gui/markdown/markdownit-setup';

const NOTE: string = '# Top\n'
                   + '\n'
                   + 'alpha\n'
                   + '\n'
                   + '## Section B\n'
                   + '\n'
                   + 'beta\n'
                   + '\n'
                   + '### Sub B\n'
                   + '\n'
                   + 'beta sub\n'
                   + '\n'
                   + '## Section C\n'
                   + '\n'
                   + 'gamma\n';

const describeRef = (fname: string): synthesis.ResolvedNode =>
  ({ uri: fname === 'note' ? '/vault/note.md' : null }) as synthesis.ResolvedNode;

function render(mkdn: string): string {
  const md: MarkdownIt = setupMarkdownIt({ describe: describeRef, vaultPath: (): string => '/vault' });
  const env: RenderEnv = { embeds: { note: NOTE } };
  return md.render(mkdn, env);
}

describe('gui/markdown/markdownit-setup: a header embed in the preview', () => {

  it('renders only the section under that header, with its subsections', () => {
    const html: string = render('![[note#Section B]]');
    expect(html).toContain('<p>beta</p>');
    expect(html).toContain('<p>beta sub</p>');
    expect(html).not.toContain('alpha');
    expect(html).not.toContain('gamma');
  });

  it('EDGE: the header matches by its slug', () => {
    const html: string = render('![[note#section-c]]');
    expect(html).toContain('<p>gamma</p>');
    expect(html).not.toContain('alpha');
    expect(html).not.toContain('beta');
  });

  it('EDGE: an embed with no header renders the whole note', () => {
    const html: string = render('![[note]]');
    expect(html).toContain('<p>alpha</p>');
    expect(html).toContain('<p>gamma</p>');
  });

  it('FAILURE: a header the note does not have renders the error content, not the note', () => {
    const html: string = render('![[note#No Such Header]]');
    expect(html).toContain('Error: Content not found for \'note\'');
    expect(html).not.toContain('alpha');
  });

});
