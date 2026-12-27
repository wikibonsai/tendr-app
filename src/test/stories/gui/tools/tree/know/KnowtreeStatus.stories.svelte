<script module>
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import { expect, within, waitFor, userEvent } from 'storybook/test';
  import KnowtreeStatus from '$lib/gui/tools/tree/know/KnowtreeStatus.svelte';
  import { createLogReveal } from '$lib/gui/state/log-reveal';

  const { Story } = defineMeta({
    title: 'Views/tree/know/KnowtreeStatus',
    component: KnowtreeStatus,
    tags: ['autodocs'],
    // no reveal request comes in a story
    args: { logReveal: createLogReveal() },
  });
</script>

<!-- Warnings: the warn badge counts them; its popover holds the grouped list -->
<Story
  name="Warnings"
  args={{ error: null, warn: 'orphaned branch file:\n\n- i.book\n- i.lost\n', warnings: 2 }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const badge = await canvas.findByRole('button', { name: '2 warnings: open the knowtree log' });
    expect(badge.textContent?.trim()).toBe('2');
    expect(badge.classList.contains('warn')).toBe(true);
    await userEvent.click(badge);
    await waitFor(() => {
      expect(canvas.getByRole('dialog', { name: 'knowtree log' })).toBeTruthy();
      expect(canvas.getByText(/i\.book/)).toBeTruthy();
    });
  }}
/>

<!-- A build error: the error badge shows the sigil alone; its popover holds the command's message -->
<Story
  name="Build error"
  args={{ error: 'tree: duplicate entity names found: alpha', warn: null, warnings: 0 }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const badge = await canvas.findByRole('button', { name: 'the knowtree build failed: open the knowtree log' });
    expect(badge.textContent?.trim()).toBe('');
    expect(badge.classList.contains('error')).toBe(true);
    await userEvent.click(badge);
    await waitFor(() => {
      expect(canvas.getByText('tree: duplicate entity names found: alpha')).toBeTruthy();
    });
  }}
/>

<!-- Both present: the error wins, the warnings are not counted -->
<Story
  name="Error takes precedence over warnings"
  args={{ error: 'tree: improper indentation found', warn: 'orphaned branch file:\n\n- i.book\n', warnings: 1 }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const badge = await canvas.findByRole('button', { name: 'the knowtree build failed: open the knowtree log' });
    expect(badge.textContent?.trim()).toBe('');
    await userEvent.click(badge);
    await waitFor(() => {
      expect(canvas.getByText('tree: improper indentation found')).toBeTruthy();
      expect(canvas.queryByText(/i\.book/)).toBeNull();
    });
  }}
/>

<!-- Escape closes the popover and returns focus to the badge -->
<Story
  name="Escape closes the popover"
  args={{ error: null, warn: 'orphaned branch file:\n\n- i.book\n', warnings: 1 }}
  play={async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const badge = await canvas.findByRole('button', { name: '1 warning: open the knowtree log' });
    await userEvent.click(badge);
    await canvas.findByRole('dialog', { name: 'knowtree log' });
    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(canvas.queryByRole('dialog', { name: 'knowtree log' })).toBeNull();
      expect(badge.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(badge);
    });
  }}
/>

<!-- Nothing wrong: no badge at all -->
<Story
  name="Clean (no badge)"
  args={{ error: null, warn: null, warnings: 0 }}
  play={async ({ canvasElement }) => {
    await waitFor(() => {
      expect(canvasElement.querySelector('[data-testid="knowtree-badge"]')).toBeNull();
    });
  }}
/>
