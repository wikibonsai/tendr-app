import { v4 as uuidv4 } from 'uuid';
import { get, writable } from 'svelte/store';
import { log } from '$lib/system/logger';
import { timeSwitch } from '$lib/gui/multiplex/switch-probe';
import { serializeNode, deserializeNode, serializeItems, migrateItemType } from './serialize';
import { ensureWebSibling, splitWebTabs, dropRetiredTabs, seedTagsView } from './migrations';

const mlog = log.scope('multiplex');

interface ClosedTab {
  itemId: string;
  nodeId: string;
  type: string;
  title?: string;
  tabIndex: number;  // position in the tab bar
}

/**
 * how a tab closes: kept for reopen, or let go when its file is gone and there is nothing to
 * reopen. `reopen: true` still asks the store's reopenable dep about the tab's doc
 */
export interface CloseItemOpts {
  reopen: boolean;
}

const MAX_CLOSED_TABS = 20;

/**
 * `release` lets go of the docs no tab references: the store calls it with the item ids it
 * still references (live tabs plus the reopen buffer) after each change that takes tabs out
 * (the documents store's pruneExcept). `reopenable` says whether a closing tab's doc is worth
 * keeping for reopen: a tab whose file is gone and whose text is saved has nothing to reopen,
 * so it is let go with its tab
 */
