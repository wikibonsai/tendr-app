<script module>
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import { expect, within, waitFor } from 'storybook/test';
  import HoverPreview from '$lib/gui/components/widget/HoverPreview.svelte';

  const { Story } = defineMeta({
    title: 'Widgets/HoverPreview',
    component: HoverPreview,
    tags: ['autodocs'],
  });
</script>

<!-- Default: visible with ancestors, content, and children -->
<Story
  name="Full preview"
  args={{
    visible: true,
    x: 50,
    y: 50,
    filename: 'analytic-reading',
    content: '# Analytic Reading\n\nAnalytic reading is a methodical approach to understanding a text.\n\n## Steps\n\n1. Skim the structure\n2. Identify key arguments\n3. Evaluate evidence\n\n> "Reading is a complex activity" — Adler',
    ancestors: ['i.bonsai', 'reading', 'how-to-read'],
    children: ['inspectional-reading', 'syntopical-reading', 'critical-evaluation'],
  }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      // ancestors should be visible with > separators
      expect(canvas.getByText('i.bonsai')).toBeTruthy();
      expect(canvas.getByText('reading')).toBeTruthy();
      expect(canvas.getByText('analytic-reading')).toBeTruthy();
      // children should be visible
      expect(canvas.getByText('inspectional-reading')).toBeTruthy();
      expect(canvas.getByText('syntopical-reading')).toBeTruthy();
    });
  }}
/>

<!-- No ancestors or children -->
<Story
  name="No tree context"
  args={{
    visible: true,
    x: 50,
    y: 50,
    filename: 'orphaned-note',
    content: '# Orphaned Note\n\nThis note has no tree position.',
    ancestors: [],
    children: [],
  }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      // filename should still show
      expect(canvas.getByText('orphaned-note')).toBeTruthy();
      // no children section rendered
      expect(canvas.queryByText('•')).toBeNull();
    });
  }}
/>

<!-- Empty content -->
<Story
  name="Empty content"
  args={{
    visible: true,
    x: 50,
    y: 50,
    filename: 'empty-note',
    content: '',
    ancestors: ['i.bonsai'],
    children: [],
  }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText('No content')).toBeTruthy();
    });
  }}
/>

<!-- Hidden state -->
<Story
  name="Hidden"
  args={{
    visible: false,
    x: 100,
    y: 100,
    filename: 'hidden-note',
    content: '# Should Not Render',
    ancestors: [],
    children: [],
  }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // nothing should be rendered
    expect(canvas.queryByText('hidden-note')).toBeNull();
    expect(canvas.queryByText('Should Not Render')).toBeNull();
  }}
/>

<!-- Long ancestor chain -->
<Story
  name="Long ancestor chain"
  args={{
    visible: true,
    x: 50,
    y: 50,
    filename: 'deep-leaf',
    content: '# Deep Leaf\n\nNested deep in the tree.',
    ancestors: ['i.bonsai', 'knowledge', 'philosophy', 'epistemology', 'justified-true-belief', 'gettier-problems'],
    children: [],
  }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText('deep-leaf')).toBeTruthy();
      expect(canvas.getByText('i.bonsai')).toBeTruthy();
    });
  }}
/>

<!-- Many children -->
<Story
  name="Many children"
  args={{
    visible: true,
    x: 50,
    y: 50,
    filename: 'parent-topic',
    content: '# Parent Topic\n\nThis topic has many subtopics.',
    ancestors: ['i.bonsai'],
    children: ['subtopic-a', 'subtopic-b', 'subtopic-c', 'subtopic-d', 'subtopic-e', 'subtopic-f', 'subtopic-g', 'subtopic-h'],
  }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText('subtopic-a')).toBeTruthy();
      expect(canvas.getByText('subtopic-h')).toBeTruthy();
    });
  }}
/>
