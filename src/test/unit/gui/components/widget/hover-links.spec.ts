/**
 * a plain link in the hover card leaves the app the same way it does from the preview:
 * through shell.openExternal under the Links setting, never by navigating the webview.
 * Wiki links in the card still navigate inside the app
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import { writable, type Writable } from 'svelte/store';

vi.mock('$lib/gui/tools/editor/preview/render', () => ({ renderPreviewHtml: (content: string): string => content }));

import HoverPreview from '$lib/gui/components/widget/HoverPreview.svelte';
import type { PreviewDeps } from '$lib/gui/tools/editor/preview/render';
import { CTX } from '$lib/gui/context';
import type { ExternalLinkPolicy } from '$lib/system/types';

interface Harness {
  openExternal: ReturnType<typeof vi.fn>;
  openByFilename: ReturnType<typeof vi.fn>;
  fail: ReturnType<typeof vi.fn>;
  click: (selector: string) => MouseEvent;
}

let mounted: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (mounted) unmount(mounted);
  mounted = null;
  document.body.innerHTML = '';
});

async function setup(
  content: string,
  httpsOnly: boolean = false,
  openExternal: ReturnType<typeof vi.fn> = vi.fn().mockResolvedValue(undefined),
): Promise<Harness> {
  const openByFilename = vi.fn().mockResolvedValue(undefined);
  const fail = vi.fn();
  const settings: Writable<Settings> = writable({ webLinks: { httpsOnly } } as Settings);
  mounted = mount(HoverPreview, {
    target: document.body,
    props: { visible: true, filename: 'note', content, renderDeps: {} as PreviewDeps },
    context: new Map<string, unknown>([
      [CTX.NAVIGATE, { openByFilename }],
      [CTX.PLATFORM, { shell: { reveal: vi.fn(), openExternal } }],
      [CTX.SETTINGS, settings],
      [CTX.TOASTS, { fail }],
    ]),
  });
  await tick();
  await tick();
  flushSync();
  function click(selector: string): MouseEvent {
    const el: Element | null = document.body.querySelector(`.preview-body ${selector}`);
    expect(el).not.toBeNull();
    const ev: MouseEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
    el!.dispatchEvent(ev);
    return ev;
  }
  return { openExternal, openByFilename, fail, click };
}

const ANY_WEB: ExternalLinkPolicy = { httpsOnly: false };

describe('HoverPreview: plain links leave through the shell', () => {

  it('a web link opens through shell.openExternal and never navigates the webview', async () => {
    const h: Harness = await setup('<p><a id="t" href="https://wikibonsai.io">site</a></p>');
    const ev: MouseEvent = h.click('#t');
    expect(ev.defaultPrevented).toBe(true);
    expect(h.openExternal).toHaveBeenCalledWith('https://wikibonsai.io', ANY_WEB);
  });

  it('EDGE: the https only setting reaches the shell as the policy', async () => {
    const h: Harness = await setup('<p><a id="t" href="http://example.com">site</a></p>', true);
    h.click('#t');
    expect(h.openExternal).toHaveBeenCalledWith('http://example.com', { httpsOnly: true });
  });

  it('EDGE: a click inside the link still opens it', async () => {
    const h: Harness = await setup('<p><a href="https://wikibonsai.io"><strong id="t">site</strong></a></p>');
    h.click('#t');
    expect(h.openExternal).toHaveBeenCalledWith('https://wikibonsai.io', ANY_WEB);
  });

  it('EDGE: an in-page fragment link is not sent to the shell', async () => {
    const h: Harness = await setup('<p><a id="t" href="#heading">jump</a></p>');
    h.click('#t');
    expect(h.openExternal).not.toHaveBeenCalled();
  });

  it('a wiki link navigates inside the app, not through the shell', async () => {
    const h: Harness = await setup('<p><a id="t" class="wiki link" data-wiki-fname="other" href="/other">other</a></p>');
    const ev: MouseEvent = h.click('#t');
    expect(ev.defaultPrevented).toBe(true);
    expect(h.openExternal).not.toHaveBeenCalled();
    expect(h.openByFilename).toHaveBeenCalledWith('other', expect.anything());
  });

  it('FAILURE: a refused link toasts with the original error', async () => {
    const openExternal = vi.fn().mockRejectedValue(new Error('refused to open "file:///etc/passwd"'));
    const h: Harness = await setup('<p><a id="t" href="file:///etc/passwd">x</a></p>', false, openExternal);
    const ev: MouseEvent = h.click('#t');
    expect(ev.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(h.fail).toHaveBeenCalledWith(
      'Could not open file:///etc/passwd',
      expect.objectContaining({ message: 'refused to open "file:///etc/passwd"' }),
    ));
  });

});
