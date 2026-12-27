/** highlightCodeToHtml — lezer-based fence highlighting for the preview */
import { describe, it, expect } from 'vitest';
import { highlightCodeToHtml } from '$lib/gui/tools/editor/preview/highlight-code';

describe('highlightCodeToHtml', () => {

  it('highlights a known language into tok-* spans', async () => {
    const html = await highlightCodeToHtml('const x = 1;', 'javascript');
    expect(html).not.toBeNull();
    expect(html).toContain('tok-');        // produced highlight spans
    expect(html).toContain('const');       // the source text survives
  });

  it('resolves by common alias too (js → javascript)', async () => {
    expect(await highlightCodeToHtml('let y = 2', 'js')).not.toBeNull();
  });

  it('returns null for an unrecognized language (caller keeps plain code)', async () => {
    expect(await highlightCodeToHtml('x', 'definitely-not-a-language')).toBeNull();
  });

  it('escapes html in the code (no raw injection)', async () => {
    const html = await highlightCodeToHtml('const s = "<b>hi</b>";', 'javascript');
    expect(html).not.toBeNull();
    expect(html).not.toContain('<b>hi</b>');
    expect(html).toContain('&lt;b&gt;');
  });

});
