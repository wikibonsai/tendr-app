/**
 * the title line above the editor: what the trailing (bold) crumb says about the doc in the
 * tab, in the display mode every crumb honors (title by default; filename in filename mode).
 * A live doc is labeled through its index node, as every crumb is. A doc flagged deleted has
 * no node of its own (another file may hold its name now), so it reads its own buffer
 */

import { myco } from '@wikibonsai/synth-core';
import { twine } from '@wikibonsai/synth-core';
import { wikirefs } from '@wikibonsai/synth-core';

/** what the title line reads of the doc in the tab */
export interface TitleLineDoc {
  path: string;
  filename: string;
  mkdn: string;
  isDeleted?: boolean;
}

/**
 * the title line's text: `label` is the index label of a filename (the crumbs' resolver). A
 * doc flagged deleted is titled from its buffer as the index titles a file: its title attr,
 * else its filename
 */
export function titleLine(
  doc: TitleLineDoc | undefined,
  label: (fname: string) => string,
  linkDisplay: () => wikirefs.HtmlTextMode | undefined,
): string {
  if (!doc?.filename) return 'Untitled';
  const fname: string = twine.stripMdExt(doc.filename);
  if (doc.isDeleted !== true) return label(fname);
  const own: string = myco.mkdn.parse(doc.path, doc.mkdn).data.title;
  return wikirefs.getHtmlTextResolver((): string => own, linkDisplay)(fname);
}
