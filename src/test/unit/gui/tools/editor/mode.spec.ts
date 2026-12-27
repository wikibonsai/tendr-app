import { describe, it, expect } from 'vitest';
import { resolveEditorMode } from '$lib/gui/tools/editor/util/mode';

describe('resolveEditorMode (the default chain)', () => {

  it('per-tab choice wins over everything', () => {
    expect(resolveEditorMode('preview', 'edit', 'live', true)).toBe('preview');
  });

  it('global broadcast beats the persisted setting', () => {
    expect(resolveEditorMode(undefined, 'edit', 'live', true)).toBe('edit');
  });

  it('persisted editorMode beats the legacy boolean', () => {
    expect(resolveEditorMode(undefined, undefined, 'preview', true)).toBe('preview');
  });

  it('legacy livePreview=false → edit; unset → live', () => {
    expect(resolveEditorMode(undefined, undefined, undefined, false)).toBe('edit');
    expect(resolveEditorMode(undefined, undefined, undefined, undefined)).toBe('live');
  });

});
