import { describe, it, expect } from 'vitest';
import { readPreview, writePreview, dropPreview } from '$lib/gui/tools/editor/preview/cache';

describe('preview-cache', () => {

  it('misses before anything is written', () => {
    expect(readPreview('a', '# hi', 0)).toBeNull();
  });

  it('returns cached html for the same content + revision', () => {
    writePreview('doc1', '# hi', 3, '<h1>hi</h1>');
    expect(readPreview('doc1', '# hi', 3)).toBe('<h1>hi</h1>');
  });

  it('invalidates when the document content changes (edit)', () => {
    writePreview('doc2', 'old', 1, '<p>old</p>');
    expect(readPreview('doc2', 'old', 1)).toBe('<p>old</p>');
    // edited content → miss (forces a re-render)
    expect(readPreview('doc2', 'new', 1)).toBeNull();
  });

  it('invalidates when the caudex revision changes (e.g. zombie resolution)', () => {
    writePreview('doc3', 'same', 5, '<p>same</p>');
    expect(readPreview('doc3', 'same', 5)).toBe('<p>same</p>');
    expect(readPreview('doc3', 'same', 6)).toBeNull();
  });

  it('is keyed per item id', () => {
    writePreview('docA', 'x', 0, '<p>A</p>');
    writePreview('docB', 'x', 0, '<p>B</p>');
    expect(readPreview('docA', 'x', 0)).toBe('<p>A</p>');
    expect(readPreview('docB', 'x', 0)).toBe('<p>B</p>');
  });

  it('drops an entry (tab close)', () => {
    writePreview('doc4', 'y', 0, '<p>y</p>');
    dropPreview('doc4');
    expect(readPreview('doc4', 'y', 0)).toBeNull();
  });

});
