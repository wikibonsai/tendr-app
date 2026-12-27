/**
 * multiplex layout (de)serialization — the pure tree/item ⇄ JSON transforms plus the
 * persisted-type renames. Extracted from the store (createMultiplexStore) so the model
 * file carries only live behavior. Pure functions over MultiplexNode / MultiplexItem
 * (global types, see app.d.ts); unit-tested in isolation.
 *
 * todo: how to (de)serialize dynamic view types...?
 */

/**
 * one-time id renames for persisted layouts: when a tool is renamed in code its
 * saved item.type must remap or the pane orphans. A RENAME, not a RETIRED drop
 * (see migrations.ts)
 */
export const ITEM_TYPE_RENAMES: Record<string, string> = {
  ContextIntegrate: 'ContextPhase', // phase view named after NODE.PHASE (kernel-contract)
};

/** remap a persisted item.type through the one-time renames (identity if none) */
export function migrateItemType(type: string): string {
  return ITEM_TYPE_RENAMES[type] ?? type;
}

export function deserializeNode(node: any): any {
  if (node.type === 'root') {
    const children: MultiplexNode[] = node.children.map((child: MultiplexNode) => deserializeNode(child));
    return {
      id: node.id,
      type: node.type,
      name: node.name,
      children: children,
    };
  } else if (node.type === 'fixed') {
    return {
      id: node.id,
      type: node.type,
      name: node.name,
      // split
      children: node.children.map((child: MultiplexNode) => deserializeNode(child)),
      // view
      flexRatio: node.flexRatio,
    };
  } else if (node.type === 'split') {
    return {
      id: node.id,
      type: node.type,
      name: node.name,
      // split
      children: node.children.map((child: MultiplexNode) => deserializeNode(child)),
      splitDirection: node.splitDirection,
      // view
      flexRatio: node.flexRatio,
      activeItemId: '',
      itemIds: [],
    };
  } else if (node.type === 'view') {
    return {
      id: node.id,
      type: node.type,
      name: node.name,
      // split
      children: [],
      splitDirection: null,
      // view
      flexRatio: node.flexRatio,
      activeItemId: node.activeItemId,
      itemIds: node.itemIds,
    };
  }
}

export function serializeNode(node: MultiplexNode): any {
  if (node.type === 'root') {
    return {
      id: node.id,
      type: node.type,
      name: node.name,
      children: node.children.map(child => serializeNode(child)),
    };
  } else if (node.type === 'fixed') {
    return {
      id: node.id,
      type: node.type,
      name: node.name,
      // split
      children: node.children.map(child => serializeNode(child)),
      // view
      flexRatio: node.flexRatio,
    };
  } else if (node.type === 'split') {
    return {
      id: node.id,
      type: node.type,
      name: node.name,
      children: node.children.map(child => serializeNode(child)),
      // split
      splitDirection: node.splitDirection,
      // view
      flexRatio: node.flexRatio,
    };
  } else if (node.type === 'view') {
    return {
      id: node.id,
      type: node.type,
      name: node.name,
      // view
      flexRatio: node.flexRatio,
      itemIds: node.itemIds,
      activeItemId: node.activeItemId,
    };
  }
}

export function serializeItems(items: Map<string, MultiplexItem>): any[] {
  return Array.from(items.values()).map(item => ({
    id: item.id,
    type: item.type,
  }));
}

export function deserializeItems(serializedItems: any[]): Map<string, MultiplexItem> {
  const itemsMap = new Map<string, MultiplexItem>();
  if (Array.isArray(serializedItems)) {
    serializedItems.forEach(item => {
      itemsMap.set(item.id, {
        id: item.id,
        type: migrateItemType(item.type),
      });
    });
  }
  return itemsMap;
}
