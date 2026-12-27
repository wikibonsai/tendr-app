import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { clickOutside } from '$lib/gui/interact/click-outside';

describe('clickOutside', () => {

  let element: HTMLDivElement;
  let handler: ReturnType<typeof clickOutside>;

  beforeEach(() => {
    element = document.createElement('div');
    document.body.appendChild(element);
  });

  afterEach(() => {
    handler?.destroy();
    element.remove();
  });

  it('dispatches click_outside when clicking outside the element', () => {
    const spy = vi.fn();
    element.addEventListener('click_outside', spy);
    handler = clickOutside(element);

    // click outside
    const outside = document.createElement('div');
    document.body.appendChild(outside);
    outside.click();

    expect(spy).toHaveBeenCalledTimes(1);
    outside.remove();
  });

  it('does not dispatch when clicking inside the element', () => {
    const spy = vi.fn();
    element.addEventListener('click_outside', spy);
    handler = clickOutside(element);

    const child = document.createElement('span');
    element.appendChild(child);
    child.click();

    expect(spy).not.toHaveBeenCalled();
  });

  it('dispatches a CustomEvent with detail property', () => {
    let receivedEvent: CustomEvent | null = null;
    element.addEventListener('click_outside', ((e: CustomEvent) => {
      receivedEvent = e;
    }) as EventListener);
    handler = clickOutside(element);

    document.body.click();

    expect(receivedEvent).not.toBeNull();
    expect(receivedEvent!.detail).toBe(element);
  });

  it('uses boundElement for containment check and event target', () => {
    const boundEl = document.createElement('div');
    const insideChild = document.createElement('span');
    boundEl.appendChild(insideChild);
    document.body.appendChild(boundEl);
    // when boundElement is provided, event dispatches on boundElement (not element)
    const spy = vi.fn();
    boundEl.addEventListener('click_outside', spy);
    handler = clickOutside(element, boundEl);

    // click inside bound element — should NOT fire
    const insideEvent = new MouseEvent('click', { bubbles: true });
    insideChild.dispatchEvent(insideEvent);
    expect(spy).not.toHaveBeenCalled();

    // click outside bound element — should fire
    const outside = document.createElement('div');
    document.body.appendChild(outside);
    const outsideEvent = new MouseEvent('click', { bubbles: true });
    outside.dispatchEvent(outsideEvent);
    expect(spy).toHaveBeenCalledTimes(1);

    boundEl.remove();
    outside.remove();
  });

  it('stops dispatching after destroy', () => {
    const spy = vi.fn();
    element.addEventListener('click_outside', spy);
    handler = clickOutside(element);

    handler.destroy();
    document.body.click();

    expect(spy).not.toHaveBeenCalled();
  });

  it('does not dispatch when event.defaultPrevented', () => {
    const spy = vi.fn();
    element.addEventListener('click_outside', spy);
    handler = clickOutside(element);

    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    event.preventDefault();
    document.body.dispatchEvent(event);

    expect(spy).not.toHaveBeenCalled();
  });

});
