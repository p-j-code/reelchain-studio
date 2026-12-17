// apps/web/src/lib/imageLineage.ts
//
// Pure lineage-chain builder for the "Generate next from this" feature.
// No React, no DOM, no store — importable by smoke tests under tsx.

import type { Scene, VisualSource } from "@reelchain/shared";

export type LineageNode = {
  slotKey: string;
  sceneId: string;
  pane: "primary" | "secondary" | "tertiary";
  vs: VisualSource;
  sceneIndex: number;
};

export type ImageLineageResult = {
  chains: LineageNode[][];
  orphans: LineageNode[];
};

const PANES = ["primary", "secondary", "tertiary"] as const;
const MAX_DEPTH = 50;

/**
 * Builds all image lineage chains from the piece's scenes.
 *
 * A chain is a sequence [root, child, grandchild, ...] where each
 * member's parentAssetId points to the prior member's slotKey.
 * Chains of length 1 (a lone ai_image with no parent AND no children)
 * are NOT returned — only chains ≥ 2.
 *
 * Cycle-safe: a node that would create a cycle is treated as a root.
 */
export function buildImageLineageChains(
  pieceId: string,
  scenes: Scene[],
): ImageLineageResult {
  // Step 1: collect all image-kind nodes
  const nodeMap = new Map<string, LineageNode>();
  for (const scene of scenes) {
    for (const pane of PANES) {
      const vs = scene[pane] as VisualSource | undefined;
      if (!vs) continue;
      if (vs.kind !== "ai_image" && vs.kind !== "stock_image") continue;
      const slotKey = `${pieceId}/scene-${scene.id}-${pane}`;
      nodeMap.set(slotKey, {
        slotKey,
        sceneId: scene.id,
        pane,
        vs,
        sceneIndex: scene.index,
      });
    }
  }

  // Step 2: build child map (parentSlotKey → children)
  const childMap = new Map<string, LineageNode[]>();
  for (const node of nodeMap.values()) {
    const parentKey = node.vs.parentAssetId;
    if (!parentKey) continue;
    if (!childMap.has(parentKey)) childMap.set(parentKey, []);
    childMap.get(parentKey)!.push(node);
  }

  // Step 3: find roots — nodes that have children but no parent (or a dangling parent)
  const roots: LineageNode[] = [];
  const orphans: LineageNode[] = [];
  for (const node of nodeMap.values()) {
    const parentKey = node.vs.parentAssetId;
    const hasChildren = childMap.has(node.slotKey);
    const isRoot = !parentKey || !nodeMap.has(parentKey);
    if (isRoot && hasChildren) {
      roots.push(node);
    } else if (parentKey && !nodeMap.has(parentKey) && !hasChildren) {
      // Dangling parent, no children — unreachable from any chain head.
      orphans.push(node);
    }
  }

  // Step 4: walk each root to build its chain (cycle-safe).
  // Each leaf path is emitted as a separate chain, so a shared parent
  // with two children produces two chains rather than one flat chain.
  const chains: LineageNode[][] = [];

  function walk(
    node: LineageNode,
    chain: LineageNode[],
    visited: Set<string>,
  ): void {
    if (chain.length >= MAX_DEPTH) return;
    const current = [...chain, node];
    const children = childMap.get(node.slotKey) ?? [];
    let hasUnvisitedChild = false;
    for (const child of children) {
      if (visited.has(child.slotKey)) continue;
      hasUnvisitedChild = true;
      visited.add(child.slotKey);
      walk(child, current, visited);
    }
    if (!hasUnvisitedChild && current.length >= 2) {
      chains.push(current);
    }
  }

  for (const root of roots) {
    const visited = new Set<string>([root.slotKey]);
    walk(root, [], visited);
  }

  // Sort by root scene index ascending
  chains.sort((a, b) => a[0].sceneIndex - b[0].sceneIndex);
  orphans.sort((a, b) => a.sceneIndex - b.sceneIndex);

  return { chains, orphans };
}

/**
 * Resolves a slot key (e.g. "${pieceId}/scene-${sceneId}-primary") to the
 * actual blob key stored in the owning pane's `imageRef`. Necessary because
 * `parentAssetId` is a slot identity, not a blob key — they diverge when the
 * parent image was attached via orphan drag-drop (which sets imageRef to a
 * content-addressed key, not the slot key).
 *
 * Returns null when no pane matches the slot key, or when the matched pane
 * has no imageRef (not yet uploaded).
 */
export function resolveSlotKeyToImageRef(
  pieceId: string,
  slotKey: string,
  scenes: Scene[],
): string | null {
  for (const scene of scenes) {
    for (const pane of PANES) {
      if (`${pieceId}/scene-${scene.id}-${pane}` !== slotKey) continue;
      const vs = scene[pane] as VisualSource | undefined;
      return vs?.imageRef ?? null;
    }
  }
  return null;
}
