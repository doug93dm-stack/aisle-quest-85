import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Store, Package } from "lucide-react";

interface StoreMapProps {
  storeId: string;
  storeName: string;
}

const StoreMap = ({ storeId, storeName }: StoreMapProps) => {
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

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        <span className="font-semibold text-foreground">{storeName}</span> — {aisleMap?.length ?? 0} items mapped
      </p>
      <div className="grid grid-cols-2 gap-3">
        {sortedAisles.map((aisle) => (
          <div
            key={aisle.number}
            className="rounded-xl border border-border bg-card p-3 shadow-sm"
          >
            <div className="mb-2 flex items-center gap-2">
              <span className="inline-flex items-center rounded-md bg-primary px-2 py-0.5 text-xs font-bold text-primary-foreground">
                Aisle {aisle.number}
              </span>
              <span className="text-xs text-muted-foreground">{aisle.items.length}</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {aisle.items.map((item) => (
                <span
                  key={item}
                  className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5 text-xs capitalize text-secondary-foreground"
                >
                  <Package className="h-3 w-3 text-muted-foreground" />
                  {item}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default StoreMap;