export function createMultiplexStore(
  release: (keep: Set<string>) => void,
  initialValue: MultiplexNode | null = null,
  reopenable: (itemId: string) => boolean = (): boolean => true,
) {
  // single store for a tab items in the multiplexer
  const items: Map<string, MultiplexItem> = new Map();

  // persisted logical window size (restored on vault open) — lives alongside the
  // layout in multiplex.json
  let windowSize: { w: number; h: number } | null = null;
  // persisted fullscreen state — restored on vault open so a workspace left in
  // fullscreen reopens fullscreen. Tracked separately from windowSize so the
  // windowed size is preserved to return to when fullscreen is later exited.
  let windowFullscreen: boolean = false;

  // one-time migration flag: Context (combined) was split into ContextTree +
  // ContextWeb. Fresh layouts are already split, so default true; a pre-split
  // multiplex.json loads without the flag and gets a web tab added next to its tree.
  let contextSplitDone = true;
  // one-time migration flag: ContextWeb was split into the focused
  // ContextAttrs / ContextFore / ContextBack views — a saved layout without the
  // flag gets its web tab REPLACED by the three (tree/attrs/fore/back/seed).
  let contextWebSplitDone = true;
  // one-time seeding flag: layouts saved before the Tags view existed get a
  // Tags tab inserted after Outline. Flag-gated (not presence-gated) so a user
  // who CLOSES the Tags view doesn't get it re-added on every load.
  let tagsSeededDone = true;

  // stack of recently closed tabs for reopen
  const closedTabs: ClosedTab[] = [];

  // a 'constructor'

  // default multiplex view items
  const fileTree: MultiplexItem = { id: uuidv4(), type: 'FileTree' };
  const knowtreeItem: MultiplexItem = { id: uuidv4(), type: 'Knowtree' };
  const searchItem: MultiplexItem = { id: uuidv4(), type: 'Search' };

  // default multiplex views
  const fileTreeView: MultiplexNode = {
    id: uuidv4(),
    name: 'View',
    type: 'view',
    children: [],
    activeItemId: fileTree.id,
    itemIds: [fileTree.id, knowtreeItem.id, searchItem.id],
  };
  const defaultViewNode: MultiplexNode = {
    id: uuidv4(),
    name: 'View',
    type: 'view',
    children: [],
    activeItemId: null,
    itemIds: [],
  };

  // right sidebar view items
  const outlineItem: MultiplexItem = { id: uuidv4(), type: 'Outline' };
  const tagsItem: MultiplexItem = { id: uuidv4(), type: 'Tags' };
  const contextForeItem: MultiplexItem = { id: uuidv4(), type: 'ContextFore' };
  const contextBackItem: MultiplexItem = { id: uuidv4(), type: 'ContextBack' };
  const contextPhaseItem: MultiplexItem = { id: uuidv4(), type: 'ContextPhase' };

  const rightSidebarView: MultiplexNode = {
    id: uuidv4(),
    name: 'View',
    type: 'view',
    children: [],
    activeItemId: outlineItem.id,
    itemIds: [outlineItem.id, tagsItem.id, contextBackItem.id, contextForeItem.id, contextPhaseItem.id],
  };

  // Initialize items Map with default items
  items.set(fileTree.id, fileTree);
  items.set(knowtreeItem.id, knowtreeItem);
  items.set(searchItem.id, searchItem);
  items.set(outlineItem.id, outlineItem);
  items.set(tagsItem.id, tagsItem);
  items.set(contextForeItem.id, contextForeItem);
  items.set(contextBackItem.id, contextBackItem);
  items.set(contextPhaseItem.id, contextPhaseItem);

  // multiplex default layout
  const leftSidebar: MultiplexNode = {
    id: uuidv4(),
    name: 'SideBar',
    type: 'fixed',
    children: [fileTreeView],
    flexRatio: 20,
    splitDirection: null,
  };
  const main: MultiplexNode = {
    id: uuidv4(),
    name: 'Main',
    type: 'fixed',
    children: [defaultViewNode],
    flexRatio: 60,
    splitDirection: null,
  };
  const rightSidebar: MultiplexNode = {
    id: uuidv4(),
    name: 'SideBar',
    type: 'fixed',
    children: [rightSidebarView],
    flexRatio: 20,
    splitDirection: null,
  };
  // multiplex tree start
  const defaultRootNode: MultiplexNode = {
    id: 'root',
    name: 'Root',
    type: 'root',
    children: [leftSidebar, main, rightSidebar],
  };

  // Pristine default-layout snapshot, captured NOW before any mutation (the tree ops
  // mutate nodes in place). Used by resetLayout() to give a vault with no saved
  // multiplex.json a clean default instead of leaking the previous vault's tabs/panes.
  const DEFAULT_LAYOUT = {
    root: serializeNode(defaultRootNode),
    items: serializeItems(items),
    contextSplit: true,
    tagsSeeded: true,
  };

  // multiplex tree stuff
  if (initialValue === null) {
    initialValue = defaultRootNode;
  }
  // store stuff
  const store = writable(initialValue);
  const { subscribe, set, update: rawUpdate } = store;
  const getRoot = (): MultiplexNode => get(store);

  // Wrap update to deep clone the tree on every mutation.
  // Svelte 5 needs new object references to detect changes on nested nodes.
  function deepCloneNode(node: MultiplexNode): MultiplexNode {
    return {
      ...node,
      children: node.children ? node.children.map(deepCloneNode) : [],
      itemIds: node.itemIds ? [...node.itemIds] : [],
    };
  }

  function update(fn: (state: MultiplexNode) => MultiplexNode): void {
    rawUpdate(state => {
      const result = fn(state);
      return deepCloneNode(result);
    });
  }

  function init(newRoot: JSON): void {
    update(root => {

      root = deserializeNode(newRoot);
      set(root || defaultRootNode);
      return { ...root };

    });
  }

  // get

  const getNode = (nodeId: string): MultiplexNode | null => {
    let foundNode: MultiplexNode | null = null;

    update(root => {
      function search(node: MultiplexNode): void {
        if (node.id === nodeId) {
          foundNode = node;
          return;
        }
        if (node.children) {
          for (const child of node.children) {
            search(child);
            if (foundNode) return;
          }
        }
      }

      search(root);
      return root;
    });

    return foundNode;
  };

  const getItemType = (itemId: string): string => {
    if (!itemId) {
      mlog.warn('getItemType called with undefined itemId');
      return 'error: component not found';
    }

    const item = items.get(itemId);
    if (item) {
      return item.type;
    }

    // If item not found, create a default entry and warn
    mlog.warn(`no item found for id: ${itemId}, defaulting to 'Editor'`);
    items.set(itemId, { id: itemId, type: 'Editor', title: 'Untitled' });
    return 'Editor';
  };

  /**
   * retype an item's view (e.g. a navstack/replace that lands on a different file
   * kind — Media ⇄ Editor). Bumps the store so the View re-resolves its component
   * even though activeItemId hasn't changed
   */
  const setItemType = (itemId: string, type: string): void => {
    const item = items.get(itemId);
    if (!item || item.type === type) return;
    items.set(itemId, { ...item, type });
    update((s) => ({ ...s })); // notify subscribers
  };

  const getAllNodeIds = () => {
    const ids: string[] = [];

    update(root => {

      function collectIds(node: MultiplexNode): void {
        ids.push(node.id);
        if (node.children && node.children.length > 0) {
          node.children.forEach(child => {
            collectIds(child);
          });
        }
      }

      collectIds(root);
      return root;
    });

    return ids;
  };

  // find

  const findNode = (node: MultiplexNode, id: string): MultiplexNode | null  => {
    if (node.id === id) {
      return node;
    }
    for (const child of node.children) {
      const found = findNode(child, id);
      if (found) return found;
    }
    return null;
  };

  function findParent(root: MultiplexNode, id: string): MultiplexNode | null {
    for (const child of root.children) {
      if (child.id === id) {
        return root;
      }
      const foundParent = findParent(child, id);
      if (foundParent) {
        return foundParent;
      }
    }
    return null;
  }

  const findFirstNodeWithViewType = (viewType: string): MultiplexNode | null => {
    const root: MultiplexNode = getRoot();
    let result: MultiplexNode | null = null;

    function search(node: MultiplexNode): void {
      if (result) return;
      if (node.itemIds) {
        if (node.itemIds.length > 0) {
          for (const itemId of node.itemIds) {
            if (getItemType(itemId) === viewType) {
              result = node;
              return;
            }
          }
        } else if (node.itemIds.length === 0) {
          if (node.name === 'View') {
            result = node;
            return;
          }
        }
      }
      if (node.children) {
        for (const child of node.children) {
          search(child);
          if (result) return;
        }
      }
    }

    search(root);
    return result;
  };

  // checks

  const hasNode = (nodeId: string): boolean => {
    const root: MultiplexNode = getRoot();
    return hasInMultiplex(root, nodeId);
  };

  const hasItem = (itemId: string): boolean => {
    const root: MultiplexNode = getRoot();

    function search(node: MultiplexNode): boolean {
      if (node.itemIds && node.itemIds.length === 0) {
        return false;
      }
      if (node.itemIds && node.itemIds.includes(itemId)) {
        return true;
      }
      if (node.children) {
        for (const child of node.children) {
          if (search(child)) {
            return true;
          }
        }
      }
      return false;
    }

    return search(root);
  };

  // find the (view) node that holds a given tab item — used to focus an already-open
  // file (de-dup) via setActiveItem(node.id, itemId).
  const findNodeWithItem = (itemId: string): MultiplexNode | null => {
    function search(node: MultiplexNode): MultiplexNode | null {
      if (node.itemIds && node.itemIds.includes(itemId)) return node;
      if (node.children) {
        for (const child of node.children) {
          const found = search(child);
          if (found) return found;
        }
      }
      return null;
    }
    return search(getRoot());
  };

  const isDescendentOfFixed = (nodeId: string) => {
    const root: MultiplexNode = getRoot();

    function search(node: MultiplexNode): boolean {
      if (node.id === nodeId) {
        return true;
      }
      if (node.children) {
        for (const child of node.children) {
          if (search(child)) {
            return true;
          }
        }
      }
      return false;
    }

    const isInLeftSidebar: boolean = search(root.children[0]);
    const isInMain: boolean = !isInLeftSidebar && search(root.children[1]);
    const isInRightSidebar: boolean = !isInLeftSidebar && !isInMain && search(root.children[2]);

    if (isInLeftSidebar) {
      return 'sidebar';
    } else if (isInMain) {
      return 'main';
    } else if (isInRightSidebar) {
      return 'sidebar';
    } else {
      return '';
    }
  };


  // Pure layout snapshot/apply — the fs, view-state registry, windowSize, and JSON
  // concerns that used to live in load()/save() now live in the persistence
  // assembly (gui/workspace/workspace.ts). The model just (de)serializes its
  // own layout (tree + items) and carries the one-time context-split migration.

  function snapshotLayout(): { root: any; items: any[]; contextSplit: boolean; contextWebSplit: boolean; tagsSeeded: boolean } {
    return {
      root: serializeNode(getRoot()),
      items: serializeItems(items),
      contextSplit: contextSplitDone,
      contextWebSplit: contextWebSplitDone,
      tagsSeeded: tagsSeededDone,
    };
  }

  function applyLayout(snap: { root: any; items: any[]; contextSplit: boolean; contextWebSplit?: boolean; tagsSeeded?: boolean }): void {
    contextSplitDone = snap.contextSplit === true;
    contextWebSplitDone = snap.contextWebSplit === true;
    tagsSeededDone = snap.tagsSeeded === true;

    // Load the items (migrate the old combined Context → ContextTree so saved
    // panes don't render empty)
    if (Array.isArray(snap.items)) {
      items.clear();
      snap.items.forEach((item: any) => {
        items.set(item.id, { id: item.id, type: migrateItemType(item.type), title: item.title });
      });
    }

    // Load the root node, running the layout migrations (store/migrations.ts):
    // the one-time context-split / web-split / tags-seed are gated on the persisted
    // flags; dropRetiredTabs is an idempotent sanitizer that runs every load.
    if (snap.root) {
      const newRoot = deserializeNode(snap.root);
      if (!contextSplitDone) ensureWebSibling(newRoot, items);
      if (!contextWebSplitDone) splitWebTabs(newRoot, items);
      dropRetiredTabs(newRoot, items);
      if (!tagsSeededDone) seedTagsView(newRoot, items);
      update(() => newRoot);
    }
    contextSplitDone = true;
    contextWebSplitDone = true;
    tagsSeededDone = true;
    release(getReferencedItemIds());
  }

  /**
   * reset the workspace to the pristine default layout (fresh tabs + panes).
   * Used on vault switch when the target vault has no saved multiplex.json —
   * otherwise the previous vault's layout would carry over. Does NOT touch window
   * size (that's a cross-vault window pref, not part of the in-vault layout)
   */
  function resetLayout(): void {
    applyLayout(DEFAULT_LAYOUT);
  }

  // nodes

  function splitNode(nodeId: string, direction: 'horizontal' | 'vertical', itemId?: string): string | null {
    // the new view's id, captured during the tree rewrite so the caller can focus it.
    let newViewId: string | null = null;
    update(root => {

      function findAndSplit(node: MultiplexNode): MultiplexNode {
        if (node.id === nodeId) {
          // todo: simplify views
          if (node.type === 'fixed') {
            const newSplitId: string = uuidv4();
            const existingFlexRatio: number = node.flexRatio || 100;
            const newFlexRatio: number = existingFlexRatio / 2;
            node.flexRatio = newFlexRatio;
            let newFixedNode: MultiplexNode;
            let children: MultiplexNode[];
            if (node.name === 'Main') {
              newFixedNode = {
                id: uuidv4(),
                name: 'Main',
                type: 'fixed',
                children: [],
                splitDirection: null,
                flexRatio: newFlexRatio,
              };
              children = [newFixedNode, node];
            } else if (node.name === 'SideBar') {
              newFixedNode = {
                id: uuidv4(),
                name: 'SideBar',
                type: 'fixed',
                children: [],
                splitDirection: null,
                flexRatio: newFlexRatio,
              };
              children = [node, newFixedNode];
            } else {
              mlog.error('invalid node name for node of \'fixed\' type:', node.name);
              return node;
            }
            const newSplit: MultiplexNode = {
              id: newSplitId,
              name: 'Split',
              type: 'split',
              splitDirection: direction,
              children: children,
            };
            return newSplit;
          } else if (node.type === 'view') {
            const newEditor: MultiplexNode = {
              id: uuidv4(),
              name: 'View',
              type: 'view',
              activeItemId: itemId || null,
              itemIds: itemId ? [itemId] : [],
              children: [],
            };
            newViewId = newEditor.id;   // caller focuses this new pane
            const newSplitId: string = uuidv4();
            const existingFlexRatio = node.flexRatio || 100;
            const newFlexRatio = existingFlexRatio / 2;
            node.flexRatio = newFlexRatio;
            newEditor.flexRatio = newFlexRatio;
            const newSplit: MultiplexNode = {
              id: newSplitId,
              name: 'Split',
              type: 'split',
              splitDirection: direction,
              children: [node, newEditor],
            };
            return newSplit;
          }
        } else if (node.children) {
          const updatedChildren = node.children.map(child => findAndSplit(child) || child);
          return { ...node, children: updatedChildren };
        }
        return node;
      }

      return findAndSplit(root);
    });
    return newViewId;
  }

  function updateNodeFlexRatio(nodeId: string, newSize: number): void {
    update(root => {

      // note: only meant to update splitters / views flexRatios
      function updateNodeSize(node: MultiplexNode, newSize: number): MultiplexNode {
        if (node.id === nodeId) {
          const updatedNode = { ...node, flexRatio: newSize };
          return updatedNode;
        } else if (node.children && node.children.length > 0) {
          const updatedChildren = node.children.map(child => updateNodeSize(child, newSize));
          return { ...node, children: updatedChildren };
        }
        return node;
      }

      return updateNodeSize(root, newSize);
    });
  }

  // forget the tabs under a node that leaves the tree, so nothing references their docs
  function forgetItems(node: MultiplexNode): void {
    for (const itemId of node.itemIds ?? []) items.delete(itemId);
    for (const child of node.children ?? []) forgetItems(child);
  }

  // the main column always holds a view to open a note into: the last one is emptied in
  // place (its id stays, so the focus pointers stay valid) instead of leaving the tree
  function emptiedView(node: MultiplexNode): MultiplexNode {
    if (node.type === 'view') {
      node.itemIds = [];
      node.activeItemId = null;
      return node;
    }
    return { id: uuidv4(), name: 'View', type: 'view', children: [], activeItemId: null, itemIds: [], flexRatio: node.flexRatio };
  }

  /** close a pane: its tabs are forgotten, and it leaves the tree unless it is the main column's last view */
  const rmNode = (nodeId: string): void => {
    update(root => {
      const target: MultiplexNode | null = findNode(root, nodeId);
      if (!target) return root;
      forgetItems(target);
      const parent: MultiplexNode | null = findParent(root, nodeId);
      if (parent && parent.type === 'fixed' && parent.name === 'Main' && parent.children.length === 1) {
        parent.children = [emptiedView(target)];
        return root;
      }

      const rmNodeFromTree = (node: MultiplexNode): MultiplexNode | null => {
        if (node.id === nodeId) {
          return null;
        }
        node.children = node.children.map(child => rmNodeFromTree(child)).filter(Boolean) as MultiplexNode[];
        return node;
      };

      function postRemovalAdjustment(node: MultiplexNode): MultiplexNode {
        if (node.type === 'split' && node.children && node.children.length === 1) {
          // Assign the flexRatio of the parent split node to the remaining child node
          const remainingChild = node.children[0];
          remainingChild.flexRatio = node.flexRatio;
          return remainingChild;
        }
        if (node.children) {
          node.children = node.children.map(child => postRemovalAdjustment(child));
        }
        return node;
      }

      let updatedRoot = rmNodeFromTree(root);
      if (updatedRoot !== null) {
        updatedRoot = postRemovalAdjustment(updatedRoot);
      } else {
        updatedRoot = defaultRootNode;
      }
      return updatedRoot;
    });
    release(getReferencedItemIds());
  };

  // node + item

  const moveItemsInsertIntoNode = (sourceNodeIds: string[], targetNodeId: string, itemIds: string[], insertIdx: number): void => {
    update(state => {
      // Find all source nodes
      const sourceNodes: MultiplexNode[] = sourceNodeIds.map(id => findNode(state, id)).filter(Boolean) as MultiplexNode[];
      const targetNode: MultiplexNode | null = findNode(state, targetNodeId);

      if (targetNode && sourceNodes.length > 0) {
        // Initialize itemIds array if needed
        if (!targetNode.itemIds) {
          targetNode.itemIds = [];
        }

        const newItems: string[] = [];
        // Remove items from source nodes
        sourceNodes.forEach(sourceNode => {
          itemIds.forEach(itemId => {
            if (sourceNode.itemIds) {
              const index = sourceNode.itemIds.indexOf(itemId);
              if (index !== -1) {
                sourceNode.itemIds.splice(index, 1);
                newItems.push(itemId);
              }
            }
          });
        });

        // Insert items at the specified index
        targetNode.itemIds.splice(insertIdx, 0, ...newItems);

        // Set the first dropped item as active
        if (newItems.length > 0) {
          targetNode.activeItemId = newItems[0];
        }

        // Clean up source nodes: collapse if emptied, else re-point a stale active tab.
        sourceNodes.forEach(sourceNode => {
          if (sourceNode.itemIds && sourceNode.itemIds.length === 0) {
            sourceNode.activeItemId = null;
            state = removeEmptyNode(state, sourceNode.id);
          } else if (sourceNode.itemIds && sourceNode.activeItemId != null && itemIds.includes(sourceNode.activeItemId)) {
            // the moved item WAS this pane's active tab, but the pane still has tabs →
            // activate a remaining one, else the pane keeps rendering the moved (now
            // absent) item's content ("removed the tab but left the content there").
            sourceNode.activeItemId = sourceNode.itemIds[sourceNode.itemIds.length - 1];
          }
        });
      }
      return state;
    });
  };

  function moveItemsSplitNode(
    targetNodeId: string,
    sourceNodeIds: string[],
    itemIds: string[],
    direction: 'top' | 'bottom' | 'left' | 'right',
  ) {
    update(root => {

      const targetNode = findNode(root, targetNodeId);
      if (targetNode) {
        // Check if targetNode is the only node with a single item
        if (sourceNodeIds.length === 1 && sourceNodeIds[0] === targetNodeId && targetNode.itemIds!.length === 1) {
          mlog.warn('cannot split or drop the last item on itself');
          return { ...root };
        }
        const newNode: MultiplexNode = {
          id: uuidv4(),
          type: 'view',
          name: 'View', // todo 'Editor'?
          splitDirection: null,
          // flexRatio: 100,
          flexRatio: 50,
          activeItemId: itemIds[0],
          itemIds: itemIds,
          children: [],
        };
        // Remove itemIds from source nodes and handle empty nodes
        sourceNodeIds.forEach(sourceNodeId => {
          const sourceNode = findNode(root, sourceNodeId);
          if (sourceNode && sourceNode.itemIds) {
            const sourceItemIds: string[] = sourceNode.itemIds;
            itemIds.forEach(itemId => {
              const index = sourceItemIds.indexOf(itemId);
              if (index !== -1) {
                sourceItemIds.splice(index, 1);
              }
            });
            if (sourceNode.itemIds.length === 0) {
              sourceNode.activeItemId = null;
            } else {
              sourceNode.activeItemId = sourceNode.itemIds[0];
            }
            root = removeEmptyNode(root, sourceNodeId);
          }
        });
        const targetNodeParent: MultiplexNode | null = findParent(root, targetNodeId);
        if (targetNodeParent) {
          const targetNodeIndex = targetNodeParent.children.findIndex(child => child.id === targetNodeId);
          const splitNode: MultiplexNode = {
            id: uuidv4(),
            type: 'split',
            name: 'Split',
            activeItemId: '',
            itemIds: [],
            splitDirection: direction === 'top' || direction === 'bottom' ? 'horizontal' : 'vertical',
            children: direction === 'top' || direction === 'left' ? [newNode, targetNode] : [targetNode, newNode],
          };
          targetNodeParent.children.splice(targetNodeIndex, 1, splitNode);
        } else {
          mlog.error('no parent found');
          // root = {
          //   id: root.id,
          //   type: 'split',
          //   activeItemId: '',
          //   itemIds: [],
          //   splitDirection: direction === 'top' || direction === 'bottom' ? 'horizontal' : 'vertical',
          //   children: direction === 'top' || direction === 'left' ? [newNode, targetNode] : [targetNode, newNode]
          // };
        }
        targetNode.flexRatio = 50;
      }
      return root;
    });
  };

  // items

  const setActiveItem = (nodeId: string, itemId: string) => {
    // Tab-switch nav entry point. Time from here to the next paint so the per-nav cost
    // (this update + the synchronous derive fan-out across every open view) is visible on
    // the perf channel (gated by log-perf mode, off in normal use).
    timeSwitch('tab switch');
    update(root => {

      const updateNode = (node: MultiplexNode): MultiplexNode => {
        if (node.id === nodeId) {
          // spreader (...) triggers svelte's reactivity
          return { ...node, activeItemId: itemId };
        } else if (node.children) {
          const updatedChildren = node.children.map(updateNode);
          if (updatedChildren !== node.children) {
            // spreader (...) triggers svelte's reactivity
            return { ...node, children: updatedChildren };
          }
        }
        return node;
      };

      const updatedRoot = updateNode(root);
      return updatedRoot;
    });
  };

  const addItem = (
    nodeId: string,
    id: string,
    type: string = 'Editor',
    title: string = 'Untitled',
  ): boolean => {
    let success = false;

    update(state => {
      const node = findNode(state, nodeId);

      // Only allow adding items to 'view' type nodes
      if (node && (node.type === 'view') && node.itemIds) {
        // Add the item if it's not already there
        if (!node.itemIds.includes(id)) {
          node.itemIds.push(id);
        }

        // Set as active item
        node.activeItemId = id;

        // Register in the items map
        items.set(id, { id, type, title });

        success = true;
      } else {
        const reason = !node ? 'Node not found' : 'Node is not a view type';
        mlog.warn(`failed to add item ${id} to node ${nodeId}: ${reason}`);
      }

      return state;
    });

    return success;
  };

  const rmItem = (nodeId: string, itemId: string, opts: CloseItemOpts = { reopen: true }): void => {
    // capture item info before removing for reopen support
    const item = items.get(itemId);
    if (item && opts.reopen && reopenable(itemId)) {
      const node = findNode(getRoot(), nodeId);
      const tabIndex = node?.itemIds ? node.itemIds.indexOf(itemId) : -1;
      closedTabs.push({
        itemId,
        nodeId,
        type: (item as any).type || 'Editor',
        title: (item as any).title,
        tabIndex: tabIndex >= 0 ? tabIndex : 0,
      });
      if (closedTabs.length > MAX_CLOSED_TABS) {
        closedTabs.shift();
      }
    }

    update(state => {
      const node = findNode(state, nodeId);
      if (node && node.itemIds) {
        const index = node.itemIds.indexOf(itemId);
        if (index !== -1) {
          node.itemIds.splice(index, 1);
        }

        // the tab after the closed one takes focus; the tab before it, when the last one closed
        if (node.activeItemId === itemId) {
          const next: number = Math.min(Math.max(index, 0), node.itemIds.length - 1);
          node.activeItemId = node.itemIds[next] ?? null;
        }

        items.delete(itemId);

        if (node.itemIds.length === 0) {
          state = removeEmptyNode(state, nodeId);
        }
      }
      return state;
    });
    // a closed tab kept for reopen stays referenced; one closed with reopen off, one the reopenable
    // dep refused, or the one the buffer just dropped, is let go
    release(getReferencedItemIds());
  };

  /**
   * let go of the closed tabs the reopenable dep now refuses (their file is gone and their
   * text is saved, so there is nothing to reopen): they leave the reopen buffer and their docs
   * are released. Run at the delete trigger (createMarkDeleted), once the docs are flagged
   */
  const dropUnreopenable = (): void => {
    const kept: ClosedTab[] = closedTabs.filter((closed: ClosedTab): boolean => reopenable(closed.itemId));
    if (kept.length === closedTabs.length) return;
    closedTabs.splice(0, closedTabs.length, ...kept);
    release(getReferencedItemIds());
  };

  /** reopen the most recently closed tab. Returns the closed tab info or null */
  const reopenLastClosed = (): ClosedTab | null => {
    const entry = closedTabs.pop();
    if (!entry) return null;

    // find a target node: prefer the original, fall back to any view node with an editor
    const root = getRoot();
    let targetNode = findNode(root, entry.nodeId);
    if (!targetNode || targetNode.type !== 'view') {
      targetNode = findFirstNodeWithViewType('Editor') || null;
    }
    // last resort: find any view node
    if (!targetNode) {
      const allIds = getAllNodeIds();
      for (const id of allIds) {
        const n = findNode(root, id);
        if (n && n.type === 'view') { targetNode = n; break; }
      }
    }
    if (!targetNode) return null;

    // add the item back
    addItem(targetNode.id, entry.itemId, entry.type, entry.title || 'Untitled');

    // move it to the original tab position
    const isOriginalNode = targetNode.id === entry.nodeId;
    if (isOriginalNode && entry.tabIndex >= 0) {
      update(state => {
        const node = findNode(state, targetNode!.id);
        if (node && node.itemIds) {
          // remove from end (where addItem put it)
          const currentIdx = node.itemIds.indexOf(entry.itemId);
          if (currentIdx !== -1) {
            node.itemIds.splice(currentIdx, 1);
            // insert at original position (clamped to current length)
            const insertAt = Math.min(entry.tabIndex, node.itemIds.length);
            node.itemIds.splice(insertAt, 0, entry.itemId);
          }
        }
        return state;
      });
    }

    return entry;
  };

  // abstract helpers

  function hasInMultiplex(root: MultiplexNode, nodeId: string): boolean {

    function search(node: MultiplexNode): boolean {
      if (node.id === nodeId) {
        return true;
      }
      if (node.children) {
        for (const child of node.children) {
          if (search(child)) {
            return true;
          }
        }
      }
      return false;
    }

    return search(root);
  }

  function removeEmptyNode(root: MultiplexNode, nodeId: string): MultiplexNode {
    const node: MultiplexNode | null = findNode(root, nodeId);
    if (node && node.itemIds && node.itemIds.length === 0) {
      const parentNode: MultiplexNode | null = findParent(root, nodeId);
      if (parentNode) {
        const nodeIndex = parentNode.children.findIndex(child => child.id === nodeId);
        const isMainNode: boolean = (parentNode.type === 'fixed') && (parentNode.name === 'Main');
        const isLastNode = isMainNode && (parentNode.children.length === 1);
        if (!isLastNode) {
          // Remove the empty node
          parentNode.children.splice(nodeIndex, 1);
          // Check if the parent node is now a split node with only one child
          if (parentNode.children.length === 1 && parentNode.type === 'split') {
            // Promote the remaining child to replace the parent split node
            const remainingChild = parentNode.children[0];
            const grandParentNode: MultiplexNode | null = findParent(root, parentNode.id);
            if (grandParentNode) {
              const parentIndex = grandParentNode.children.findIndex(child => child.id === parentNode.id);
              grandParentNode.children.splice(parentIndex, 1, remainingChild);
            } else {
              // If there's no grandparent, the remaining child becomes the new root
              return remainingChild;
            }
          }
        }
      }
    }

    return root;
  }

  // debug

  function printFlexRatios() {
    let result: string = 'Multiplex Tree Flex Ratios:\n';

    update(root => {

      function buildFlexRatiosString(node: MultiplexNode, level: number = 0) {
        let indent = '';
        for (let i = 0; i < level; i++) {
          indent += '  ';
        }
        result += `${indent}${node.name} (${node.type}): ${node.flexRatio}\n`;
        if (node.children) {
          result += `${indent}  Children:\n`;
          node.children.forEach(child => buildFlexRatiosString(child, level + 2));
        }
      }

      buildFlexRatiosString(root);
      return root;
    });

    return result;
  }

  /**
   * itemIds whose docs should be retained: every live tab item plus the reopen
   * buffer, so a closed tab can be reopened without its doc having been pruned
   */
  const getReferencedItemIds = (): Set<string> => {
    const ids = new Set<string>(items.keys());
    for (const t of closedTabs) ids.add(t.itemId);
    return ids;
  };

  // final object

  return {
    // default
    subscribe,
    // init
    init,
    // get
    getNode,
    getItemType,
    getRootNode: () => getRoot(),
    getAllNodeIds,
    // find
    findNode: (nodeId: string) => findNode(getRoot(), nodeId),
    findParent: (nodeId: string) => findParent(getRoot(), nodeId),
    findFirstNodeWithViewType,
    // checks
    hasNode,
    hasItem,
    isDescendentOfFixed,
    // (de)serialization (to localstorage)
    deserialize: () => deserializeNode(getRoot()),
    serialize: () => serializeNode(getRoot()),
    // layout snapshot/apply — persistence is orchestrated by the workspace
    // assembly (gui/workspace/workspace.ts), not the model
    snapshotLayout,
    applyLayout,
    resetLayout,
    // window size (persisted in multiplex.json)
    getWindowSize: (): { w: number; h: number } | null => windowSize,
    setWindowSize: (w: number, h: number): void => { windowSize = { w, h }; },
    // fullscreen state (persisted in multiplex.json), restored on vault open
    getWindowFullscreen: (): boolean => windowFullscreen,
    setWindowFullscreen: (fs: boolean): void => { windowFullscreen = fs; },
    // nodes
    splitNode, // add node
    updateNodeFlexRatio,
    rmNode,
    // node + item
    moveItemsInsertIntoNode,
    moveItemsSplitNode,
    // tabs
    setActiveItem,
    findNodeWithItem,
    addItem,
    rmItem,
    dropUnreopenable,
    reopenLastClosed,
    setItemType,
    // debug
    printFlexRatios,
  };
}

// Instance created by store/index.ts — do not instantiate here
