<script module>
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import { expect, within, waitFor, fn } from 'storybook/test';
  import FileTreeToolbar from '$lib/gui/tools/tree/file/FileTreeToolbar.svelte';
  import { createLogReveal } from '$lib/gui/state/log-reveal';

  const { Story } = defineMeta({
    title: 'Views/tree/file/FileTreeToolbar',
    component: FileTreeToolbar,
    tags: ['autodocs'],
    // no reveal request comes in a story
    args: { logReveal: createLogReveal() },
  });
</script>

<!-- Default (modeless — no nav/edit toggle) -->
<Story
  name="Default"
  args={{
    rootName: 'my-vault',
    rootPath: '/Users/test/my-vault',
    follow: true,
    ontogglefollow: fn(),
    onexpandall: fn(),
    oncollapseall: fn(),
    oncreatefolder: fn(),
    oncreatefile: fn(),
  }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText('my-vault')).toBeTruthy();
    });
  }}
/>

<!-- Button clicks -->
<Story
  name="Button clicks"
  args={{
    rootName: 'test',
    rootPath: '/test',
    follow: true,
    ontogglefollow: fn(),
    onexpandall: fn(),
    oncollapseall: fn(),
    oncreatefolder: fn(),
    oncreatefile: fn(),
  }}
  play={async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await waitFor(async () => {
      const buttons = canvas.getAllByRole('button');
      // buttons: [0]=vault caret, [1]=new file, [2]=new folder, [3]=follow, [4]=collapse, [5]=expand
      await buttons[1].click();
      expect(args.oncreatefile).toHaveBeenCalled();
      await buttons[2].click();
      expect(args.oncreatefolder).toHaveBeenCalled();
      await buttons[3].click();
      expect(args.ontogglefollow).toHaveBeenCalled();
      await buttons[4].click();
      expect(args.oncollapseall).toHaveBeenCalled();
      await buttons[5].click();
      expect(args.onexpandall).toHaveBeenCalled();
    });
  }}
/>
