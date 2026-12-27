/**
 * the live-construct registry. The reveal engine dispatches every syntax
 * node through this list IN ORDER (first construct to claim a node wins);
 * cursor physics resolves entry positions by name via `constructByName`.
 *
 * Adding a construct = writing one module + registering it here
 */

import type { LiveConstruct } from './types';
import { frontmatter } from './frontmatter';
import { callout } from './callout';
import { mermaid } from './mermaid';
import { math } from './math';
import { critic } from './critic';
import { embed } from './embed';
import { caml } from './caml';
import { wikilink } from './wikilink';

export type { LiveConstruct, BuildContext, WikiTitleInfo } from './types';
export { conceal } from './types';

/**
 * dispatch order: block containers first (frontmatter claims the doc-top
 * yaml block; callout claims Blockquote and decides descend-vs-replace),
 * then fences, then the inline constructs
 */
export const CONSTRUCTS: readonly LiveConstruct[] = [
  frontmatter,
  callout,
  mermaid,
  math,
  critic,
  embed,
  caml,
  wikilink,
];

const byName: Map<string, LiveConstruct> = new Map(CONSTRUCTS.map((c) => [c.name, c]));

export function constructByName(name: string): LiveConstruct | undefined {
  return byName.get(name);
}
