import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Store, Package, ClipboardList, Globe } from "lucide-react";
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

const StoreMap = ({ storeId, storeName, activeAisles, aisleItemCounts }: StoreMapProps) => {
  const queryClient = useQueryClient();
  const [selectedAisle, setSelectedAisle] = useState<{ number: number; items: string[] } | null>(null);
  const [isPublishing, setIsPublishing] = useState(false);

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

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  // Group items by aisle
  const aisles = (aisleMap ?? []).reduce<Record<number, string[]>>((acc, item) => {
    if (!acc[item.aisle_number]) acc[item.aisle_number] = [];
    acc[item.aisle_number].push(item.item_name);
    return acc;
  }, {});

  const sortedAisles = Object.entries(aisles)
    .map(([num, items]) => ({ number: parseInt(num), items: items.sort() }))
    .sort((a, b) => a.number - b.number);

  if (sortedAisles.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center">
        <Store className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
        <p className="text-sm text-muted-foreground">No aisle data for {storeName} yet</p>
      </div>
    );
  }

  // Layout: two columns of aisles with a "walkway" in between
  const half = Math.ceil(sortedAisles.length / 2);
  const leftAisles = sortedAisles.slice(0, half);
  const rightAisles = sortedAisles.slice(half);
  const maxRows = Math.max(leftAisles.length, rightAisles.length);

  return (
    <>
      <p className="mb-3 text-xs text-muted-foreground">
        <span className="font-semibold text-foreground">{storeName}</span> — tap an aisle to see items
      </p>

      {/* Store floor plan */}
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
        {/* Entrance label */}
        <div className="mb-3 flex justify-center">
          <span className="rounded-md bg-muted px-3 py-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
            Entrance
          </span>
        </div>

        {/* Grid */}
        <div className="flex gap-3">
          {/* Left column */}
          <div className="flex flex-1 flex-col gap-2">
            {leftAisles.map((aisle) => {
              const isActive = activeAisles?.has(aisle.number);
              const counts = aisleItemCounts?.[aisle.number];
              return (
                <button
                  key={aisle.number}
                  onClick={() => setSelectedAisle(aisle)}
                  className={`group relative flex h-24 w-full items-center justify-center rounded-md border-2 transition-all active:scale-[0.98] ${
                    isActive
                      ? "animate-pulse border-primary bg-primary/20 shadow-[0_0_12px_hsl(var(--primary)/0.4)]"
                      : "border-primary/20 bg-primary/5 hover:border-primary hover:bg-primary/10"
                  }`}
                >
                  <div className="flex flex-col items-center gap-1 text-center">
                    <div className={`text-xs font-bold text-primary`}>Aisle {aisle.number}</div>
                    {counts && counts.remaining > 0 ? (
                      <div className="flex items-center gap-1 rounded-full bg-primary/15 px-1.5 py-0.5">
                        <ClipboardList className="h-3 w-3 text-primary" />
                        <span className="text-[10px] font-semibold text-primary">{counts.remaining} left</span>
                      </div>
                    ) : (
                      <div className="text-[10px] text-muted-foreground">{aisle.items.length} items</div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Walkway */}
          <div className="flex w-10 flex-col items-center justify-center">
            <div className="h-full w-px border-l border-dashed border-muted-foreground/30" />
          </div>

          {/* Right column */}
          <div className="flex flex-1 flex-col gap-2">
            {rightAisles.map((aisle) => {
              const isActive = activeAisles?.has(aisle.number);
              const counts = aisleItemCounts?.[aisle.number];
              return (
                <button
                  key={aisle.number}
                  onClick={() => setSelectedAisle(aisle)}
                  className={`group relative flex h-24 w-full items-center justify-center rounded-md border-2 transition-all active:scale-[0.98] ${
                    isActive
                      ? "animate-pulse border-primary bg-primary/20 shadow-[0_0_12px_hsl(var(--primary)/0.4)]"
                      : "border-primary/20 bg-primary/5 hover:border-primary hover:bg-primary/10"
                  }`}
                >
                  <div className="flex flex-col items-center gap-1 text-center">
                    <div className="text-xs font-bold text-primary">Aisle {aisle.number}</div>
                    {counts && counts.remaining > 0 ? (
                      <div className="flex items-center gap-1 rounded-full bg-primary/15 px-1.5 py-0.5">
                        <ClipboardList className="h-3 w-3 text-primary" />
                        <span className="text-[10px] font-semibold text-primary">{counts.remaining} left</span>
                      </div>
                    ) : (
                      <div className="text-[10px] text-muted-foreground">{aisle.items.length} items</div>
                    )}
                  </div>
                </button>
              );
            })}
            {/* Fill empty slots to keep alignment */}
            {Array.from({ length: maxRows - rightAisles.length }).map((_, i) => (
              <div key={`empty-${i}`} className="h-16" />
            ))}
          </div>
        </div>

        {/* Checkout label */}
        <div className="mt-3 flex justify-center">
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
              const { error } = await supabase
                .from("stores")
                .update({ published: true })
                .eq("id", storeId);
              setIsPublishing(false);
              if (error) {
                toast.error("Failed to publish store");
                return;
              }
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
