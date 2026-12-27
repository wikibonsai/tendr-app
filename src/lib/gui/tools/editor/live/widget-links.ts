/**
 * plain links inside rendered live widgets (embeds, callouts) leave through the host
 * shell like every other link, never by navigating the webview. Wiki links and in-page
 * `#fragment` links are not plain links (see externalHref) and pass through
 */
import { EditorView } from '@codemirror/view';
import type { Extension } from '@codemirror/state';

import { externalHref } from '$lib/gui/interact/external-link';

export function widgetLinks(onLinkClick: (url: string) => void): Extension {
  return EditorView.domEventHandlers({
    click(event: MouseEvent): boolean {
      if (!(event.target instanceof Element) || !event.target.closest('.cm-live-rendered')) return false;
      const url: string | null = externalHref(event.target);
      if (url === null) return false;
      event.preventDefault();
      onLinkClick(url);
      return true;
    },
  });
}
