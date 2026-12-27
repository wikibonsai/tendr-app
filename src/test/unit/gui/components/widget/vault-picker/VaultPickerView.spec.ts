import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type * as synthesis from '@wikibonsai/synth-core';

import VaultPickerView from '$lib/gui/components/widget/vault-picker/VaultPickerView.svelte';
import { defaultAnswers } from '$lib/gui/components/widget/vault-picker/form';
import type { VaultPickerAnswers } from '$lib/gui/components/widget/vault-picker/form';

/**
 * the create-a-vault modal opens with no starter: Create with a name and a location
 * runs a fresh init, and picking a starter fills an empty name with it
 */

interface PickerProps {
  isOpen: boolean;
  starters: synthesis.StarterEntry[];
  startersReason?: string | null;
  pickDirectory: Mock<() => Promise<string | null>>;
  oninitfresh: Mock<(answers: VaultPickerAnswers, path: string) => Promise<void>>;
  oninitstarter: Mock<(starter: string, path: string) => Promise<void>>;
}

let mounted: { instance: Record<string, unknown>; target: HTMLElement } | null = null;

afterEach(() => {
  if (mounted) { unmount(mounted.instance); mounted.target.remove(); mounted = null; }
});

function props(): PickerProps {
  return {
    isOpen: true,
    starters: [
      { name: 'bk.how-to-read-a-book', description: 'a book starter' },
      { name: 'minima', description: 'the minimal starter' },
    ],
    pickDirectory: vi.fn(async (): Promise<string | null> => '/vaults'),
    oninitfresh: vi.fn(async (_answers: VaultPickerAnswers, _path: string): Promise<void> => {}),
    oninitstarter: vi.fn(async (_starter: string, _path: string): Promise<void> => {}),
  };
}

function open(p: PickerProps): HTMLElement {
  const target: HTMLElement = document.body.appendChild(document.createElement('div'));
  const instance: Record<string, unknown> = mount(VaultPickerView, { target, props: p });
  mounted = { instance, target };
  flushSync();
  return target;
}

function pickStarter(target: HTMLElement, value: string): void {
  const select: HTMLSelectElement = target.querySelector('#gi-starter')!;
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  flushSync();
}

describe('VaultPickerView', () => {

  it('opens with no starter, even when the starter list carries minima', () => {
    const target: HTMLElement = open(props());
    expect(target.querySelector<HTMLSelectElement>('#gi-starter')!.value).toBe('none');
    expect(target.querySelector<HTMLInputElement>('#gi-name')!.value).toBe('');
    expect(target.querySelector('.init-subtitle')!.textContent!.trim()).toBe('config is editable once the vault is open');
  });

  it('picking a starter after opening fills the empty name with it', () => {
    const target: HTMLElement = open(props());
    pickStarter(target, 'minima');
    expect(target.querySelector<HTMLInputElement>('#gi-name')!.value).toBe('minima');
    expect(target.querySelector('.init-subtitle')!.textContent!.trim()).toBe('the starter brings its own config');
  });

  it('shows nothing under the starter select when the live list loaded', () => {
    const target: HTMLElement = open({ ...props(), startersReason: null });
    expect(target.querySelector('#gi-starter')).not.toBeNull();
    expect(target.querySelector('.init-starters-reason')).toBeNull();
  });

  it('FAILURE: shows why the starters are the bundled copies under the starter select', () => {
    const target: HTMLElement = open({ ...props(), startersReason: 'Load failed' });
    const reason: HTMLElement | null = target.querySelector('.init-starters-reason');
    expect(reason).not.toBeNull();
    expect(reason!.textContent).toContain('Load failed');
    expect(reason!.compareDocumentPosition(target.querySelector('#gi-starter')!) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it('Create with only a name and a location runs a fresh init', async () => {
    const p: PickerProps = props();
    const target: HTMLElement = open(p);
    const name: HTMLInputElement = target.querySelector('#gi-name')!;
    name.value = 'my-vault';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    target.querySelector<HTMLButtonElement>('#gi-location')!.click();
    await tick();
    flushSync();
    target.querySelector<HTMLButtonElement>('.init-cta')!.click();
    await tick();
    expect(p.oninitfresh).toHaveBeenCalledWith(defaultAnswers(), '/vaults/my-vault');
    expect(p.oninitstarter).not.toHaveBeenCalled();
  });

});
