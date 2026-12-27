/**
 * the preview's mermaid diagrams: the fence rule (markdownit-setup) emits
 * `<pre class="mermaid">source</pre>`, and each run renders every block under the root
 * through the shared pipeline (gui/markdown/mermaid.ts) in the current page theme. A block
 * keeps its source in `data-source` once its svg replaces the text, so a later run (a theme
 * switch) renders it again. A diagram that does not render keeps its source visible
 */
import { renderMermaidSvg } from '$lib/gui/markdown/mermaid';

/** `isStale` ends a run that a newer run replaced, so an older theme's svg never lands last */
export async function renderMermaidBlocks(root: HTMLElement, isStale: () => boolean): Promise<void> {
  for (const block of Array.from(root.querySelectorAll<HTMLElement>('pre.mermaid'))) {
    // an element's textContent is never null (only a document's or doctype's is)
    const source: string = block.dataset.source ?? block.textContent ?? '';
    block.dataset.source = source;
    const svg: string | null = await renderMermaidSvg(source);
    if (isStale()) return;
    if (svg !== null) block.innerHTML = svg;
  }
}
