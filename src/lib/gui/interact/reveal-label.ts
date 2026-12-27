/** the menu label for showing a path in the OS file manager, in the OS's own words */

/** the label for the webview's OS, read from its user agent */
export function revealLabel(userAgent: string): string {
  if (/Macintosh|Mac OS X/.test(userAgent)) return 'Reveal in Finder';
  if (/Windows/.test(userAgent)) return 'Reveal in File Explorer';
  return 'Open Containing Folder';
}

export const REVEAL_LABEL: string = revealLabel(typeof navigator !== 'undefined' ? navigator.userAgent : '');
