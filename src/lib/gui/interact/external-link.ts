/**
 * plain links in note content leave the app through shell.openExternal, never by
 * navigating the webview. The host decides which links may open; a refusal or an OS
 * failure reaches the user as a toast
 */
import { get } from 'svelte/store';

import { getPlatform, getSettings, getToasts, type SettingsStore } from '$lib/gui/context';
import type { ToastController } from '$lib/gui/interact/toast';
import type { ExternalLinkPolicy, PlatformAdapter, ShellAdapter } from '$lib/system/types';

/**
 * the raw href of the plain link holding `target`, or null for wiki links, in-page
 * `#fragment` links and anything that is not a link
 */
export function externalHref(target: Element): string | null {
  const link: HTMLAnchorElement | null = target.closest('a[href]');
  if (!link || link.matches('a.wiki, [data-wiki-fname]')) return null;
  const href: string = link.getAttribute('href') ?? '';
  return href.startsWith('#') ? null : href;
}

/** open a note's link outside the app; detached, a failure goes to `fail` */
export function openExternalLink(
  shell: ShellAdapter,
  url: string,
  policy: ExternalLinkPolicy,
  fail: (title: string, error: unknown) => void,
): void {
  shell.openExternal(url, policy).catch((error: unknown): void => fail(`Could not open ${url}`, error));
}

export interface ExternalLinks {
  /** open `url` outside the app under the Links setting; detached, a failure toasts */
  open(url: string): void;
  /** send a click on a plain link out through open(); true when the click was one */
  click(event: MouseEvent): boolean;
}

/**
 * the app's one way out for plain links: the host shell, the Links setting, a toast on
 * failure. Call during component init: it reads context
 */
export function useExternalLinks(): ExternalLinks {
  const platform: PlatformAdapter = getPlatform();
  const settings: SettingsStore = getSettings();
  const toasts: ToastController = getToasts();

  function open(url: string): void {
    openExternalLink(platform.shell, url, { httpsOnly: get(settings).webLinks?.httpsOnly === true }, toasts.fail);
  }

  function click(event: MouseEvent): boolean {
    if (!(event.target instanceof Element)) return false;
    const url: string | null = externalHref(event.target);
    if (url === null) return false;
    event.preventDefault();
    open(url);
    return true;
  }

  return { open, click };
}
