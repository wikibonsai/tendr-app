<script module>
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import { expect, within, userEvent, waitFor, fn } from 'storybook/test';
  // Note: keyboard events on <input> inside nested Svelte components
  // can't be triggered programmatically in Storybook play functions.
  // Create/rename/cancel keyboard flows need Playwright e2e tests.
  import { createMockPlatform } from '../../../../../unit/host/mock';
  import FileTree from '$lib/gui/tools/tree/file/FileTree.svelte';
  import { REVEAL_LABEL } from '$lib/gui/interact/reveal-label';

  const mockFiles = [
    { path: '/vault', content: '', isFolder: true },
    { path: '/vault/docs', content: '', isFolder: true },
    { path: '/vault/docs/readme.md', content: '# Readme\n\nWelcome to the vault.', isFolder: false },
    { path: '/vault/docs/changelog.md', content: '# Changelog\n\n## v0.1\n- Initial release', isFolder: false },
    { path: '/vault/src', content: '', isFolder: true },
    { path: '/vault/src/index.ts', content: 'export default {};', isFolder: false },
    { path: '/vault/src/lib', content: '', isFolder: true },
    { path: '/vault/src/lib/utils.ts', content: 'export function hello() {}', isFolder: false },
    { path: '/vault/.gitignore', content: 'node_modules\ndist', isFolder: false },
    { path: '/vault/.DS_Store', content: '', isFolder: false },
    { path: '/vault/package.json', content: '{"name": "test"}', isFolder: false },
    { path: '/vault/notes', content: '', isFolder: true },
    { path: '/vault/notes/ideas.md', content: '# Ideas\n\nSome ideas here.', isFolder: false },
    { path: '/vault/notes/todo.md', content: '# Todo\n\n- [ ] First task', isFolder: false },
  ];

  const mockPlatform = createMockPlatform(mockFiles);

  // the tree handles keys at the window level, gated to the pane that holds focus
  // (tree-keyboard.ts paneOwnsKeyboard): focus the wrapper, then let the key bubble up
  /**
   * @param {Element | null} element
   * @param {string} key
   */
  function pressKey(element, key) {
    if (!(element instanceof HTMLElement)) throw new Error(`pressKey: no element to press ${key} on`);
    element.focus();
    element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  }

  const { Story } = defineMeta({
    title: 'Views/FileTree',
    component: FileTree,
    tags: ['autodocs'],
    // the app context (.storybook/preview.ts) runs over this mock host with /vault open
    parameters: { platform: mockPlatform, vaultPath: '/vault' },
    argTypes: {
      rootPath: { control: 'text' },
      showHiddenFiles: { control: 'boolean' },
      activeFilePath: { control: 'text' },
    },
  });
</script>

<!-- rendering -->

<Story
  name="Renders tree"
  args={{ rootPath: '/vault', showHiddenFiles: false, activeFilePath: '' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => {
      expect(canvas.getByText('docs')).toBeTruthy();
      expect(canvas.getByText('src')).toBeTruthy();
      expect(canvas.getByText('notes')).toBeTruthy();
      expect(canvas.getByText('package.json')).toBeTruthy();
    });

    // folders sort before files
    const names = Array.from(canvasElement.querySelectorAll('.name')).map(el => el.textContent);
    const docsIdx = names.indexOf('docs');
    const pkgIdx = names.indexOf('package.json');
    expect(docsIdx).toBeLessThan(pkgIdx);
  }}
/>

<Story
  name="Hides dotfiles by default"
  args={{ rootPath: '/vault', showHiddenFiles: false, activeFilePath: '' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => {
      expect(canvas.getByText('package.json')).toBeTruthy();
    });

    expect(canvas.queryByText('.gitignore')).toBeNull();
    expect(canvas.queryByText('.DS_Store')).toBeNull();
  }}
/>

<Story
  name="Shows dotfiles when enabled"
  args={{ rootPath: '/vault', showHiddenFiles: true, activeFilePath: '' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => {
      expect(canvas.getByText('.gitignore')).toBeTruthy();
      expect(canvas.getByText('.DS_Store')).toBeTruthy();
    });

    const excludedNodes = canvasElement.querySelectorAll('.node.excluded');
    expect(excludedNodes.length).toBeGreaterThan(0);
  }}
/>

<!-- expand / collapse -->

<Story
  name="Expand and collapse folder"
  args={{ rootPath: '/vault', showHiddenFiles: false, activeFilePath: '' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => expect(canvas.getByText('docs')).toBeTruthy());

    expect(canvas.queryByText('readme.md')).toBeNull();

    await userEvent.click(canvas.getByText('docs'));
    await waitFor(() => {
      expect(canvas.getByText('readme.md')).toBeTruthy();
      expect(canvas.getByText('changelog.md')).toBeTruthy();
    });

    await userEvent.click(canvas.getByText('docs'));
    await waitFor(() => {
      expect(canvas.queryByText('readme.md')).toBeNull();
      expect(canvas.queryByText('changelog.md')).toBeNull();
    });
  }}
