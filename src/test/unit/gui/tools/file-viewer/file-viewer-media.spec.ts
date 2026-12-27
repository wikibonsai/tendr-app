import { describe, it, expect, vi } from 'vitest';
import { getSafeMediaSrc, type MediaSrc } from '$lib/gui/tools/file-viewer/file-viewer-media';

describe('getSafeMediaSrc — safe media src resolution', () => {

  it('valid path → the converted src', () => {
    const convert = vi.fn((p: string) => `asset://localhost/${p}`);
    expect(getSafeMediaSrc('/vault/pic.png', convert)).toEqual({ src: 'asset://localhost//vault/pic.png', reason: null });
    expect(convert).toHaveBeenCalledWith('/vault/pic.png');
  });

  it("EDGE: empty path → '' without calling convert", () => {
    const convert = vi.fn((p: string) => `asset://localhost/${p}`);
    expect(getSafeMediaSrc('', convert)).toEqual({ src: '', reason: null });
    expect(convert).not.toHaveBeenCalled();
  });

  it('FAILURE: convert throws → no src and a reason that keeps the original message', () => {
    const convert = vi.fn((): string => {
      throw new Error('no tauri context');
    });
    const result: MediaSrc = getSafeMediaSrc('/vault/pic.png', convert);
    expect(result.src).toBe('');
    expect(result.reason).toContain('/vault/pic.png');
    expect(result.reason).toContain('no tauri context');
  });

});
