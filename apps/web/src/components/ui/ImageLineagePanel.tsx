// apps/web/src/components/ui/ImageLineagePanel.tsx
//
// Read-only display for image lineage chains built by buildImageLineageChains.
// Receives chains as props — no store dependency — so it's testable in isolation.

import { useEffect, useState } from "react";
import { getBlobAsObjectURL } from "../../lib/blobStore.ts";
import type { LineageNode } from "../../lib/imageLineage.ts";
import type { ContentPiece } from "@reelchain/shared";

interface Props {
  chains: LineageNode[][];
  orphans: LineageNode[];
  piece: ContentPiece;
}

export function ImageLineagePanel({ chains, orphans }: Props) {
  return (
    <div className="border-2 border-ink/10 bg-ink/[0.02] p-4 space-y-4">
      <div className="label-eyebrow text-ink/50">Image lineage chains</div>
      {chains.map((chain, i) => (
        <ChainRow key={i} chain={chain} />
      ))}
      {orphans.length > 0 && (
        <>
          <div className="label-eyebrow text-ink/40">Orphaned (parent removed)</div>
          <div className="flex flex-wrap gap-3">
            {orphans.map((node) => (
              <OrphanCard key={node.slotKey} node={node} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function ChainRow({ chain }: { chain: LineageNode[] }) {
  return (
    <div className="flex items-center gap-2 flex-wrap">
      {chain.map((node, idx) => (
        <div key={node.slotKey} className="flex items-center gap-2">
          <NodeCard node={node} />
          {idx < chain.length - 1 && (
            <span className="font-mono text-ink/40 text-sm select-none">→</span>
          )}
        </div>
      ))}
    </div>
  );
}

function NodeCard({ node }: { node: LineageNode }) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    const ref = node.vs.imageRef;
    if (ref) {
      getBlobAsObjectURL(ref).then((u) => {
        if (cancelled) {
          if (u) URL.revokeObjectURL(u);
          return;
        }
        url = u;
        setThumbUrl(u);
      });
    }
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [node.vs.imageRef]);

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="w-16 h-16 border-2 border-ink/30 overflow-hidden bg-ink/5 flex items-center justify-center">
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={`Scene ${node.sceneIndex} ${node.pane}`}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full border-2 border-dashed border-ink/20" />
        )}
      </div>
      <div className="font-mono text-[10px] text-ink/50 whitespace-nowrap">
        #{String(node.sceneIndex).padStart(2, "0")} · {node.pane.slice(0, 3)}
      </div>
    </div>
  );
}

function OrphanCard({ node }: { node: LineageNode }) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    const ref = node.vs.imageRef;
    if (ref) {
      getBlobAsObjectURL(ref).then((u) => {
        if (cancelled) {
          if (u) URL.revokeObjectURL(u);
          return;
        }
        url = u;
        setThumbUrl(u);
      });
    }
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [node.vs.imageRef]);

  return (
    <div className="flex flex-col items-center gap-1 opacity-60">
      <div className="w-16 h-16 border-2 border-dashed border-ink/30 overflow-hidden bg-ink/5 flex items-center justify-center">
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={`Scene ${node.sceneIndex} ${node.pane} (orphan)`}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full border-2 border-dashed border-ink/20" />
        )}
      </div>
      <div className="font-mono text-[10px] text-ink/50 whitespace-nowrap">
        #{String(node.sceneIndex).padStart(2, "0")} · {node.pane.slice(0, 3)}
      </div>
      <div className="font-mono text-[9px] text-ink/40 whitespace-nowrap">
        parent removed
      </div>
    </div>
  );
}
