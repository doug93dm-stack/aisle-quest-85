import { useState, useRef, useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Store, Package, ClipboardList, Globe, Lock, Unlock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

interface StoreMapProps {
  storeId: string;
  storeName: string;
  activeAisles?: Set<number>;
  aisleItemCounts?: Record<number, { total: number; remaining: number }>;
}

interface AislePosition {
  aisle_number: number;
  x: number;
  y: number;
}

const AISLE_W = 90;
const AISLE_H = 120;
const CANVAS_W = 380;
const CANVAS_H = 500;

const StoreMap = ({ storeId, storeName, activeAisles, aisleItemCounts }: StoreMapProps) => {
  const queryClient = useQueryClient();
  const [selectedAisle, setSelectedAisle] = useState<{ number: number; items: string[] } | null>(null);
  const [isPublishing, setIsPublishing] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [localPositions, setLocalPositions] = useState<Record<number, { x: number; y: number }>>({});
  const canvasRef = useRef<HTMLDivElement>(null);

  const { data: storeData } = useQuery({
    queryKey: ["store-detail", storeId],
    queryFn: async () => {
      const { data, error } = await supabase.from("stores").select("*").eq("id", storeId).single();
      if (error) throw error;
      return data;
    },
  });

  const { data: aisleMap, isLoading } = useQuery({
    queryKey: ["aisle-map", storeId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("aisle_map")
        .select("*")
        .eq("store_id", storeId)
        .order("aisle_number");
      if (error) throw error;
      return data;
    },
  });

  const { data: savedPositions } = useQuery({
    queryKey: ["aisle-positions", storeId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("aisle_positions")
        .select("*")
        .eq("store_id", storeId);
      if (error) throw error;
      return data as AislePosition[];
    },
  });

  // Group items by aisle
  const aisles = (aisleMap ?? []).reduce<Record<number, string[]>>((acc, item) => {
    if (!acc[item.aisle_number]) acc[item.aisle_number] = [];
    acc[item.aisle_number].push(item.item_name);
    return acc;
  }, {});

  const sortedAisles = Object.entries(aisles)
    .map(([num, items]) => ({ number: parseInt(num), items: items.sort() }))
    .sort((a, b) => a.number - b.number);

  // Generate default grid positions
  const getDefaultPositions = useCallback(() => {
    const positions: Record<number, { x: number; y: number }> = {};
    const cols = 2;
    const gapX = (CANVAS_W - cols * AISLE_W) / (cols + 1);
    const gapY = 16;
    sortedAisles.forEach((aisle, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      positions[aisle.number] = {
        x: gapX + col * (AISLE_W + gapX),
        y: 40 + row * (AISLE_H + gapY),
      };
    });
    return positions;
  }, [sortedAisles]);

  // Merge saved positions with defaults
  useEffect(() => {
    const defaults = getDefaultPositions();
    const merged = { ...defaults };
    (savedPositions ?? []).forEach((p) => {
      merged[p.aisle_number] = { x: p.x, y: p.y };
    });
    setLocalPositions(merged);
  }, [savedPositions, getDefaultPositions]);

  const handlePointerDown = useCallback(
    (aisleNum: number, e: React.PointerEvent) => {
      if (!editMode) return;
      e.preventDefault();
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;
      const pos = localPositions[aisleNum];
      setDragOffset({
        x: e.clientX - rect.left - (pos?.x ?? 0),
        y: e.clientY - rect.top - (pos?.y ?? 0),
      });
      setDragging(aisleNum);
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    [editMode, localPositions]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (dragging === null) return;
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;
      const x = Math.max(0, Math.min(CANVAS_W - AISLE_W, e.clientX - rect.left - dragOffset.x));
      const y = Math.max(0, Math.min(CANVAS_H - AISLE_H, e.clientY - rect.top - dragOffset.y));
      setLocalPositions((prev) => ({ ...prev, [dragging]: { x, y } }));
    },
    [dragging, dragOffset]
  );

  const handlePointerUp = useCallback(() => {
    setDragging(null);
  }, []);

  const savePositions = async () => {
    const upserts = Object.entries(localPositions).map(([aisleNum, pos]) => ({
      store_id: storeId,
      aisle_number: parseInt(aisleNum),
      x: pos.x,
      y: pos.y,
    }));

    for (const row of upserts) {
      const { error } = await supabase
        .from("aisle_positions")
        .upsert(row, { onConflict: "store_id,aisle_number" });
      if (error) {
        toast.error("Failed to save layout");
        return;
      }
    }
    await queryClient.invalidateQueries({ queryKey: ["aisle-positions", storeId] });
    toast.success("Floor plan layout saved!");
    setEditMode(false);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (sortedAisles.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center">
        <Store className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
        <p className="text-sm text-muted-foreground">No aisle data for {storeName} yet</p>
      </div>
    );
  }

  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">{storeName}</span> — {editMode ? "drag aisles to rearrange" : "tap an aisle to see items"}
        </p>
        <Button
          variant={editMode ? "default" : "outline"}
          size="sm"
          className="gap-1.5 text-xs"
          onClick={() => {
            if (editMode) {
              savePositions();
            } else {
              setEditMode(true);
            }
          }}
        >
          {editMode ? (
            <>
              <Lock className="h-3.5 w-3.5" />
              Save Layout
            </>
          ) : (
            <>
              <Unlock className="h-3.5 w-3.5" />
              Edit Layout
            </>
          )}
        </Button>
      </div>

      {/* Floor plan canvas */}
      <div
        ref={canvasRef}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className="relative rounded-xl border border-border bg-card shadow-sm overflow-hidden"
        style={{ width: CANVAS_W, height: Math.max(CANVAS_H, sortedAisles.length * 70), touchAction: editMode ? "none" : "auto" }}
      >
        {/* Entrance label */}
        <div className="absolute left-1/2 top-2 -translate-x-1/2">
          <span className="rounded-md bg-muted px-3 py-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
            Entrance
          </span>
        </div>

        {/* Aisle boxes */}
        {sortedAisles.map((aisle) => {
          const pos = localPositions[aisle.number] ?? { x: 0, y: 0 };
          const isActive = activeAisles?.has(aisle.number);
          const counts = aisleItemCounts?.[aisle.number];
          return (
            <div
              key={aisle.number}
              onPointerDown={(e) => handlePointerDown(aisle.number, e)}
              onClick={() => {
                if (!editMode && dragging === null) setSelectedAisle(aisle);
              }}
              className={`absolute flex flex-col items-center justify-center rounded-md border-2 transition-shadow select-none ${
                editMode
                  ? "cursor-grab active:cursor-grabbing border-dashed border-primary/40 bg-primary/10"
                  : isActive
                  ? "animate-pulse border-primary bg-primary/20 shadow-[0_0_12px_hsl(var(--primary)/0.4)] cursor-pointer"
                  : "border-primary/20 bg-primary/5 hover:border-primary hover:bg-primary/10 cursor-pointer"
              }`}
              style={{
                width: AISLE_W,
                height: AISLE_H,
                left: pos.x,
                top: pos.y,
                zIndex: dragging === aisle.number ? 50 : 1,
              }}
            >
              <div className="text-xs font-bold text-primary">Aisle {aisle.number}</div>
              {counts && counts.remaining > 0 ? (
                <div className="mt-1 flex items-center gap-1 rounded-full bg-primary/15 px-1.5 py-0.5">
                  <ClipboardList className="h-3 w-3 text-primary" />
                  <span className="text-[10px] font-semibold text-primary">{counts.remaining} left</span>
                </div>
              ) : (
                <div className="mt-1 text-[10px] text-muted-foreground">{aisle.items.length} items</div>
              )}
            </div>
          );
        })}

        {/* Checkout label */}
        <div className="absolute bottom-2 left-1/2 -translate-x-1/2">
          <span className="rounded-md bg-muted px-3 py-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
            Checkout
          </span>
        </div>
      </div>

      {/* Publish button */}
      <div className="mt-4 flex justify-center">
        {storeData?.published ? (
          <div className="flex items-center gap-2 rounded-full bg-primary/10 px-4 py-2 text-sm font-medium text-primary">
            <Globe className="h-4 w-4" />
            This store is published & visible to all users
          </div>
        ) : (
          <Button
            onClick={async () => {
              setIsPublishing(true);
              const { error } = await supabase.from("stores").update({ published: true }).eq("id", storeId);
              setIsPublishing(false);
              if (error) { toast.error("Failed to publish store"); return; }
              await queryClient.invalidateQueries({ queryKey: ["store-detail", storeId] });
              toast.success(`${storeName} is now published and visible to all users!`);
            }}
            disabled={isPublishing || sortedAisles.length === 0}
            className="gap-2"
          >
            <Globe className="h-4 w-4" />
            {isPublishing ? "Publishing..." : "Publish This Store"}
          </Button>
        )}
      </div>

      {/* Aisle detail dialog */}
      <Dialog open={!!selectedAisle} onOpenChange={(open) => !open && setSelectedAisle(null)}>
        <DialogContent className="max-w-xs">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Package className="h-5 w-5 text-primary" />
              Aisle {selectedAisle?.number}
            </DialogTitle>
            <DialogDescription>
              {selectedAisle?.items.length} items in this aisle
            </DialogDescription>
          </DialogHeader>
          <div className="flex max-h-60 flex-wrap gap-1.5 overflow-y-auto">
            {selectedAisle?.items.map((item) => (
              <span
                key={item}
                className="inline-flex items-center rounded-md bg-secondary px-2.5 py-1 text-xs capitalize text-secondary-foreground"
              >
                {item}
              </span>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default StoreMap;
