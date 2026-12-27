<script module>
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import { expect, within, waitFor, userEvent, fn } from 'storybook/test';
  import KnowtreeToolbar from '$lib/gui/tools/tree/know/KnowtreeToolbar.svelte';
  import { createLogReveal } from '$lib/gui/state/log-reveal';

  const { Story } = defineMeta({
    title: 'Views/tree/know/KnowtreeToolbar',
    component: KnowtreeToolbar,
    tags: ['autodocs'],
    // no reveal request comes in a story
    args: { logReveal: createLogReveal() },
  });
</script>

<!-- Default (modeless — no nav/edit toggle) -->
<Story
  name="Default"
  args={{
    rootName: 'i.bonsai',
    follow: true,
    ontogglefollow: fn(),
    onexpandall: fn(),
    oncollapseall: fn(),
    oncreatebranch: fn(),
    oncreateleaf: fn(),
  }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText('i.bonsai')).toBeTruthy();
    });
  }}
/>

<!-- Button clicks -->
<Story
  name="Button clicks"
  args={{
    rootName: 'test-root',
    follow: true,
    ontogglefollow: fn(),
    onexpandall: fn(),
    oncollapseall: fn(),
    oncreatebranch: fn(),
    oncreateleaf: fn(),
  }}
  play={async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await waitFor(async () => {
      const buttons = canvas.getAllByRole('button');
      // buttons (no mode toggle): [0]=leaf, [1]=branch, [2]=follow, [3]=collapse, [4]=expand
      await buttons[0].click();
      expect(args.oncreateleaf).toHaveBeenCalled();
      await buttons[1].click();
      expect(args.oncreatebranch).toHaveBeenCalled();
      await buttons[2].click();
      expect(args.ontogglefollow).toHaveBeenCalled();
      await buttons[3].click();
      expect(args.oncollapseall).toHaveBeenCalled();
      await buttons[4].click();
      expect(args.onexpandall).toHaveBeenCalled();
    });
  }}
/>

<!-- a pending tree build: the loader at the root row's right end -->
<Story
  name="Loader"
  args={{
    rootName: 'i.bonsai',
    follow: true,
    loader: true,
    ontogglefollow: fn(),
    onexpandall: fn(),
    oncollapseall: fn(),
    oncreatebranch: fn(),
    oncreateleaf: fn(),
  }}
  play={async ({ canvasElement }) => {
    await waitFor(() => {
      expect(canvasElement.querySelector('[data-testid="knowtree-loader"]')).toBeTruthy();
    });
  }}
/>

<!-- a failed tree build: the error badge in the loader's spot opens the knowtree log -->
<Story
  name="Build failed"
  args={{
    rootName: 'i.bonsai',
    follow: true,
    error: 'tree: improper indentation found',
    ontogglefollow: fn(),
    onexpandall: fn(),
    oncollapseall: fn(),
    oncreatebranch: fn(),
    oncreateleaf: fn(),
  }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'the knowtree build failed: open the knowtree log' }));
    await waitFor(() => {
      expect(canvas.getByRole('dialog', { name: 'knowtree log' })).toBeTruthy();
      expect(canvas.getByText('tree: improper indentation found')).toBeTruthy();
    });
  }}
/>
