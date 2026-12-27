import { describe, it, expect } from 'vitest';
import { ICONS } from '$lib/gui/tools/tool-icons';

/** the chain-link body shared by all three context icons (fore / back / phase) */
const CHAIN_LINK_PATH = 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71';
/** the accent-filled corner badge the chain-link family carries */
const BADGE_CIRCLE = 'cx="17.5" cy="17.5" r="6.3" fill="var(--wb-background-accent-color)"';
/** a plain-dot badge: the phase icon carries the chain-link badge instead */
const OLD_DOT_BADGE = 'cx="17.5" cy="17.5" r="2.3"';

describe('context view toolbar icons', () => {

  it('the phase icon key is `linkHybrid` (the old `linkDot` is gone)', () => {
    expect(ICONS.linkHybrid).toBeDefined();
    expect(ICONS.linkDot).toBeUndefined();
  });

  it('all three context icons share the chain-link base', () => {
    expect(ICONS.linkFore).toContain(CHAIN_LINK_PATH);
    expect(ICONS.linkBack).toContain(CHAIN_LINK_PATH);
    expect(ICONS.linkHybrid).toContain(CHAIN_LINK_PATH);
  });

  it('all three context icons carry the accent corner badge', () => {
    expect(ICONS.linkFore).toContain(BADGE_CIRCLE);
    expect(ICONS.linkBack).toContain(BADGE_CIRCLE);
    expect(ICONS.linkHybrid).toContain(BADGE_CIRCLE);
  });

  describe('phase icon (linkHybrid) — hybrid graph nested in the badge', () => {

    it('nests the WikiBonsai hybrid graph: 5 nodes (one root + two mid + two leaves)', () => {
      const svg = ICONS.linkHybrid;
      expect(svg).toContain('cx="25" cy="12" r="9"');   // root node
      expect(svg).toContain('cx="10" cy="32" r="6"');   // mid node
      expect(svg).toContain('cx="40" cy="32" r="6"');   // mid node
      expect(svg).toContain('cx="5" cy="50" r="5"');    // leaf node
      expect(svg).toContain('cx="45" cy="50" r="5"');   // leaf node
    });

    it('draws faded web cross-links over the solid tree links', () => {
      // the web (cross-connection) links are the distinguishing dimmed strokes
      expect(ICONS.linkHybrid).toContain('opacity="0.35"');
    });

    it('is scaled/translated to sit inside the corner badge', () => {
      expect(ICONS.linkHybrid).toContain('transform="translate(12.25 11.41) scale(0.21)"');
    });

    it('no longer uses the plain single-dot badge', () => {
      expect(ICONS.linkHybrid).not.toContain(OLD_DOT_BADGE);
    });

  });

  describe('fore / back icons — arrow badges, no graph', () => {

    it('foreref badge points right; backref badge points left', () => {
      expect(ICONS.linkFore).toContain('M14 17.5h6');   // right-pointing arrow shaft
      expect(ICONS.linkBack).toContain('M21 17.5h-6');  // left-pointing arrow shaft
    });

    it('do not nest the hybrid graph', () => {
      expect(ICONS.linkFore).not.toContain('cx="25" cy="12" r="9"');
      expect(ICONS.linkBack).not.toContain('cx="25" cy="12" r="9"');
    });

  });

});
