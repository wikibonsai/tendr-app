/**
 * tests for multiplex/store/serialize — the pure layout (de)serialization + persisted-type renames
 * the store uses. Locks the per-node-type field projection and the migrateItemType
 * renames in isolation (the store's applyLayout tests cover them end-to-end)
 */
import { describe, it, expect } from 'vitest';
import {
  serializeNode, deserializeNode, serializeItems, deserializeItems,
  migrateItemType, ITEM_TYPE_RENAMES,
} from '$lib/gui/multiplex/store/serialize';

describe('migrateItemType', () => {

  it('remaps renamed tool types', () => {
    expect(migrateItemType('ContextIntegrate')).toBe('ContextPhase');
  });

  it('passes through an unknown / already-current type', () => {
    expect(migrateItemType('Editor')).toBe('Editor');
    expect(migrateItemType('ContextPhase')).toBe('ContextPhase');
  });

  it('keys match the exported rename table', () => {
    expect(Object.keys(ITEM_TYPE_RENAMES).sort()).toEqual(['ContextIntegrate']);
  });

});

describe('serializeItems / deserializeItems', () => {

  it('serializes a Map to id/type records', () => {
    const items = new Map<string, MultiplexItem>([
      ['a', { id: 'a', type: 'Editor' }],
      ['b', { id: 'b', type: 'Outline' }],
    ]);
    expect(serializeItems(items)).toEqual([{ id: 'a', type: 'Editor' }, { id: 'b', type: 'Outline' }]);
  });

  it('deserializes records back to a Map, applying renames', () => {
    const map = deserializeItems([{ id: 'a', type: 'Editor' }, { id: 'c', type: 'ContextIntegrate' }]);
    expect(map.get('a')).toEqual({ id: 'a', type: 'Editor' });
    expect(map.get('c')).toEqual({ id: 'c', type: 'ContextPhase' });   // renamed
  });

  it('tolerates a non-array input (empty Map)', () => {
    expect(deserializeItems(undefined as unknown as any[]).size).toBe(0);
  });

});

describe('serializeNode / deserializeNode', () => {

  const viewNode = {
    id: 'v1', type: 'view', name: 'v', flexRatio: 100,
    itemIds: ['a', 'b'], activeItemId: 'a',
    children: [], splitDirection: null,
  } as unknown as MultiplexNode;

  it('serialize keeps only a view node\'s persisted fields (drops children/splitDirection)', () => {
    expect(serializeNode(viewNode)).toEqual({
      id: 'v1', type: 'view', name: 'v', flexRatio: 100, itemIds: ['a', 'b'], activeItemId: 'a',
    });
  });

  it('deserialize rehydrates a view node with the runtime split fields', () => {
    const back = deserializeNode({ id: 'v1', type: 'view', name: 'v', flexRatio: 100, itemIds: ['a', 'b'], activeItemId: 'a' });
    expect(back).toEqual({
      id: 'v1', type: 'view', name: 'v', flexRatio: 100,
      children: [], splitDirection: null, itemIds: ['a', 'b'], activeItemId: 'a',
    });
  });

  it('round-trips a nested root → split → view tree', () => {
    const tree = {
      id: 'r', type: 'root', name: 'root',
      children: [{
        id: 's', type: 'split', name: 's', splitDirection: 'horizontal', flexRatio: 100,
        children: [viewNode],
      }],
    } as unknown as MultiplexNode;
    const back = deserializeNode(serializeNode(tree));
    expect(back.type).toBe('root');
    expect(back.children[0].type).toBe('split');
    expect(back.children[0].splitDirection).toBe('horizontal');
    expect(back.children[0].children[0]).toMatchObject({ id: 'v1', itemIds: ['a', 'b'], activeItemId: 'a' });
  });

});