/>

<Story
  name="Nested expand"
  args={{ rootPath: '/vault', showHiddenFiles: false, activeFilePath: '' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => expect(canvas.getByText('src')).toBeTruthy());

    await userEvent.click(canvas.getByText('src'));
    await waitFor(() => {
      expect(canvas.getByText('lib')).toBeTruthy();
      expect(canvas.getByText('index.ts')).toBeTruthy();
    });

    expect(canvas.queryByText('utils.ts')).toBeNull();

    await userEvent.click(canvas.getByText('lib'));
    await waitFor(() => expect(canvas.getByText('utils.ts')).toBeTruthy());
  }}
/>

<!-- file open -->

<Story
  name="Click file dispatches open"
  args={{
    rootPath: '/vault',
    showHiddenFiles: false,
    activeFilePath: '',
    onopen: fn(),
  }}
  play={async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);

    await waitFor(() => expect(canvas.getByText('docs')).toBeTruthy());
    await userEvent.click(canvas.getByText('docs'));

    await waitFor(() => expect(canvas.getByText('readme.md')).toBeTruthy());
    await userEvent.click(canvas.getByText('readme.md'));

    await waitFor(() => {
      expect(args.onopen).toHaveBeenCalledWith(
        expect.objectContaining({
          path: '/vault/docs/readme.md',
          name: 'readme.md',
          content: '# Readme\n\nWelcome to the vault.',
        })
      );
    });
  }}
/>

<!-- context menu -->

<Story
  name="Context menu on folder"
  args={{ rootPath: '/vault', showHiddenFiles: false, activeFilePath: '' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => expect(canvas.getByText('docs')).toBeTruthy());

    await userEvent.pointer({ target: canvas.getByText('docs'), keys: '[MouseRight]' });

    await waitFor(() => {
      expect(canvas.getByText('New File')).toBeTruthy();
      expect(canvas.getByText('New Folder')).toBeTruthy();
      expect(canvas.getByText('Rename')).toBeTruthy();
      expect(canvas.getByText('Delete')).toBeTruthy();
      expect(canvas.getByText(REVEAL_LABEL)).toBeTruthy();
    });
  }}
/>

<Story
  name="Context menu on file"
  args={{ rootPath: '/vault', showHiddenFiles: false, activeFilePath: '' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => expect(canvas.getByText('docs')).toBeTruthy());
    await userEvent.click(canvas.getByText('docs'));

    await waitFor(() => expect(canvas.getByText('readme.md')).toBeTruthy());

    await userEvent.pointer({ target: canvas.getByText('readme.md'), keys: '[MouseRight]' });

    await waitFor(() => {
      expect(canvas.getByText('Rename')).toBeTruthy();
      expect(canvas.getByText('Delete')).toBeTruthy();
      expect(canvas.getByText(REVEAL_LABEL)).toBeTruthy();
    });
    expect(canvas.queryByText('New File')).toBeNull();
    expect(canvas.queryByText('New Folder')).toBeNull();
  }}
/>

<Story
  name="Context menu on empty space"
  args={{ rootPath: '/vault', showHiddenFiles: false, activeFilePath: '' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => expect(canvas.getByText('docs')).toBeTruthy());

    const container = /** @type {Element} */ (canvasElement.querySelector('.file-tree-container'));
    await userEvent.pointer({ target: container, keys: '[MouseRight]' });

    await waitFor(() => {
      expect(canvas.getByText('New File')).toBeTruthy();
      expect(canvas.getByText('New Folder')).toBeTruthy();
    });
  }}
/>

<!-- keyboard nav (pressKey focuses the wrapper so the pane owns the keys) -->

<Story
  name="Keyboard: arrow down navigates"
  args={{ rootPath: '/vault', showHiddenFiles: false, activeFilePath: '' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => expect(canvas.getByText('docs')).toBeTruthy());

    const wrapper = canvasElement.querySelector('.file-tree-wrapper');

    pressKey(wrapper, 'ArrowDown');

    await waitFor(() => {
      const focused = canvasElement.querySelector('.node.focused');
      expect(focused).toBeTruthy();
    });

    pressKey(wrapper, 'ArrowDown');

    const focusedNodes = canvasElement.querySelectorAll('.node.focused');
    expect(focusedNodes.length).toBe(1);
  }}
/>

<Story
  name="Keyboard: arrow right expands folder"
  args={{ rootPath: '/vault', showHiddenFiles: false, activeFilePath: '' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => expect(canvas.getByText('docs')).toBeTruthy());

    const wrapper = canvasElement.querySelector('.file-tree-wrapper');

    pressKey(wrapper, 'ArrowDown');
    expect(canvas.queryByText('readme.md')).toBeNull();

    pressKey(wrapper, 'ArrowRight');

    await waitFor(() => {
      expect(canvas.getByText('readme.md')).toBeTruthy();
    });
  }}
