/**
 * the app's own network calls fetch only the transplant starters, and the CSP keeps note content from making
 * them for it. Fonts ship in the bundle. Only images may come from the web (https), for
 * user-supplied urls like book covers. Scripts and connections stay on the app and the
 * Tauri ipc, connect-src adding only the starters repo paths, so a script that slips past
 * DOMPurify cannot send a note anywhere else
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';

const root: string = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const read = (rel: string): string => readFileSync(resolve(root, rel), 'utf8');
const stripHtmlComments = (html: string): string => html.replace(/<!--[\s\S]*?-->/g, '');
const stripCssComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

type Csp = Record<string, string[]>;

interface SecurityConfig {
  csp: Record<string, string> | string | null;
  dangerousDisableAssetCspModification?: boolean | string[];
}

const security: SecurityConfig = (JSON.parse(read('src-tauri/tauri.conf.json')) as { app: { security: SecurityConfig } }).app.security;

function parseCsp(csp: SecurityConfig['csp']): Csp {
  if (csp === null) throw new Error('tauri.conf.json app.security.csp is null: the webview runs with no CSP');
  const entries: [string, string][] = (typeof csp === 'string')
                                    ? csp.split(';').map((d: string): string => d.trim()).filter(Boolean)
                                      .map((d: string): [string, string] => [d.split(/\s+/)[0], d.split(/\s+/).slice(1).join(' ')])
                                    : Object.entries(csp);
  return Object.fromEntries(entries.map(([name, value]: [string, string]): [string, string[]] => [name, value.split(/\s+/).filter(Boolean)]));
}

/** a wildcard, a bare web scheme, or a web host other than Tauri's ipc and asset hosts */
const REMOTE: RegExp = /^(\*.*|https?:|wss?:|wss?:\/\/.+|https?:\/\/(?!(ipc|asset)\.localhost$).+)$/;
const ASSET: string[] = ['asset:', 'http://asset.localhost'];

/**
 * whether one connect-src source expression admits a url: a keyword ('self') names the app's
 * own origin and never a web host, a scheme source (ipc:) matches by scheme, and a host source
 * matches scheme + host, its path a prefix when it ends in '/' and exact otherwise
 */
function sourceAdmits(source: string, url: URL): boolean {
  if (source.startsWith("'")) return false;
  if (/^[a-z][a-z0-9+.-]*:$/i.test(source)) return source === url.protocol;
  const src: URL = new URL(source);
  if (src.protocol !== url.protocol || src.host !== url.host) return false;
  if (!source.slice(src.origin.length)) return true;
  return src.pathname.endsWith('/')
       ? url.pathname.startsWith(src.pathname)
       : url.pathname === src.pathname;
}

