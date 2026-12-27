import { describe, it, expect, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import { zoomLevel, zoomIn, zoomOut, zoomReset, applyZoom, initZoom } from '$lib/gui/interact/zoom';

describe('zoom', () => {

  beforeEach(() => {
    localStorage.clear();
    zoomReset();
  });

  it('resets to 100%', () => {
    zoomIn();
    zoomReset();
    expect(get(zoomLevel)).toBe(1);
  });

  it('steps up and down by 10%', () => {
    zoomIn();
    expect(get(zoomLevel)).toBeCloseTo(1.1, 5);
    zoomOut();
    expect(get(zoomLevel)).toBeCloseTo(1.0, 5);
  });

  it('avoids float drift across many steps', () => {
    for (let i = 0; i < 3; i++) zoomIn();
    expect(get(zoomLevel)).toBe(1.3);   // not 1.3000000000000003
  });

  it('clamps to the 50%–200% range', () => {
    for (let i = 0; i < 30; i++) zoomIn();
    expect(get(zoomLevel)).toBe(2);
    for (let i = 0; i < 60; i++) zoomOut();
    expect(get(zoomLevel)).toBe(0.5);
  });

  it('applies the factor to the document root', () => {
    zoomReset();
    zoomIn();
    expect((document.documentElement.style as any).zoom).toBe('1.1');
    applyZoom(1.5);
    expect((document.documentElement.style as any).zoom).toBe('1.5');
  });

  it('persists to localStorage and restores via initZoom', () => {
    zoomIn();
    zoomIn();
    expect(localStorage.getItem('zoomLevel')).toBe('1.2');
    zoomReset();
    // simulate a fresh launch reading the persisted value
    localStorage.setItem('zoomLevel', '1.4');
    initZoom();
    expect(get(zoomLevel)).toBe(1.4);
  });

});