/>

<Story
  name="Keyboard: arrow left collapses folder"
  args={{ rootPath: '/vault', showHiddenFiles: false, activeFilePath: '' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => expect(canvas.getByText('docs')).toBeTruthy());

    const wrapper = canvasElement.querySelector('.file-tree-wrapper');

    pressKey(wrapper, 'ArrowDown');
    pressKey(wrapper, 'ArrowRight');

    await waitFor(() => expect(canvas.getByText('readme.md')).toBeTruthy());

    pressKey(wrapper, 'ArrowLeft');

    await waitFor(() => {
      expect(canvas.queryByText('readme.md')).toBeNull();
    });
  }}
/>

<Story
  name="Keyboard: arrow left on file goes to parent"
  args={{ rootPath: '/vault', showHiddenFiles: false, activeFilePath: '' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => expect(canvas.getByText('docs')).toBeTruthy());

    const wrapper = canvasElement.querySelector('.file-tree-wrapper');

    pressKey(wrapper, 'ArrowDown');
    pressKey(wrapper, 'ArrowRight');
    await waitFor(() => expect(canvas.getByText('readme.md')).toBeTruthy());

    pressKey(wrapper, 'ArrowDown');
    pressKey(wrapper, 'ArrowLeft');

    await waitFor(() => {
      const focused = canvasElement.querySelector('.node.focused .name');
      expect(focused?.textContent).toBe('docs');
    });
  }}
/>

<Story
  name="Keyboard: arrow keys expand/collapse a folder"
  args={{ rootPath: '/vault', showHiddenFiles: false, activeFilePath: '' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => expect(canvas.getByText('docs')).toBeTruthy());

    const wrapper = canvasElement.querySelector('.file-tree-wrapper');

    pressKey(wrapper, 'ArrowDown');   // focus the docs folder
    pressKey(wrapper, 'ArrowRight');  // expand

    await waitFor(() => expect(canvas.getByText('readme.md')).toBeTruthy());

    pressKey(wrapper, 'ArrowLeft');   // collapse

    await waitFor(() => expect(canvas.queryByText('readme.md')).toBeNull());
  }}
/>

<Story
  name="Keyboard: enter renames the focused item"
  args={{ rootPath: '/vault', showHiddenFiles: false, activeFilePath: '' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => expect(canvas.getByText('docs')).toBeTruthy());

    const wrapper = canvasElement.querySelector('.file-tree-wrapper');

    pressKey(wrapper, 'ArrowDown');   // focus docs
    pressKey(wrapper, 'ArrowRight');  // expand
    await waitFor(() => expect(canvas.getByText('changelog.md')).toBeTruthy());

    pressKey(wrapper, 'ArrowDown');   // focus first child (changelog.md, alphabetical)
    pressKey(wrapper, 'Enter');       // → rename mode: an inline input appears

    await waitFor(() => expect(canvasElement.querySelector('input')).toBeTruthy());
  }}
/>

<!-- create -->

<Story
  name="New File shows inline input"
  args={{ rootPath: '/vault', showHiddenFiles: false, activeFilePath: '' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => expect(canvas.getByText('docs')).toBeTruthy());

    // right-click docs folder
    await userEvent.pointer({ target: canvas.getByText('docs'), keys: '[MouseRight]' });

    await waitFor(() => expect(canvas.getByText('New File')).toBeTruthy());
    await userEvent.click(canvas.getByText('New File'));

    await waitFor(() => {
      const input = canvasElement.querySelector('input[type="text"]');
      expect(input).toBeTruthy();
    });
  }}
/>

<Story
  name="New Folder shows inline input"
  args={{ rootPath: '/vault', showHiddenFiles: false, activeFilePath: '' }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => expect(canvas.getByText('docs')).toBeTruthy());

    await userEvent.pointer({ target: canvas.getByText('docs'), keys: '[MouseRight]' });

    await waitFor(() => expect(canvas.getByText('New Folder')).toBeTruthy());
    await userEvent.click(canvas.getByText('New Folder'));

    await waitFor(() => {
      const input = canvasElement.querySelector('input[type="text"]');
      expect(input).toBeTruthy();
    });
  }}
/>

<!-- Note: Enter/Escape on inline inputs can't be tested in Storybook play functions
     due to Svelte 5 component boundary limitations. These flows need Playwright e2e tests:
     - Confirm create file/folder (Enter)
     - Cancel create (Escape)
     - Rename confirm/cancel
-->

<!-- empty -->

<Story
  name="Empty vault"
  args={{ rootPath: '/empty', showHiddenFiles: false, activeFilePath: '' }}
/>