describe('app shell: no remote loads at launch', () => {

  it('app.html links and scripts nothing from the web', () => {
    const html: string = stripHtmlComments(read('src/app.html'));
    expect(html).not.toMatch(/(href|src)\s*=\s*["']?(https?:)?\/\//i);
  });

  it('the app stylesheets import and reference nothing from the web', () => {
    for (const rel of ['src/lib/gui/styles/base.css', 'src/lib/gui/styles/fonts/open-sans.css', 'src/lib/gui/styles/app.css']) {
      expect(stripCssComments(read(rel)), rel).not.toMatch(/(url\(\s*["']?|@import\s+["'])(https?:)?\/\//i);
    }
  });

  it('base.css pulls in the bundled Open Sans', () => {
    expect(stripCssComments(read('src/lib/gui/styles/base.css'))).toMatch(/^\s*@import\s+['"]\.\/fonts\/open-sans\.css['"];/);
  });

  it('Open Sans ships at the weights the app uses (400, 600), latin and latin-ext, with its license', () => {
    const css: string = stripCssComments(read('src/lib/gui/styles/fonts/open-sans.css'));
    const faces: string[] = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m: RegExpMatchArray): string => m[1]);
    const weights: string[] = faces.map((f: string): string => /font-weight:\s*(\d+)/.exec(f)?.[1] ?? '').sort();
    expect(weights).toEqual(['400', '400', '600', '600']);
    for (const face of faces) {
      expect(face).toMatch(/font-family:\s*'Open Sans'/);
      expect(face).toMatch(/unicode-range:/);
      const src: string = /url\(\s*["']?\.\/([^"')]+)/.exec(face)?.[1] ?? '';
      expect(existsSync(resolve(root, 'src/lib/gui/styles/fonts', src)), `missing font file ${src}`).toBe(true);
    }
    expect(read('src/lib/gui/styles/fonts/OFL.txt')).toMatch(/SIL Open Font License/);
  });

});

describe('tauri.conf.json: the CSP', () => {

  it('FAILURE: a null CSP is refused, naming the setting', () => {
    expect(() => parseCsp(null)).toThrow(/app\.security\.csp is null/);
  });

  const csp: Csp = parseCsp(security.csp);

  it('defaults to the app itself', () => {
    expect(csp['default-src']).toEqual(["'self'"]);
  });

  it('runs only the app\'s own scripts: no inline, no eval, nothing remote', () => {
    expect(csp['script-src']).toEqual(["'self'"]);
    expect(csp['worker-src']).toEqual(["'self'"]);
    expect(csp['object-src']).toEqual(["'none'"]);
  });

  it('connects only to the app, the Tauri ipc and the starters repo paths, so nothing else can leave', () => {
    expect([...csp['connect-src']].sort()).toEqual([
      "'self'",
      'http://ipc.localhost',
      'ipc:',
      'https://api.github.com/repos/wikibonsai/transplant-starters/',
      'https://raw.githubusercontent.com/wikibonsai/transplant-starters/',
    ].sort());
  });

  // vault creation fetches the starters from the webview, so connect-src decides whether the live list reaches the user
  const admitted = (url: string): string[] => csp['connect-src'].filter((s: string): boolean => sourceAdmits(s, new URL(url)));

  it('admits the registry fetch, so vault creation lists the live starters', () => {
    expect(admitted('https://raw.githubusercontent.com/wikibonsai/transplant-starters/main/registry.toml'))
      .toEqual(['https://raw.githubusercontent.com/wikibonsai/transplant-starters/']);
  });

  it('admits each starter file fetch, so a live starter downloads', () => {
    expect(admitted('https://raw.githubusercontent.com/wikibonsai/transplant-starters/main/minima/README.md'))
      .toEqual(['https://raw.githubusercontent.com/wikibonsai/transplant-starters/']);
  });

  it('admits the starter tree listing, so a live starter knows its files', () => {
    expect(admitted('https://api.github.com/repos/wikibonsai/transplant-starters/git/trees/main?recursive=1'))
      .toEqual(['https://api.github.com/repos/wikibonsai/transplant-starters/']);
  });

  it('admits nothing else on the web: a sibling repo, the rest of github, and plain http stay refused', () => {
    expect(admitted('https://raw.githubusercontent.com/wikibonsai/tendr/main/README.md')).toEqual([]);
    expect(admitted('https://api.github.com/repos/wikibonsai/tendr/git/trees/main')).toEqual([]);
    expect(admitted('https://github.com/wikibonsai/transplant-starters')).toEqual([]);
    expect(admitted('http://raw.githubusercontent.com/wikibonsai/transplant-starters/main/registry.toml')).toEqual([]);
  });

  it('FAILURE: the app itself and the Tauri ipc admit no web url', () => {
    const registry: URL = new URL('https://raw.githubusercontent.com/wikibonsai/transplant-starters/main/registry.toml');
    expect(sourceAdmits("'self'", registry)).toBe(false);
    expect(sourceAdmits('ipc:', registry)).toBe(false);
    expect(sourceAdmits('http://ipc.localhost', registry)).toBe(false);
  });

  it('loads fonts only from the bundle', () => {
    expect(csp['font-src']).toEqual(["'self'"]);
  });

  it('allows images from the web over https only, plus vault files and inline svg', () => {
    expect([...csp['img-src']].sort()).toEqual(["'self'", 'data:', 'https:', ...ASSET].sort());
  });

  it('plays media and frames pdfs only from the app and the vault', () => {
    expect([...csp['media-src']].sort()).toEqual(["'self'", ...ASSET].sort());
    expect([...csp['frame-src']].sort()).toEqual(["'self'", ...ASSET].sort());
  });

  it('pins base urls and forms: no <base> rewrite, no form posts', () => {
    expect(csp['base-uri']).toEqual(["'self'"]);
    expect(csp['form-action']).toEqual(["'none'"]);
  });

  it('beyond img-src, the only remote sources are the starters repo paths on connect-src', () => {
    const remote: string[] = Object.entries(csp)
      .filter(([name]: [string, string[]]): boolean => name !== 'img-src')
      .flatMap(([name, sources]: [string, string[]]): string[] => sources.filter((s: string): boolean => REMOTE.test(s)).map((s: string): string => `${name} ${s}`));
    expect(remote.sort()).toEqual([
      'connect-src https://api.github.com/repos/wikibonsai/transplant-starters/',
      'connect-src https://raw.githubusercontent.com/wikibonsai/transplant-starters/',
    ].sort());
  });

  // codemirror, mermaid and svelte transitions inject <style> at runtime without a nonce.
  // Tauri adds hashes to style-src, which would void 'unsafe-inline', so style-src alone
  // opts out; script-src keeps Tauri's hashes for the boot scripts.
  it('allows inline styles, and keeps Tauri\'s script hashes', () => {
    expect([...csp['style-src']].sort()).toEqual(["'self'", "'unsafe-inline'"].sort());
    expect(security.dangerousDisableAssetCspModification).toEqual(['style-src']);
  });

});
