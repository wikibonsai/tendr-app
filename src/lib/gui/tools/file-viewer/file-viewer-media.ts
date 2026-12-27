/** a displayable media src; when conversion threw, `src` is '' and `reason` carries the error */
export interface MediaSrc {
  src: string;
  reason: string | null;
}

/**
 * resolve a media file path to a displayable src.
 *
 * Wraps Tauri's `convertFileSrc` (injected as `convert` for testability): a
 * valid path becomes an asset-protocol src; an empty path stays ''. When
 * conversion throws, there is no src and `reason` carries the original error
 */
export function getSafeMediaSrc(filePath: string, convert: (p: string) => string): MediaSrc {
  if (!filePath) return { src: '', reason: null };
  try {
    return { src: convert(filePath), reason: null };
  } catch (e: unknown) {
    const message: string = e instanceof Error ? e.message : String(e);
    return { src: '', reason: `could not load '${filePath}': ${message}` };
  }
}
