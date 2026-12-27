<script module>
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import { expect, within, waitFor, userEvent, fn } from 'storybook/test';
  import FileTreeStatus from '$lib/gui/tools/tree/file/FileTreeStatus.svelte';
  import { createLogReveal } from '$lib/gui/state/log-reveal';

  const DUP = { filename: 'dup', uris: ['/vault/a/dup.md', '/vault/b/dup.md'] };
  const IMG = { filename: 'img.png', uris: ['/vault/x/img.png', '/vault/y/img.png'] };

  const { Story } = defineMeta({
    title: 'Views/tree/file/FileTreeStatus',
    component: FileTreeStatus,
    tags: ['autodocs'],
    // no reveal request comes in a story
    args: { logReveal: createLogReveal() },
  });
</script>

<!-- A refused index: the badge counts the files that share a filename; its popover lists each one with its paths, vault-relative -->
<Story
  name="Refused: duplicate filenames"
  args={{ error: 'duplicate filenames: ...', duplicates: [DUP], rootPath: '/vault' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const badge = await canvas.findByRole('button', { name: '2 files share a filename: open the index log' });
    expect(badge.textContent?.trim()).toBe('2');
    await userEvent.click(badge);
    await waitFor(() => {
      expect(canvas.getByRole('dialog', { name: 'index log' })).toBeTruthy();
      expect(canvas.getByText(/links find notes by filename/)).toBeTruthy();
      expect(canvas.getByText('"dup"')).toBeTruthy();
      expect(canvas.getByRole('button', { name: 'a/dup.md' })).toBeTruthy();
      expect(canvas.getByRole('button', { name: 'b/dup.md' })).toBeTruthy();
      expect(canvas.getByText(/rename or delete one of the copies/)).toBeTruthy();
    });
  }}
/>

<!-- Several shared filenames count every file and list in order -->
<Story
  name="Refused: several duplicate filenames"
  args={{ error: 'duplicate filenames: ...', duplicates: [DUP, IMG], rootPath: '/vault' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const badge = await canvas.findByRole('button', { name: '4 files share a filename: open the index log' });
    await userEvent.click(badge);
    await waitFor(() => {
      expect(canvas.getByText('"dup"')).toBeTruthy();
      expect(canvas.getByText('"img.png"')).toBeTruthy();
    });
  }}
/>

<!-- Clicking a path asks the tree to reveal that file; the popover stays open -->
<Story
  name="Refused: a path reveals its file"
  args={{ error: 'duplicate filenames: ...', duplicates: [DUP], rootPath: '/vault', onreveal: fn() }}
  play={async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: /open the index log/ }));
    await userEvent.click(await canvas.findByRole('button', { name: 'b/dup.md' }));
    await waitFor(() => {
      expect(args.onreveal).toHaveBeenCalledWith('/vault/b/dup.md');
      expect(canvas.getByRole('dialog', { name: 'index log' })).toBeTruthy();
    });
  }}
/>

<!-- A failed build: the sigil alone, its own message, no list -->
<Story
  name="Failed build"
  args={{ error: 'scan failed: parse down', duplicates: [], rootPath: '/vault' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const badge = await canvas.findByRole('button', { name: 'the index build failed: open the index log' });
    expect(badge.textContent?.trim()).toBe('');
    await userEvent.click(badge);
    await waitFor(() => {
      expect(canvas.getByText('scan failed: parse down')).toBeTruthy();
      expect(canvas.queryByText(/links find notes by filename/)).toBeNull();
    });
  }}
/>

<!-- A clean index: no badge at all -->
<Story
  name="Clean (no badge)"
  args={{ error: null, duplicates: [], rootPath: '/vault' }}
  play={async ({ canvasElement }) => {
    await waitFor(() => {
      expect(canvasElement.querySelector('[data-testid="index-badge"]')).toBeNull();
    });
  }}
/>
