/**
 * every {@html} sink of note-derived html runs DOMPurify with one config. Vault media
 * renders through Tauri's asset protocol (asset://localhost/... on macOS and linux,
 * http://asset.localhost/... on windows), so the config must keep those urls while still
 * dropping the ones that run code
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: (path: string): string => 'asset://localhost/' + encodeURIComponent(path),
}));

import DOMPurify from 'dompurify';
import type MarkdownIt from 'markdown-it';
import type * as synthesis from '@wikibonsai/synth-core';
import { PURIFY_CONFIG } from '$lib/gui/markdown/sanitize';
import { setupMarkdownIt } from '$lib/gui/markdown/markdownit-setup';
import { renderPreviewHtml } from '$lib/gui/tools/editor/preview/render';

interface UrlCase {
  name: string;
  html: string;
  kept: string | null;
}

const ASSET_MAC: string = 'asset://localhost/%2Fvault%2F_media%2Fway.png';
const ASSET_WIN: string = 'http://asset.localhost/C%3A%5Cvault%5C_media%5Cway.png';

const URLS: UrlCase[] = [
  { name: 'a vault image (asset protocol, macOS and linux)', html: `<img src="${ASSET_MAC}">`,          kept: ASSET_MAC },
  { name: 'a vault image (asset host, windows)',             html: `<img src="${ASSET_WIN}">`,          kept: ASSET_WIN },
  { name: 'a web image',                                     html: '<img src="https://x.io/cover.png">', kept: 'https://x.io/cover.png' },
  { name: 'EDGE: an uppercase asset scheme',                 html: '<img src="ASSET://localhost/a.png">', kept: 'ASSET://localhost/a.png' },
  { name: 'EDGE: a relative src',                            html: '<img src="./a.png">',                kept: './a.png' },
  { name: 'FAILURE: a javascript src is dropped',            html: '<img src="javascript:alert(1)">',    kept: null },
  { name: 'FAILURE: a look-alike scheme is dropped',         html: '<img src="assets://localhost/a.png">', kept: null },
  { name: 'FAILURE: a vbscript src is dropped',              html: '<img src="vbscript:msgbox(1)">',     kept: null },
];

function srcOf(html: string): string | null {
  const host: HTMLDivElement = document.createElement('div');
  host.innerHTML = html;
  return host.querySelector('img')?.getAttribute('src') ?? null;
}

describe('gui/markdown/sanitize: PURIFY_CONFIG urls', () => {

  it.each(URLS)('$name', ({ html, kept }) => {
    expect(srcOf(DOMPurify.sanitize(html, PURIFY_CONFIG))).toBe(kept);
  });

  it('FAILURE: a javascript link href is dropped', () => {
    const host: HTMLDivElement = document.createElement('div');
    host.innerHTML = DOMPurify.sanitize('<a href="javascript:alert(1)">x</a>', PURIFY_CONFIG);
    expect(host.querySelector('a')?.hasAttribute('href')).toBe(false);
  });

  it('FAILURE: event handlers and scripts are dropped', () => {
    const out: string = DOMPurify.sanitize(`<img src="${ASSET_MAC}" onerror="alert(1)"><script>alert(1)</script>`, PURIFY_CONFIG);
    expect(out).not.toMatch(/onerror|<script/);
    expect(srcOf(out)).toBe(ASSET_MAC);
  });

});

// the regression: a `![[x.png]]` embed rendered its <img> with no src on every surface
describe('gui/markdown/sanitize: a vault png embed keeps its src on every surface', () => {

  const PNG_URI: string = '/vault/_media/wikibonsai-way.png';
  const PNG_SRC: string = 'asset://localhost/' + encodeURIComponent(PNG_URI);
  const describeRef = (fname: string): synthesis.ResolvedNode =>
    ({ uri: fname === 'wikibonsai-way.png' ? PNG_URI : null }) as synthesis.ResolvedNode;
  const read = async (): Promise<{ content: string }> => ({ content: '' });

  it('the preview pane and the hover card (one render path)', async () => {
    const md: MarkdownIt = setupMarkdownIt({ describe: describeRef, vaultPath: (): string => '/vault' });
    const html: string = await renderPreviewHtml('![[wikibonsai-way.png]]', { md, openAttr: 'open', describe: describeRef, read });
    expect(srcOf(html)).toBe(PNG_SRC);
  });

  it('the live editor widgets (the preview\'s markdown-it, sanitized as reveal.ts does)', () => {
    const md: MarkdownIt = setupMarkdownIt({ describe: describeRef, vaultPath: (): string => '/vault' });
    expect(srcOf(DOMPurify.sanitize(md.render('![[wikibonsai-way.png]]', {}), PURIFY_CONFIG))).toBe(PNG_SRC);
  });

});
