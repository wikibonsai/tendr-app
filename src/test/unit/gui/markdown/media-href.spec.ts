/**
 * a media wikiref renders with a Tauri asset src. When the asset src cannot be built, the
 * error reaches the caller instead of a made-up `/fname` href that points at nothing
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const convert = vi.hoisted(() => vi.fn((path: string): string => 'asset://localhost/' + encodeURIComponent(path)));
vi.mock('@tauri-apps/api/core', () => ({ convertFileSrc: convert }));

import type MarkdownIt from 'markdown-it';
import type * as synthesis from '@wikibonsai/synth-core';
import { setupMarkdownIt } from '$lib/gui/markdown/markdownit-setup';

const PNG_URI: string = '/vault/_media/way.png';

const describeRef = (fname: string): synthesis.ResolvedNode =>
  ({ uri: fname === 'way.png' ? PNG_URI : null }) as synthesis.ResolvedNode;

function setup(): MarkdownIt {
  return setupMarkdownIt({ describe: describeRef, vaultPath: (): string => '/vault' });
}

beforeEach(() => {
  convert.mockClear();
});

describe('gui/markdown/markdownit-setup: media wikiref href', () => {

  it('an indexed media file renders with its asset src', () => {
    const html: string = setup().render('![[way.png]]', {});
    expect(convert).toHaveBeenCalledWith(PNG_URI);
    expect(html).toContain('asset://localhost/' + encodeURIComponent(PNG_URI));
  });

  it('EDGE: an unindexed media file resolves against the vault root', () => {
    setup().render('![[missing.png]]', {});
    expect(convert).toHaveBeenCalledWith('/vault/missing.png');
  });

  it('FAILURE: an asset src that cannot be built throws with the original error', () => {
    convert.mockImplementationOnce((): string => {
      throw new Error('no tauri context');
    });
    expect(() => setup().render('![[way.png]]', {})).toThrow('no tauri context');
  });

});
