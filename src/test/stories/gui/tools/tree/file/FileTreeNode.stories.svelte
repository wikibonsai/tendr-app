<script module>
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import { expect, within, userEvent, waitFor, fn } from 'storybook/test';
  import FileTreeNode from '$lib/gui/tools/tree/file/FileTreeNode.svelte';
  import { createFileTreeState } from '$lib/gui/tools/tree/file/state';

  // fresh per-story state instance (rows subscribe to the stores inside `treeState`)
  const makeSt = createFileTreeState;

  const { Story } = defineMeta({
    title: 'Views/FileTreeNode',
    component: FileTreeNode,
    tags: ['autodocs'],
  });
</script>

<!-- rendering -->

<Story
  name="File renders name"
  args={{
    fileNode: { path: '/vault/readme.md', name: 'readme.md', type: 'file' },
    level: 0,
    treeState: makeSt(),
  }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('readme.md')).toBeTruthy();
  }}
/>

<Story
  name="Folder collapsed hides children"
  args={{
    fileNode: {
      path: '/vault/src', name: 'src', type: 'folder', expanded: false,
      children: [{ path: '/vault/src/index.ts', name: 'index.ts', type: 'file' }],
    },
    level: 0,
    treeState: makeSt(),
  }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('src')).toBeTruthy();
    expect(canvas.queryByText('index.ts')).toBeNull();
  }}
/>

<Story
  name="Expanded folder row renders no children"
  args={{
    fileNode: {
      path: '/vault/src', name: 'src', type: 'folder', expanded: true,
      children: [
        { path: '/vault/src/index.ts', name: 'index.ts', type: 'file' },
        { path: '/vault/src/lib', name: 'lib', type: 'folder', expanded: false,
          children: [{ path: '/vault/src/lib/utils.ts', name: 'utils.ts', type: 'file' }],
        },
      ],
    },
    level: 0,
    treeState: makeSt(),
  }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    // the row is flat: FileTree flattens its tree and mounts one row per visible node
    expect(canvas.getByText('src')).toBeTruthy();
    expect(canvas.getByRole('button', { name: 'Collapse' })).toBeTruthy();
    expect(canvas.queryByText('index.ts')).toBeNull();
    expect(canvas.queryByText('lib')).toBeNull();
  }}
/>

<!-- expand / collapse -->

<Story
  name="Click asks the owner to toggle"
  args={{
    fileNode: {
      path: '/vault/src', name: 'src', type: 'folder', expanded: false,
      children: [{ path: '/vault/src/index.ts', name: 'index.ts', type: 'file' }],
    },
    level: 0,
    treeState: makeSt(),
    ontoggle: fn(),
  }}
  play={async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);

    // the owner (FileTree) flips `expanded` on its tree; the row never mutates its own prop
    await userEvent.click(canvas.getByText('src'));
    await waitFor(() => expect(args.ontoggle).toHaveBeenCalledTimes(1));
    expect(canvas.getByRole('button', { name: 'Expand' })).toBeTruthy();
  }}
/>

<!-- styling -->

<Story
  name="Hidden file has reduced opacity"
  args={{
    fileNode: { path: '/vault/.tendr', name: '.tendr', type: 'folder' },
    hidden: true,
    level: 0,
    treeState: makeSt(),
  }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('.tendr')).toBeTruthy();

    const node = canvasElement.querySelector('.node.hidden');
    expect(node).toBeTruthy();
  }}
/>

<Story
  name="Regular file has no hidden class"
  args={{
    fileNode: { path: '/vault/readme.md', name: 'readme.md', type: 'file' },
    level: 0,
    treeState: makeSt(),
  }}
  play={async ({ canvasElement }) => {
    expect(canvasElement.querySelector('.node.hidden')).toBeNull();
  }}
/>

<Story
  name="Indentation matches level"
  args={{
    fileNode: { path: '/vault/deep/file.md', name: 'file.md', type: 'file' },
    level: 0,
    treeState: makeSt(),
  }}
  play={async ({ canvasElement }) => {
    const content = /** @type {HTMLElement | null} */ (canvasElement.querySelector('.node-content'));
    expect(content?.style.paddingLeft).toBe('10px');
  }}
/>

<Story
  name="Indentation at level 3"
  args={{
    fileNode: { path: '/vault/deep/file.md', name: 'file.md', type: 'file' },
    level: 3,
    treeState: makeSt(),
  }}
  play={async ({ canvasElement }) => {
    const content = /** @type {HTMLElement | null} */ (canvasElement.querySelector('.node-content'));
    expect(content?.style.paddingLeft).toBe('58px');
  }}
/>

<!-- folder icon state -->

<Story
  name="Collapsed folder shows folder icon"
  args={{
    fileNode: {
      path: '/vault/src', name: 'src', type: 'folder', expanded: false,
      children: [],
    },
    level: 0,
    treeState: makeSt(),
  }}
  play={async ({ canvasElement }) => {
    // a folder's disclosure chevron is the shared Caret (button.caret > svg)
    const svg = canvasElement.querySelector('.caret svg');
    expect(svg).toBeTruthy();
  }}
/>

<Story
  name="Expanded folder shows open icon"
  args={{
    fileNode: {
      path: '/vault/src', name: 'src', type: 'folder', expanded: true,
      children: [],
    },
    level: 0,
    treeState: makeSt(),
  }}
  play={async ({ canvasElement }) => {
    const svg = canvasElement.querySelector('.caret svg');
    expect(svg).toBeTruthy();
  }}
/>
