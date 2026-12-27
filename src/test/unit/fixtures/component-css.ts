/**
 * a component's own styles on the jsdom page, for specs that check what the user sees.
 * vitest serves component css as an empty module; compiling the same file gives the
 * same scoped class hash the mounted component carries
 */
import { compile } from 'svelte/compiler';
import type { CompileResult } from 'svelte/compiler';
import { readSource } from './source';

/** adds the styles of the component at `path` (relative to the project root); returns their remover */
export function addComponentCss(path: string): () => void {
  const result: CompileResult = compile(readSource(path), { filename: path, css: 'external' });
  if (!result.css) throw new Error(`${path} declares no styles`);
  const style: HTMLStyleElement = document.createElement('style');
  style.textContent = result.css.code;
  document.head.appendChild(style);
  return (): void => { style.remove(); };
}
