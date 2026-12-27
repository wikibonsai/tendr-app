<script module>
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import { expect, userEvent, waitFor, fn } from 'storybook/test';
  import CodeMirrorEditor from '$lib/gui/tools/editor/codemirror/CodeMirrorEditor.svelte';

  const { Story } = defineMeta({
    title: 'Views/CodeMirrorEditor',
    component: CodeMirrorEditor,
    tags: ['autodocs'],
    argTypes: {
      content: { control: 'text' },
      readonly: { control: 'boolean' },
    },
  });
</script>

<Story
  name="Empty editor"
  args={{ content: '', readonly: false }}
  play={async ({ canvasElement }) => {
    // CM6 should mount and render
    await waitFor(() => {
      const cmContent = canvasElement.querySelector('.cm-content');
      expect(cmContent).toBeTruthy();
    });

    // line numbers should be visible
    const gutters = canvasElement.querySelector('.cm-gutters');
    expect(gutters).toBeTruthy();
  }}
/>

<Story
  name="With markdown content"
  args={{
    content: '# Hello World\n\nThis is **bold** and *italic*.\n\n- Item 1\n- Item 2\n\n```js\nconsole.log("hello");\n```',
    readonly: false,
  }}
  play={async ({ canvasElement }) => {
    await waitFor(() => {
      const cmContent = canvasElement.querySelector('.cm-content');
      expect(cmContent).toBeTruthy();
      expect(cmContent?.textContent).toContain('Hello World');
    });
  }}
/>

<Story
  name="Readonly mode"
  args={{
    content: 'This content is read-only.',
    readonly: true,
  }}
  play={async ({ canvasElement }) => {
    await waitFor(() => {
      const cmContent = canvasElement.querySelector('.cm-content');
      expect(cmContent).toBeTruthy();
    });
  }}
/>

<Story
  name="Fires onchange callback"
  args={{
    content: 'Initial content',
    readonly: false,
    onchange: fn(),
  }}
  play={async ({ canvasElement, args }) => {
    await waitFor(() => {
      const cmContent = canvasElement.querySelector('.cm-content');
      expect(cmContent).toBeTruthy();
    });

    // type into the editor
    const cmContent = /** @type {HTMLElement} */ (canvasElement.querySelector('.cm-content'));
    cmContent.focus();
    await userEvent.type(cmContent, ' added text');

    // onchange should have been called
    await waitFor(() => {
      expect(args.onchange).toHaveBeenCalled();
    });
  }}
/>

<Story
  name="WikiBonsai syntax (placeholder)"
  args={{
    content: ': title :: My Note\n: tags  :: topic, example\n\n# My Note\n\nThis links to [[another-note]] and [[yet-another|with alias]].\n\n![[embedded-note]]\n',
    readonly: false,
  }}
  play={async ({ canvasElement }) => {
    await waitFor(() => {
      const cmContent = canvasElement.querySelector('.cm-content');
      expect(cmContent).toBeTruthy();
      expect(cmContent?.textContent).toContain('[[another-note]]');
      expect(cmContent?.textContent).toContain(':: My Note');
    });
  }}
/>

<Story
  name="Large file"
  args={{
    content: Array.from({ length: 500 }, (_, i) => `Line ${i + 1}: Lorem ipsum dolor sit amet.`).join('\n'),
    readonly: false,
  }}
  play={async ({ canvasElement }) => {
    await waitFor(() => {
      const cmContent = canvasElement.querySelector('.cm-content');
      expect(cmContent).toBeTruthy();
    });

    // scrollbar should be present for large content
    const scroller = canvasElement.querySelector('.cm-scroller');
    expect(scroller).toBeTruthy();
  }}
/>
