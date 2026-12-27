/**
 * the hover card body is the preview pane's render (markdown-it + render.ts) on the real
 * setupMarkdownIt, so a hovered note looks the same as its preview: frontmatter stripped,
 * attrbox wiki values clickable with zombies flagged, the fold button, raw html escaped
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: (path: string): string => 'asset://localhost/' + encodeURIComponent(path),
}));

import type MarkdownIt from 'markdown-it';
import type * as synthesis from '@wikibonsai/synth-core';
import { setupMarkdownIt } from '$lib/gui/markdown/markdownit-setup';
import { renderPreviewHtml, type PreviewDeps } from '$lib/gui/tools/editor/preview/render';

const describeRef = (fname: string): synthesis.ResolvedNode =>
  ((fname === 'zombie-note')
    ? { uri: null, state: 'zombie' }
    : { uri: `/vault/${fname}.md`, state: 'live', title: fname }) as synthesis.ResolvedNode;

function hoverDeps(read: (uri: string) => Promise<{ content: string }>): PreviewDeps {
  const md: MarkdownIt = setupMarkdownIt({ describe: describeRef, vaultPath: (): string => '/vault' });
  return { md, openAttr: 'open', describe: describeRef, read };
}

const readEmpty = async (): Promise<{ content: string }> => ({ content: '' });

function body(html: string): HTMLDivElement {
  const host: HTMLDivElement = document.createElement('div');
  host.innerHTML = html;
  return host;
}

describe('hover card body (the preview render)', () => {

  it('renders markdown', async () => {
    const host: HTMLDivElement = body(await renderPreviewHtml(
      '# Hello\n'
    + '\n'
    + 'some **bold** text',
      hoverDeps(readEmpty),
    ));
    expect(host.querySelector('h1')?.textContent).toBe('Hello');
    expect(host.querySelector('strong')?.textContent).toBe('bold');
  });

  it('renders a frontmatter-only note as an empty card', async () => {
    expect(await renderPreviewHtml(
      '---\n'
    + 'title: x\n'
    + '---\n',
      hoverDeps(readEmpty),
    )).toBe('');
  });

  it('EDGE: renders a blank note as an empty card', async () => {
    expect(await renderPreviewHtml('', hoverDeps(readEmpty))).toBe('');
  });

  it('makes attrbox wiki values clickable and flags a zombie one', async () => {
    const host: HTMLDivElement = body(await renderPreviewHtml(': tags :: [[some-note]], [[zombie-note]]\n', hoverDeps(readEmpty)));
    const values: HTMLAnchorElement[] = [...host.querySelectorAll<HTMLAnchorElement>('aside.attrbox a.attr.wiki')];
    expect(values.map((a: HTMLAnchorElement): boolean => a.classList.contains('invalid'))).toEqual([false, true]);
    expect(values[0].getAttribute('data-href')).toBe('/some-note');
  });

  it('injects the attrbox fold button', async () => {
    const host: HTMLDivElement = body(await renderPreviewHtml(': tags :: [[some-note]]\n', hoverDeps(readEmpty)));
    expect(host.querySelector('aside.attrbox > button.attrbox-toggle')).not.toBeNull();
  });

  it('renders a note embed inline', async () => {
    const read = async (): Promise<{ content: string }> => ({ content: 'inner **embedded**' });
    const host: HTMLDivElement = body(await renderPreviewHtml('![[some-note]]', hoverDeps(read)));
    expect(host.querySelector('strong')?.textContent).toBe('embedded');
  });

  it('FAILURE: an unreadable embed still renders the card', async () => {
    const read = async (): Promise<{ content: string }> => { throw new Error('EACCES: some-note.md'); };
    const host: HTMLDivElement = body(await renderPreviewHtml(
      'before\n'
    + '\n'
    + '![[some-note]]',
      hoverDeps(read),
    ));
    expect(host.textContent).toContain('before');
  });

  it('FAILURE: raw note html renders as text, never as elements', async () => {
    const host: HTMLDivElement = body(await renderPreviewHtml('x <script>alert(1)</script> <img src=x onerror=alert(1)>', hoverDeps(readEmpty)));
    expect(host.querySelector('script, img')).toBeNull();
    expect(host.textContent).toContain('<script>alert(1)</script>');
  });

});
