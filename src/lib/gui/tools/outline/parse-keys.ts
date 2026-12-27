import { nestByLevel, type HeadingNode } from './nest';

/** file kinds whose outline is keys/sections rather than markdown headings */
export type KeyLang = 'toml' | 'yaml';

/**
 * TOML outline: `[table]` / `[[table]]` headers nested by dotted depth; `key = …` entries as
 * children of their current table (or root, before any table). Comments + blanks skipped
 */
function parseToml(content: string): HeadingNode[] {
  const flat: Array<{ level: number; text: string; line: number }> = [];
  const lines: string[] = content.split('\n');
  let tableDepth: number = 0; // dotted depth of the current table; its keys sit one deeper
  for (let i = 0; i < lines.length; i++) {
    const line: string = lines[i].trim();
    if (line === '' || line.startsWith('#')) continue;
    const tbl: RegExpExecArray | null = /^\[\[?\s*([^\]]+?)\s*\]\]?/.exec(line);
    if (tbl) {
      const path: string[] = tbl[1].split('.').map((s) => s.trim()).filter(Boolean);
      tableDepth = path.length;
      flat.push({ level: path.length, text: path[path.length - 1], line: i });
      continue;
    }
    const kv: RegExpExecArray | null = /^("[^"]*"|'[^']*'|[A-Za-z0-9_.-]+)\s*=/.exec(line);
    if (kv) flat.push({ level: tableDepth + 1, text: kv[1].replace(/^["']|["']$/g, ''), line: i });
  }
  return nestByLevel(flat);
}

/**
 * YAML outline: mapping keys nested by raw indentation (robust to 2- or 4-space). List items
 * (`- …`), scalars, comments, and doc markers are skipped — only `key:` lines become nodes
 */
function parseYaml(content: string): HeadingNode[] {
  const flat: Array<{ level: number; text: string; line: number }> = [];
  const lines: string[] = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw: string = lines[i];
    const line: string = raw.trim();
    if (line === '' || line.startsWith('#') || line === '---' || line === '...') continue;
    const m: RegExpExecArray | null = /^([^:#\s-][^:]*):(?:\s|$)/.exec(line);
    if (!m) continue;
    const indent: number = raw.length - raw.trimStart().length;
    flat.push({ level: indent, text: m[1].trim(), line: i });
  }
  return nestByLevel(flat);
}

/** parse a toml/yaml document into an outline tree of its keys/tables */
export function parseKeys(content: string, lang: KeyLang): HeadingNode[] {
  return lang === 'toml' ? parseToml(content) : parseYaml(content);
}
