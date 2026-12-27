// Extract the human-visible text from a settings-page .svelte source: element
// text + labeling attributes (placeholder/title/aria-label/label), minus
// code/styles/markup/expressions. Consumed by gen.mjs to build
// the settings filter's full-text index (generated, so it can't rot the way
// hand-curated keyword strings do). Plain .mjs: shared by the node generator
// and the vitest spec.

/** @param {string} source @returns {string} lowercased, whitespace-collapsed text */
export function extractSettingsText(source) {
  let s = source;
  // code + styles + comments are never user-visible
  s = s.replace(/<script[\s\S]*?<\/script>/gi, ' ');
  s = s.replace(/<style[\s\S]*?<\/style>/gi, ' ');
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  // harvest static labeling attributes BEFORE tags are stripped
  const attrText = [];
  const attrRe = /(?:placeholder|title|aria-label|label)\s*=\s*"([^"{]*)"/gi;
  for (let m; (m = attrRe.exec(s)) !== null;) attrText.push(m[1]);
  // svelte expressions + control-flow tags ({#if …} {:else} {/if} {expr}) are
  // code — strip innermost-out until stable so nested/multiline handler braces
  // ({(e) => { … }}) don't leave litter
  let prev;
  do { prev = s; s = s.replace(/\{[^{}]*\}/g, ' '); } while (s !== prev);
  // markup tags out, text stays
  s = s.replace(/<[^>]*>/g, ' ');
  // entities carry no searchable text
  s = s.replace(/&[a-z#0-9]+;/gi, ' ');
  return [s, ...attrText].join(' ')
                         .toLowerCase()
                         .replace(/\s+/g, ' ')
                         .trim();
}
