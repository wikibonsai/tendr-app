/**
 * renderMermaidBlocks: the preview's mermaid blocks render through the shared pipeline on
 * every run, so a run after a theme switch renders each block again from its source
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mermaidMock = vi.hoisted(() => ({
  renderMermaidSvg: vi.fn<(source: string) => Promise<string | null>>(),
}));
vi.mock('$lib/gui/markdown/mermaid', () => mermaidMock);

import { renderMermaidBlocks } from '$lib/gui/tools/editor/preview/mermaid-blocks';

const SOURCE: string = 'graph TD; A-->B';

function previewRoot(): HTMLElement {
  const root: HTMLElement = document.createElement('div');
  root.innerHTML = '<p>intro</p><pre class="mermaid">graph TD; A--&gt;B</pre>';
  return root;
}

function block(root: HTMLElement): HTMLElement {
  return root.querySelector<HTMLElement>('pre.mermaid') as HTMLElement;
}

const notStale = (): boolean => false;

beforeEach(() => {
  mermaidMock.renderMermaidSvg.mockReset();
});

describe('preview/mermaid-blocks: renderMermaidBlocks', () => {

  it('renders each mermaid block from its source', async () => {
    mermaidMock.renderMermaidSvg.mockResolvedValue('<svg data-diagram="light"></svg>');
    const root: HTMLElement = previewRoot();
    await renderMermaidBlocks(root, notStale);
    expect(mermaidMock.renderMermaidSvg).toHaveBeenCalledWith(SOURCE);
    expect(block(root).innerHTML).toBe('<svg data-diagram="light"></svg>');
  });

  it('a later run (a theme switch) renders a rendered block again from its source', async () => {
    mermaidMock.renderMermaidSvg.mockResolvedValueOnce('<svg data-diagram="light"></svg>');
    const root: HTMLElement = previewRoot();
    await renderMermaidBlocks(root, notStale);
    mermaidMock.renderMermaidSvg.mockResolvedValueOnce('<svg data-diagram="dark"></svg>');
    await renderMermaidBlocks(root, notStale);
    expect(mermaidMock.renderMermaidSvg).toHaveBeenNthCalledWith(2, SOURCE);
    expect(block(root).innerHTML).toBe('<svg data-diagram="dark"></svg>');
  });

  it('EDGE: a run a newer one replaced writes nothing', async () => {
    mermaidMock.renderMermaidSvg.mockResolvedValue('<svg data-diagram="old"></svg>');
    const root: HTMLElement = previewRoot();
    await renderMermaidBlocks(root, (): boolean => true);
    expect(block(root).textContent).toBe(SOURCE);
  });

  it('FAILURE: a diagram that does not render keeps its source visible', async () => {
    mermaidMock.renderMermaidSvg.mockResolvedValue(null);
    const root: HTMLElement = previewRoot();
    await renderMermaidBlocks(root, notStale);
    expect(block(root).textContent).toBe(SOURCE);
  });

});
