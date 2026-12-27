/**
 * the markdown a live-mode `![[target]]` renders: a note's contents, the section under
 * `#header` for `![[target#header]]`, or the embed itself for a media file (the preview's
 * markdown-it emits its <figure>). null when the target or its header does not resolve,
 * so the source stays raw
 */
import { twine, wikirefs } from '@wikibonsai/synth-core';

export function embedMarkdown(
  fname: string,
  uriOf: (fname: string) => string | null,
  contents: Record<string, string>,
  header?: string,
): string | null {
  const uri: string | null = uriOf(fname);
  if (!uri) return null;
  if (wikirefs.isMedia(fname)) return `![[${fname}]]`;
  const content: string | undefined = contents[uri];
  if ((content === undefined) || !header) return content ?? null;
  return twine.getHeaderSection(header, content) ?? null;
}
