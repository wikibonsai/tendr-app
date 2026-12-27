/**
 * one-time layout migrations — applied by the store's applyLayout() when loading a
 * persisted multiplex.json so older layouts adopt tool renames/splits without orphaning
 * panes. Extracted from the store: each walks the deserialized root tree and mutates it +
 * the items Map in place (the store gates the one-time ones on its persisted flags and
 * runs the idempotent sanitizer unconditionally). Kept together so the migration ledger is
 * one auditable file. NB pure ITEM_TYPE renames live in serialize.ts (migrateItemType)
 */
import { v4 as uuidv4 } from 'uuid';

type Items = Map<string, MultiplexItem>;

/** tool types no longer rendered — any tab carrying one is dropped on load (idempotent) */
const RETIRED_TYPES: Set<string> = new Set(['ContextAttrs', 'ContextTree', 'ContextWeb']);

/**
 * context-split: give every context-tree pane a ContextWeb sibling tab (inserted right
 * after the ContextTree tab). Gated on the store's contextSplit flag — a pre-split layout
 * would otherwise render a lone tree with no web view
 */
export function ensureWebSibling(root: any, items: Items): void {
  const walk = (node: any): void => {
    if (Array.isArray(node.itemIds)
        && !node.itemIds.some((id: string) => items.get(id)?.type === 'ContextWeb')) {
      const treeIdx: number = node.itemIds.findIndex((id: string) => items.get(id)?.type === 'ContextTree');
      if (treeIdx !== -1) {
        const webId: string = uuidv4();
        items.set(webId, { id: webId, type: 'ContextWeb' });
        node.itemIds.splice(treeIdx + 1, 0, webId);
      }
    }
    if (Array.isArray(node.children)) node.children.forEach(walk);
  };
  walk(root);
}

/**
 * web-split: REPLACE every ContextWeb tab with the focused Back/Fore trio, in place so the
 * tab position (and active-tab focus) is preserved. Gated on the store's contextWebSplit flag
 */
export function splitWebTabs(root: any, items: Items): void {
  const walk = (node: any): void => {
    if (Array.isArray(node.itemIds)) {
      for (let i = node.itemIds.length - 1; i >= 0; i--) {
        const id: string = node.itemIds[i];
        if (items.get(id)?.type !== 'ContextWeb') continue;
        const trio: string[] = ['ContextBack', 'ContextFore'].map((type: string) => {
          const newId: string = uuidv4();
          items.set(newId, { id: newId, type });
          return newId;
        });
        node.itemIds.splice(i, 1, ...trio);
        if (node.activeItemId === id) node.activeItemId = trio[0];
        items.delete(id);
      }
    }
    if (Array.isArray(node.children)) node.children.forEach(walk);
  };
  walk(root);
}

/**
 * unconditional sanitization: drop tabs whose type is RETIRED (e.g. ContextAttrs, and the
 * post-split ContextTree/ContextWeb). Idempotent — a saved layout carrying one would
 * otherwise render an orphan tab; runs every load, not gated on a flag
 */
export function dropRetiredTabs(root: any, items: Items): void {
  const walk = (node: any): void => {
    if (Array.isArray(node.itemIds)) {
      for (let i = node.itemIds.length - 1; i >= 0; i--) {
        const id: string = node.itemIds[i];
        if (!RETIRED_TYPES.has(items.get(id)?.type ?? '')) continue;
        node.itemIds.splice(i, 1);
        items.delete(id);
        if (node.activeItemId === id) {
          node.activeItemId = node.itemIds[0] ?? null;
        }
      }
    }
    if (Array.isArray(node.children)) node.children.forEach(walk);
  };
  walk(root);
}

/**
 * tags-seed: a layout saved before the Tags view existed gets a Tags tab inserted right
 * after Outline (or, when Outline was closed, appended to the right sidebar's first view).
 * Gated on the store's tagsSeeded flag; no-ops if the layout already has a Tags tab
 */
export function seedTagsView(root: any, items: Items): void {
  const hasTags = (node: any): boolean =>
    (Array.isArray(node.itemIds) && node.itemIds.some((id: string) => items.get(id)?.type === 'Tags'))
    || (Array.isArray(node.children) && node.children.some(hasTags));
  const newTagsId = (): string => {
    const id: string = uuidv4();
    items.set(id, { id, type: 'Tags' });
    return id;
  };
  const insertAfterOutline = (node: any): boolean => {
    if (Array.isArray(node.itemIds)) {
      const outlineIdx: number = node.itemIds.findIndex((id: string) => items.get(id)?.type === 'Outline');
      if (outlineIdx !== -1) {
        node.itemIds.splice(outlineIdx + 1, 0, newTagsId());
        return true;
      }
    }
    return Array.isArray(node.children) && node.children.some(insertAfterOutline);
  };
  const firstView = (node: any): any =>
    node.type === 'view' ? node : (node.children ?? []).map(firstView).find(Boolean);
  if (!hasTags(root) && !insertAfterOutline(root)) {
    const rightView = root.children?.[2] ? firstView(root.children[2]) : null;
    if (rightView) rightView.itemIds.push(newTagsId());
  }
}
