import type { Pathname } from '$app/types';

// urls

////
// app info
export const APP_NAME           : string = 'tendr-app';
/**
 * package.json is the version source (vite define; declared in app.d.ts);
 * fallback covers non-vite contexts (e.g. node scripts importing const.ts)
 */
export const APP_VERSION        : string = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';
////
// config
export const CONFIG_DIR         : string = '.tendr';
////
// local routes
export const ROUTE_ROOT          : Pathname = '/';
export const ROUTE_VAULT         : Pathname = '/vaults';
export const ROUTE_ZEN           : Pathname = '/zen';
////
// external urls
/** site (the front door; see AbtModal) */
export const URL_SITE_WIKIBONSAI : string = 'https://wikibonsai.io';
export const URL_DOCS_WIKIBONSAI : string = 'https://wikibonsai.io/docs';
// apps
// export const URL_TENDR_CLI       : string = 'https://www.npmjs.com/package/tendr-cli';
// export const URL_VSCODE_PLUGIN   : string = 'https://marketplace.visualstudio.com/items?itemName=manunamz.vscode-tendr';
// // docs
// export const URL_DOCS_CITE       : string = 'https://github.com/wikibonsai/wikibonsai/tree/main/_content/lore/CITE.md';
// export const URL_DOCS_DESIGN     : string = 'https://github.com/wikibonsai/wikibonsai/tree/main/_content/lore/DESIGN.md';
// export const URL_DOCS_PHILOSOPHY : string = 'https://github.com/wikibonsai/wikibonsai/tree/main/_content/lore/PHILOSOPHY.md';
// export const URL_DOCS_USE        : string = 'https://github.com/wikibonsai/wikibonsai/tree/main/_content/lore/USE.md';

// // repos
export const URL_REPO_WIKIBONSAI : string = 'https://github.com/wikibonsai/wikibonsai';
export const URL_REPO_TRANSPLANT_STARTERS: string = 'https://github.com/wikibonsai/transplant-starters';
// export const URL_REPO_VSCODE     : string = 'https://github.com/wikibonsai/vscode-wikibonsai';
// export const URL_REPO_TENDR      : string = 'https://github.com/wikibonsai/tendr-cli';
// export const URL_REPO_ASTRO      : string = 'https://github.com/wikibonsai/astro-wikibonsai';
// export const URL_REPO_ELEVENTY   : string = 'https://github.com/wikibonsai/eleventy-wikibonsai';
// export const URL_REPO_JEKYLL     : string = 'https://github.com/wikibonsai/jekyll-wikibonsai';
// // social
// export const URL_SOCIAL_GITHUB   : string = 'https://github.com/wikibonsai/';
// export const URL_SOCIAL_SUBSTACK : string = 'https://wibomd.substack.com/';
// export const URL_SOCIAL_X        : string = 'https://x.com/wibomd/';
// // ssg
// export const URL_SSG_ASTRO       : string = 'https://astro-bloomz.netlify.app';
// export const URL_SSG_ELEVENTY    : string = 'https://eleventy-bloomz.netlify.app';
// export const URL_SSG_JEKYLL      : string = 'https://jekyll-bloomz.netlify.app';
// export const URL_SSG_JEKYLL_PLUS : string = 'https://jekyll-garden.netlify.app';
// refs
// export const URL_REF_MAPPLE      : string = 'https://github.com/MaggieAppleton/digital-gardeners';
// export const URL_REF_MARKDOWN    : string = 'https://www.markdownguide.org/basic-syntax/';
// export const URL_REF_MARKMAP     : string = 'https://markmap.js.org/';
// export const URL_REF_WAITBUTWHY  : string = 'https://waitbutwhy.com/2017/04/neuralink.html';
// export const URL_REF_R_MUSK_TREE : string = 'https://www.reddit.com/r/IAmA/comments/2rgsan/comment/cnfre0a/?utm_source=share&utm_medium=web2x&context=3&rdt=50009';
