<script module>
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import { expect, within, waitFor, fn } from 'storybook/test';
  import KnowtreeNode from '$lib/gui/tools/tree/know/KnowtreeNode.svelte';
  import { createKnowtreeState } from '$lib/gui/tools/tree/know/state';

  // mock TreeNode structure
  function makeNodeMap() {
    return new Map([
      ['alpha', { text: 'alpha', ancestors: ['root'], children: ['beta', 'gamma'] }],
      ['beta', { text: 'beta', ancestors: ['root', 'alpha'], children: [] }],
      ['gamma', { text: 'gamma', ancestors: ['root', 'alpha'], children: [] }],
    ]);
  }

  // fresh per-story state instance (rows subscribe to the stores inside `treeState`)
  /** @param {{ collapsed?: string[], selected?: string[] }} [init] */
  function makeSt(init = {}) {
    const treeState = createKnowtreeState({ initialCollapsed: init.collapsed ?? [], hideHover: () => {} });
    if (init.selected?.length) treeState.selected.set(new Set(init.selected));
    return treeState;
  }

  const defaultProps = {
    depth: 0,
    rev: 0,
    nodeMap: makeNodeMap(),
    activeFilename: '',
    getNodeKind: () => 'doc',
    labelOf: (n = '') => n,
    oncellclick: fn(),
    onhandleclick: fn(),
    ondblclick: fn(),
    onhandlepress: fn(),
    oncontextmenu: fn(),
    onrenamecommit: fn(),
    onrenamecancel: fn(),
  };

  const { Story } = defineMeta({
    title: 'Views/tree/know/KnowtreeNode',
    component: KnowtreeNode,
    tags: ['autodocs'],
  });
</script>

<!-- Leaf node -->
<Story
  name="Leaf node"
  args={{ ...defaultProps, name: 'beta', treeState: makeSt() }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText('beta')).toBeTruthy();
    });
  }}
/>

<!-- Branch node with children: the row shows the open caret; the tree view mounts each child as its own row -->
<Story
  name="Branch with children"
  args={{ ...defaultProps, name: 'alpha', treeState: makeSt() }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText('alpha')).toBeTruthy();
      expect(canvas.getByRole('button', { name: 'Collapse' })).toBeTruthy();
      expect(canvas.queryByText('beta')).toBeNull();
    });
  }}
/>

<!-- Collapsed branch -->
<Story
  name="Collapsed branch"
  args={{ ...defaultProps, name: 'alpha', treeState: makeSt({ collapsed: ['alpha'] }) }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText('alpha')).toBeTruthy();
      // children should NOT be visible
      expect(canvas.queryByText('beta')).toBeNull();
      expect(canvas.queryByText('gamma')).toBeNull();
    });
  }}
/>

<!-- Active node -->
<Story
  name="Active node"
  args={{ ...defaultProps, name: 'beta', activeFilename: 'beta', treeState: makeSt() }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText('beta')).toBeTruthy();
    });
  }}
/>

<!-- Selected node — modeless: the ⠿ handle is always present -->
<Story
  name="Selected"
  args={{ ...defaultProps, name: 'beta', treeState: makeSt({ selected: ['beta'] }) }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText('beta')).toBeTruthy();
      // the drag handle is persistent (modeless)
      expect(canvas.getByText('⠿')).toBeTruthy();
    });
  }}
/>

<!-- Zombie node -->
<Story
  name="Zombie node"
  args={{ ...defaultProps, name: 'beta', getNodeKind: () => 'zombie', treeState: makeSt() }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText('beta')).toBeTruthy();
    });
  }}
/>

<!-- Nested depth -->
<Story
  name="Nested depth"
  args={{ ...defaultProps, name: 'beta', depth: 3, treeState: makeSt() }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText('beta')).toBeTruthy();
    });
  }}
/>
