/**
 * guards the editor's content-sync decision — the logic that pushes a replaced
 * `content` prop into the live CodeMirror view when a tab is reused in place
 * (navstack back/forward, wikilink-follow-replace). A `!mounted` guard ahead of
 * the `content` read would leave the driving `$effect` dead, freezing editor content
 * on replace while the tab title + ancestor/children banners (which read `$documents`
 * directly) still update: a visible tab/content de-sync
 */
import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { history, undoDepth } from '@codemirror/commands';
import { planContentSync, minimalReplaceChange, planSyncAction } from '$lib/gui/tools/editor/codemirror/content-sync';

describe('planContentSync', () => {

  it('does not sync when incoming content equals the current doc (no clobber)', () => {
    const plan = planContentSync('same', 'same', 'a.md', 'a.md');
    expect(plan.sync).toBe(false);
    expect(plan.navigation).toBe(false);
  });

  it('syncs when the incoming content differs (replace-in-place)', () => {
    // same file, new content (e.g. external edit synced in) → sync, not a nav
    const plan = planContentSync('new text', 'old text', 'a.md', 'a.md');
    expect(plan.sync).toBe(true);
    expect(plan.navigation).toBe(false);
  });

  it('flags navigation when the filename changes (→ scroll to top)', () => {
    // navstack / wikilink-follow into the current tab: different file + content
    const plan = planContentSync('b content', 'a content', 'b.md', 'a.md');
    expect(plan.sync).toBe(true);
    expect(plan.navigation).toBe(true);
  });

  it('treats an empty incoming doc as a real change (clearing content)', () => {
    const plan = planContentSync('', 'had text', 'a.md', 'a.md');
    expect(plan.sync).toBe(true);
  });

  it('is a no-op for two empty strings (fresh/empty tab, unchanged)', () => {
    const plan = planContentSync('', '', 'a.md', 'a.md');
    expect(plan.sync).toBe(false);
  });

});

describe('planSyncAction', () => {

  const buildExts = () => history();

  it('no sync → no action', () => {
    expect(planSyncAction({ sync: false, navigation: false }, 'x', buildExts)).toEqual({ kind: 'none' });
  });

  it('same-file change → replace in place (keeps the view history)', () => {
    expect(planSyncAction({ sync: true, navigation: false }, 'new', buildExts)).toEqual({ kind: 'replace' });
  });

  it('navigation → a fresh state whose undo history is EMPTY (the Cmd+Z-restores-old-file bug)', () => {
    // a "previous file" state that HAS undo history (an edit was made in it)
    let prev = EditorState.create({ doc: 'old content', extensions: [history()] });
    prev = prev.update({ changes: { from: 0, insert: 'X' } }).state; // an undoable edit
    expect(undoDepth(prev)).toBeGreaterThan(0);

    const action = planSyncAction({ sync: true, navigation: true }, 'new file content', buildExts);
    expect(action.kind).toBe('reset');
    if (action.kind === 'reset') {
      expect(action.state.doc.toString()).toBe('new file content');
      // the reset state carries NO history → Cmd+Z can't restore the previous file
      expect(undoDepth(action.state)).toBe(0);
    }
  });

});

describe('minimalReplaceChange', () => {

  it('identical docs -> null (no dispatch)', () => {
    expect(minimalReplaceChange('same', 'same')).toBeNull();
  });

  it('replaces only the changed middle', () => {
    expect(minimalReplaceChange('a OLD z', 'a NEW z'))
      .toEqual({ from: 2, to: 5, insert: 'NEW' });
  });

  it('insertion touches nothing else', () => {
    expect(minimalReplaceChange('ab', 'aXb'))
      .toEqual({ from: 1, to: 1, insert: 'X' });
  });

  it('deletion touches nothing else', () => {
    expect(minimalReplaceChange('aXb', 'ab'))
      .toEqual({ from: 1, to: 2, insert: '' });
  });

  it('change at the very start / very end', () => {
    expect(minimalReplaceChange('X tail', 'Y tail'))
      .toEqual({ from: 0, to: 1, insert: 'Y' });
    expect(minimalReplaceChange('head X', 'head Y'))
      .toEqual({ from: 5, to: 6, insert: 'Y' });
  });

  it('prefix/suffix overlap does not double-count (aaa -> aa)', () => {
    const c = minimalReplaceChange('aaa', 'aa');
    expect(c).not.toBeNull();
    // applying the change must reproduce the new doc
    const applied = 'aaa'.slice(0, c!.from) + c!.insert + 'aaa'.slice(c!.to);
    expect(applied).toBe('aa');
  });

  it('a frontmatter-only rewrite leaves the body span untouched', () => {
    const body = '\n\nlong body text that the viewport is scrolled into\n';
    const c = minimalReplaceChange(': title :: old' + body, ': title :: new' + body);
    expect(c).toEqual({ from: 11, to: 14, insert: 'new' });
  });

});
