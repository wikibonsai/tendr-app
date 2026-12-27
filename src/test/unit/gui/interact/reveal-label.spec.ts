/**
 * menus that show a path in the OS file manager name it the way the OS does. The label
 * comes from the webview's user agent: WKWebView on macOS, WebView2 on Windows, WebKitGTK
 * on Linux
 */
import { describe, it, expect } from 'vitest';
import { revealLabel } from '$lib/gui/interact/reveal-label';

interface LabelCase {
  name: string;
  userAgent: string;
  expected: string;
}

const LABELS: LabelCase[] = [
  { name: 'macOS',                  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)', expected: 'Reveal in Finder' },
  { name: 'Windows',                userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', expected: 'Reveal in File Explorer' },
  { name: 'Linux',                  userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)', expected: 'Open Containing Folder' },
  { name: 'EDGE: an unknown agent', userAgent: 'SomethingElse/1.0',                                                                   expected: 'Open Containing Folder' },
  { name: 'EDGE: no agent',         userAgent: '',                                                                                    expected: 'Open Containing Folder' },
];

describe('gui/interact/reveal-label: revealLabel', () => {

  it.each(LABELS)('$name: $expected', ({ userAgent, expected }) => {
    expect(revealLabel(userAgent)).toBe(expected);
  });

});
