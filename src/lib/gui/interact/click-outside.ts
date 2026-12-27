import type { ActionReturn } from 'svelte/action';

/** the attribute the action adds to its element: the outside-click handler */
interface ClickOutsideAttributes {
  onclick_outside?: (event: CustomEvent<HTMLElement>) => void;
}

/** the action's return: it always removes its document listener on destroy */
interface ClickOutsideReturn extends ActionReturn<HTMLElement | undefined, ClickOutsideAttributes> {
  destroy: () => void;
}

// A Svelte action: dispatches a `click_outside` event when a click lands
// outside the bound element (or `boundElement`, when the bound value uses
// reactivity). Used for dismiss-on-outside-click on menus / popovers.
//   <div use:clickOutside on:click_outside={fn}>
//   <div use:clickOutside={bindElement} on:click_outside={fn}>
// refs:
//   - https://github.com/sveltejs/svelte/issues/3012
//   - https://svelte.dev/repl/0ace7a508bd843b798ae599940a91783?version=3.16.7
export function clickOutside(
  element: HTMLElement,
  boundElement?: HTMLElement,
): ClickOutsideReturn {
  const handleClick = (event: Event): void => {
    const node: HTMLElement = boundElement || element;
    if (node && !node.contains(event.target as Node | null) && !event.defaultPrevented) {
      node.dispatchEvent(new CustomEvent('click_outside', { detail: node }));
    }
  };

  document.addEventListener('click', handleClick, true);
  return {
    destroy() {
      document.removeEventListener('click', handleClick, true);
    },
  };
}
