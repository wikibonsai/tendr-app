/**
 * inline `#tag` index — minimal, Obsidian-expected tag support, app-local. Builds the
 * Tags view's occurrence index from the shared tag syntax (TAG_RE lives in
 * markdown/tag-syntax, so the editor's highlighter and this index can't disagree).
 *
 * WikiBonsai has no #tag primitive (typed CAML attrs / wikilinks are the structured
 * channel); a #tag is a plain string LABEL, nothing resolves or links. See design--tags
 */
import { TAG_RE } from '$lib/gui/markdown/tag-syntax';

export interface TagLocation {
  path: string;    // vault file uri (fileContents() key)
  line: number;    // 0-based
  col: number;     // 0-based, at the '#'
  length: number;  // span of the full #tag text
}

/** bare tag name (no '#') → occurrences, in path order then line order */
export type TagIndex = Map<string, TagLocation[]>;

export function extractTags(path: string, content: string): { tag: string; loc: TagLocation }[] {
  const found: { tag: string; loc: TagLocation }[] = [];
  const lines: string[] = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    TAG_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = TAG_RE.exec(lines[i])) !== null) {
      const tagText: string = match[1];
      const col: number = match.index + (match[0].length - tagText.length);
      found.push({
        tag: tagText.slice(1),
        loc: { path, line: i, col, length: tagText.length },
      });
    }
  }
  return found;
}

/**
 * full-vault build over fileContents() — pure; callers key recompute on the
 * caudex revision (the view only pays while it is open)
 */
export function buildTagIndex(files: Record<string, string>): TagIndex {
  const index: TagIndex = new Map();
  for (const path of Object.keys(files).sort()) {
    for (const { tag, loc } of extractTags(path, files[path])) {
      const locs: TagLocation[] = index.get(tag) ?? [];
      locs.push(loc);
      index.set(tag, locs);
    }
  }
  return index;
}
