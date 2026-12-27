/**
 * embedMarkdown: the markdown a live-mode `![[target]]` renders. A note embeds its
 * contents, a media file embeds itself (markdown-it emits the <figure>), and a
 * target that does not resolve embeds nothing (the source stays raw, as zombies do)
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: (path: string): string => 'asset://localhost/' + encodeURIComponent(path),
}));

import { EditorState } from '@codemirror/state';
import { markdown } from '@codemirror/lang-markdown';
import { GFM } from '@lezer/markdown';
import type { WidgetType } from '@codemirror/view';
import type MarkdownIt from 'markdown-it';
import type * as synthesis from '@wikibonsai/synth-core';
import { wibomdExtensions } from '$lib/gui/tools/editor/codemirror/lang/constructs';
import { wikirefs, caml } from '$lib/gui/tools/editor/codemirror/lang';
import { revealBundle, revealField } from '$lib/gui/tools/editor/live/reveal';
import { embedMarkdown } from '$lib/gui/tools/editor/live/embed-source';
import { setupMarkdownIt } from '$lib/gui/markdown/markdownit-setup';

const URIS: Record<string, string> = {
  'target-note': '/vault/target-note.md',
  'way.png': '/vault/_media/way.png',
  'My Pic.JPEG': '/vault/_media/My Pic.JPEG',
  'unloaded-note': '/vault/unloaded-note.md',
};
const CONTENTS: Record<string, string> = { '/vault/target-note.md': '# embedded content' };
const uriOf = (fname: string): string | null => URIS[fname] ?? null;

interface EmbedCase {
  name: string;
  fname: string;
  expected: string | null;
}

const CASES: EmbedCase[] = [
  { name: 'a note embeds its contents',                       fname: 'target-note',   expected: '# embedded content' },
  { name: 'a media file embeds itself',                        fname: 'way.png',       expected: '![[way.png]]' },
  { name: 'EDGE: a spacey, uppercase media name stays verbatim', fname: 'My Pic.JPEG',   expected: '![[My Pic.JPEG]]' },
  { name: 'FAILURE: a zombie note embeds nothing',             fname: 'no-such-note',  expected: null },
  { name: 'FAILURE: a zombie media file embeds nothing',       fname: 'missing.png',   expected: null },
  { name: 'FAILURE: a resolved note with no loaded contents embeds nothing', fname: 'unloaded-note', expected: null },
];

describe('live/embed-source: embedMarkdown', () => {

  it.each(CASES)('$name', ({ fname, expected }) => {
    expect(embedMarkdown(fname, uriOf, CONTENTS)).toBe(expected);
  });

});

// the regression: `![[x.png]]` stayed raw in live mode
describe('live/embed-source: a media embed renders in live mode', () => {

  const lang = markdown({ extensions: [GFM, ...wibomdExtensions, wikirefs({ attrs: { enable: false } }), caml()] });
  const describeRef = (fname: string): synthesis.ResolvedNode => ({ uri: uriOf(fname) }) as synthesis.ResolvedNode;
  const md: MarkdownIt = setupMarkdownIt({ describe: describeRef, vaultPath: (): string => '/vault' });
  const render = (mkdn: string): string => md.render(mkdn, {});
  const embedSource = (fname: string): string | null => embedMarkdown(fname, uriOf, CONTENTS);

  function embedWidgets(doc: string): WidgetType[] {
    const state: EditorState = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [lang, ...revealBundle(render, embedSource)],
    });
    const out: WidgetType[] = [];
    state.field(revealField).between(0, doc.length, (_from, _to, deco) => {
      const w: WidgetType | undefined = deco.spec.widget as WidgetType | undefined;
      if (w?.constructor.name === 'EmbedWidget') out.push(w);
    });
    return out;
  }

  it('an image embed line renders its <img> with the asset src', () => {
    const ws: WidgetType[] = embedWidgets(
      '![[way.png]]\n'
    + '\n'
    + 'tail',
    );
    expect(ws.length).toBe(1);
    const img: HTMLImageElement | null = ws[0].toDOM(undefined as never).querySelector('img');
    expect(img?.getAttribute('src')).toBe('asset://localhost/' + encodeURIComponent('/vault/_media/way.png'));
  });

  it('FAILURE: a zombie media embed stays raw', () => {
    expect(embedWidgets(
      '![[missing.png]]\n'
    + '\n'
    + 'tail',
    ).length).toBe(0);
  });

});

const SECTIONED: string = '# Top\n'
                        + '\n'
                        + 'alpha\n'
                        + '\n'
                        + '## Section B\n'
                        + '\n'
                        + 'beta\n'
                        + '\n'
                        + '## Section C\n'
                        + '\n'
                        + 'gamma\n';
const SECTIONED_CONTENTS: Record<string, string> = { '/vault/target-note.md': SECTIONED };

describe('live/embed-source: embedMarkdown with a header', () => {

  it('a header embed gives only that header\'s section', () => {
    expect(embedMarkdown('target-note', uriOf, SECTIONED_CONTENTS, 'Section B')).toBe('beta');
  });

  it('EDGE: the header matches by its slug', () => {
    expect(embedMarkdown('target-note', uriOf, SECTIONED_CONTENTS, 'section-c')).toBe('gamma');
  });

  it('EDGE: a media embed ignores the header', () => {
    expect(embedMarkdown('way.png', uriOf, SECTIONED_CONTENTS, 'Section B')).toBe('![[way.png]]');
  });

  it('FAILURE: a header the note does not have embeds nothing', () => {
    expect(embedMarkdown('target-note', uriOf, SECTIONED_CONTENTS, 'No Such Header')).toBeNull();
  });

});

describe('live/embed-source: a header embed renders its section in live mode', () => {

  const lang = markdown({ extensions: [GFM, ...wibomdExtensions, wikirefs({ attrs: { enable: false } }), caml()] });
  const describeRef = (fname: string): synthesis.ResolvedNode => ({ uri: uriOf(fname) }) as synthesis.ResolvedNode;
  const md: MarkdownIt = setupMarkdownIt({ describe: describeRef, vaultPath: (): string => '/vault' });
  const render = (mkdn: string): string => md.render(mkdn, {});
  const embedSource = (fname: string, header?: string): string | null =>
    embedMarkdown(fname, uriOf, SECTIONED_CONTENTS, header);

  function embedHtml(doc: string): string[] {
    const state: EditorState = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [lang, ...revealBundle(render, embedSource)],
    });
    const out: string[] = [];
    state.field(revealField).between(0, doc.length, (_from, _to, deco) => {
      const w: WidgetType | undefined = deco.spec.widget as WidgetType | undefined;
      if (w?.constructor.name === 'EmbedWidget') out.push(w.toDOM(undefined as never).innerHTML);
    });
    return out;
  }

  it('the embed widget shows only the section under the header', () => {
    const html: string[] = embedHtml(
      '![[target-note#Section B]]\n'
    + '\n'
    + 'tail',
    );
    expect(html.length).toBe(1);
    expect(html[0]).toContain('<p>beta</p>');
    expect(html[0]).not.toContain('alpha');
    expect(html[0]).not.toContain('gamma');
  });

  it('FAILURE: a header the note does not have leaves the embed source raw', () => {
    expect(embedHtml(
      '![[target-note#No Such Header]]\n'
    + '\n'
    + 'tail',
    ).length).toBe(0);
  });

});
