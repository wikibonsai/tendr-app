<script module>
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import { expect, within, userEvent, waitFor } from 'storybook/test';
  import HotkeysPanel from '$lib/gui/interact/hotkeys/HotkeysPanel.svelte';
  import { hotkeys } from '$lib/gui/interact/hotkeys/store';

  const { Story } = defineMeta({
    title: 'Keys/HotkeysPanel',
    component: HotkeysPanel,
    tags: ['autodocs'],
    args: { draft: {} },
  });
</script>

<Story
  name="Default bindings"
  play={async ({ canvasElement }) => {
    hotkeys.resetAll();
    const canvas = within(canvasElement);

    // panel should render
    await waitFor(() => {
      expect(canvasElement.querySelector('.hotkeys-panel')).toBeTruthy();
    });

    // should show section headers
    expect(canvas.getByText('App')).toBeTruthy();
    expect(canvas.getByText('Editor')).toBeTruthy();

    // should show default key combos
    expect(canvas.getByText('Cmd+K')).toBeTruthy();
    expect(canvas.getByText('Cmd+F')).toBeTruthy();
    expect(canvas.getByText('Cmd+Shift+F')).toBeTruthy();
    expect(canvas.getByText('Cmd+Z')).toBeTruthy();

    // should show labels
    expect(canvas.getByText('Wizard')).toBeTruthy();
    expect(canvas.getByText('Find in File')).toBeTruthy();
    expect(canvas.getByText('Undo')).toBeTruthy();

    // should have Reset All button
    expect(canvas.getByText('Reset All')).toBeTruthy();
  }}
/>

<Story
  name="Click to record"
  play={async ({ canvasElement }) => {
    hotkeys.resetAll();
    const canvas = within(canvasElement);

    await waitFor(() => {
      expect(canvas.getByText('Cmd+K')).toBeTruthy();
    });

    // click the Cmd+K badge to start recording
    const badge = canvas.getByText('Cmd+K');
    await userEvent.click(badge);

    // should show recording state
    await waitFor(() => {
      expect(canvas.getByText('Press a key combo…')).toBeTruthy();
    });

    // should show the save and cancel buttons
    expect(canvas.getByRole('button', { name: 'Save hotkey' })).toBeTruthy();
    expect(canvas.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  }}
/>

<Story
  name="Cancel recording"
  play={async ({ canvasElement }) => {
    hotkeys.resetAll();
    const canvas = within(canvasElement);

    await waitFor(() => {
      expect(canvas.getByText('Cmd+K')).toBeTruthy();
    });

    // start recording
    await userEvent.click(canvas.getByText('Cmd+K'));

    await waitFor(() => {
      expect(canvas.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    });

    // cancel
    await userEvent.click(canvas.getByRole('button', { name: 'Cancel' }));

    // should revert to showing the key badge
    await waitFor(() => {
      expect(canvas.getByText('Cmd+K')).toBeTruthy();
    });
  }}
/>

<Story
  name="Record new key combo"
  play={async ({ canvasElement }) => {
    hotkeys.resetAll();
    const canvas = within(canvasElement);

    await waitFor(() => {
      expect(canvas.getByText('Cmd+K')).toBeTruthy();
    });

    // start recording
    await userEvent.click(canvas.getByText('Cmd+K'));

    await waitFor(() => {
      expect(canvas.getByText('Press a key combo…')).toBeTruthy();
    });

    // press a new key combo
    await userEvent.keyboard('{Meta>}p{/Meta}');

    // the recorded combo shows and the save button unlocks
    await waitFor(() => {
      expect(canvas.getByText('Cmd+P')).toBeTruthy();
      const saveBtn = /** @type {HTMLButtonElement} */ (canvas.getByRole('button', { name: 'Save hotkey' }));
      expect(saveBtn.disabled).toBe(false);
    });
  }}
/>

<Story
  name="Shows Reset button for customized binding"
  play={async ({ canvasElement }) => {
    hotkeys.resetAll();
    hotkeys.setKey('global.wizard', 'Cmd+P');
    const canvas = within(canvasElement);

    await waitFor(() => {
      // should show the custom key
      expect(canvas.getByText('Cmd+P')).toBeTruthy();
      // should show Reset button
      expect(canvas.getByRole('button', { name: 'Reset to default' })).toBeTruthy();
    });
  }}
/>

<Story
  name="Reset single binding"
  play={async ({ canvasElement }) => {
    hotkeys.resetAll();
    hotkeys.setKey('global.wizard', 'Cmd+P');
    const canvas = within(canvasElement);

    await waitFor(() => {
      expect(canvas.getByRole('button', { name: 'Reset to default' })).toBeTruthy();
    });

    // click reset
    await userEvent.click(canvas.getByRole('button', { name: 'Reset to default' }));

    // should revert to default
    await waitFor(() => {
      expect(canvas.getByText('Cmd+K')).toBeTruthy();
    });
  }}
/>

<Story
  name="Reset All"
  play={async ({ canvasElement }) => {
    hotkeys.resetAll();
    hotkeys.setKey('global.wizard', 'Cmd+P');
    hotkeys.setKey('editor.find', 'Ctrl+F');
    const canvas = within(canvasElement);

    await waitFor(() => {
      expect(canvas.getByText('Cmd+P')).toBeTruthy();
    });

    // click Reset All
    await userEvent.click(canvas.getByText('Reset All'));

    // should revert all to defaults
    await waitFor(() => {
      expect(canvas.getByText('Cmd+K')).toBeTruthy();
      expect(canvas.getByText('Cmd+F')).toBeTruthy();
    });
  }}
/>

<Story
  name="All binding categories shown"
  play={async ({ canvasElement }) => {
    hotkeys.resetAll();
    const canvas = within(canvasElement);

    await waitFor(() => {
      // all binding labels should be visible
      expect(canvas.getByText('Wizard')).toBeTruthy();
      expect(canvas.getByText('Search Files')).toBeTruthy();
      expect(canvas.getByText('Find in File')).toBeTruthy();
      expect(canvas.getByText('Find and Replace')).toBeTruthy();
      expect(canvas.getByText('Find Next')).toBeTruthy();
      expect(canvas.getByText('Find Previous')).toBeTruthy();
      expect(canvas.getByText('Close Search')).toBeTruthy();
      expect(canvas.getByText('Undo')).toBeTruthy();
      expect(canvas.getByText('Redo')).toBeTruthy();
    });
  }}
/>
