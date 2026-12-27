import { describe, it, expect } from 'vitest';
import { fileIconType } from '$lib/gui/tools/tree/file/icon';

describe('fileIconType', () => {

  it('markdown -> markdown', () => {
    expect(fileIconType('notes/foo.md')).toBe('markdown');
    expect(fileIconType('README.md')).toBe('markdown');
  });

  it('data / config / text formats', () => {
    expect(fileIconType('.obsidian/app.json')).toBe('json');
    expect(fileIconType('board.canvas')).toBe('json');       // canvas is json under the hood
    expect(fileIconType('data.yaml')).toBe('yaml');
    expect(fileIconType('x.yml')).toBe('yaml');
    expect(fileIconType('.tendr/t.attr.toml')).toBe('toml');
    expect(fileIconType('CONFIG.TOML')).toBe('toml');         // case-insensitive ext
    expect(fileIconType('theme.css')).toBe('css');
    expect(fileIconType('log.txt')).toBe('document');
    expect(fileIconType('rows.csv')).toBe('table');
    expect(fileIconType('rows.tsv')).toBe('table');
  });

  it('media -> image / audio / video / pdf', () => {
    expect(fileIconType('img/pic.png')).toBe('image');
    expect(fileIconType('b.JPEG')).toBe('image');             // case-insensitive
    expect(fileIconType('sound.mp3')).toBe('audio');
    expect(fileIconType('clip.mp4')).toBe('video');
    expect(fileIconType('doc.pdf')).toBe('pdf');
  });

  it('source languages -> their brand icon', () => {
    expect(fileIconType('src/index.ts')).toBe('typescript');
    expect(fileIconType('a.tsx')).toBe('typescript');
    expect(fileIconType('main.js')).toBe('javascript');
    expect(fileIconType('run.py')).toBe('python');
    expect(fileIconType('lib.rs')).toBe('rust');
    expect(fileIconType('page.html')).toBe('html');
    expect(fileIconType('App.svelte')).toBe('svelte');
    expect(fileIconType('build.sh')).toBe('console');
  });

  it('anything else -> file (generic)', () => {
    expect(fileIconType('archive.zip')).toBe('file');
    expect(fileIconType('data.bin')).toBe('file');
    expect(fileIconType('LICENSE')).toBe('file');             // no extension
  });

});
