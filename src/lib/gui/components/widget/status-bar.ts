/**
 * pure helpers for WindowStatusBar.svelte: the text stats of the focused document, kept
 * DOM-free so they're unit-testable
 */

/** the line, word and character counts the status bar shows for a document */
export interface TextCounts {
  lines: number;
  words: number;
  chars: number;
}

/** count `text`: one line more than its line breaks, its whitespace-separated words, its characters */
export function textCounts(text: string): TextCounts {
  const trimmed: string = text.trim();
  return {
    lines: text.split(/\r\n|\r|\n/).length,
    words: trimmed ? trimmed.split(/\s+/).length : 0,
    chars: text.length,
  };
}
