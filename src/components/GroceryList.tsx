import { useState, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Plus, ShoppingCart, Trash2, Check, MapPin, Map, LogOut } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import StoreSearch from "@/components/StoreSearch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import StoreMap from "@/components/StoreMap";
import UserBadges from "@/components/UserBadges";
import BulkImport from "@/components/BulkImport";
import InstallPrompt from "@/components/InstallPrompt";

interface GroceryItem {
  id: string;
  name: string;
  aisle: number | null;
  checked: boolean;
  suggestedAisle?: number | null;
}

const GroceryList = () => {
  const { signOut, user } = useAuth();
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [selectedStoreId, setSelectedStoreId] = useState<string>("");
  const [aisleDialogItem, setAisleDialogItem] = useState<GroceryItem | null>(null);
  const [aisleInput, setAisleInput] = useState("");
  const queryClient = useQueryClient();

  const { data: stores } = useQuery({
    queryKey: ["stores"],
    queryFn: async () => {
      const { data, error } = await supabase.from("stores").select("*").order("name");
      if (error) throw error;
      return data;
    },
  });

  const { data: aisleMap } = useQuery({
    queryKey: ["aisle-map", selectedStoreId],
    queryFn: async () => {
      if (!selectedStoreId) return [];
      const { data, error } = await supabase
        .from("aisle_map")
        .select("*")
        .eq("store_id", selectedStoreId);
      if (error) throw error;
      return data;
    },
    enabled: !!selectedStoreId,
  });

  const lookupAisle = (itemName: string): number | null => {
    if (!aisleMap) return null;
    const normalized = itemName.toLowerCase().trim();
    const match = aisleMap.find((a) => a.item_name === normalized);
    return match ? match.aisle_number : null;
  };

  const lookupGlobalAisle = async (itemName: string): Promise<number | null> => {
    const normalized = itemName.toLowerCase().trim();
    const { data, error } = await supabase
      .from("aisle_map")
      .select("aisle_number")
      .eq("item_name", normalized);
    if (error || !data || data.length === 0) return null;
    // Return the most common aisle number across all stores
    const counts: Record<number, number> = {};
    data.forEach((row) => {
      counts[row.aisle_number] = (counts[row.aisle_number] || 0) + 1;
    });
    return parseInt(
      Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]
    );
  };

  const seedingRef = useRef<Set<string>>(new Set());

  const seedUniversalTemplate = async (storeId: string) => {
    if (seedingRef.current.has(storeId)) return;
    seedingRef.current.add(storeId);
    const templateRows = [];
    for (let i = 1; i <= 10; i++) {
      templateRows.push({ store_id: storeId, aisle_number: i, item_name: `(unmapped – aisle ${i})` });
    }
    templateRows.push({ store_id: storeId, aisle_number: 0, item_name: "(produce zone)" });
    const { error } = await supabase.from("aisle_map").insert(templateRows);
    if (!error) {
      await queryClient.invalidateQueries({ queryKey: ["aisle-map", storeId] });
    }
  };

  // Auto-seed universal template for stores with no aisle data
  useEffect(() => {
    if (selectedStoreId && aisleMap && aisleMap.length === 0) {
      seedUniversalTemplate(selectedStoreId);
    }
  }, [selectedStoreId, aisleMap]);

  const handleStoreChange = (storeId: string) => {
    setSelectedStoreId(storeId);
    setItems((prev) => prev.map((item) => ({ ...item, aisle: null })));
  };

  // Re-lookup aisles when aisleMap changes (e.g. after store switch)
  const itemsWithAisles = items.map((item) => {
    if (item.aisle !== null) return item;
    const aisle = lookupAisle(item.name);
    if (aisle !== null) return { ...item, aisle };
    return item;
  });

  // Sync back if aisles were resolved
  if (itemsWithAisles.some((item, i) => item.aisle !== items[i].aisle)) {
    setItems(itemsWithAisles.sort((a, b) => (a.aisle ?? 999) - (b.aisle ?? 999)));
  }

  const addItem = async () => {
    const name = inputValue.trim();
    if (!name) return;
    if (!selectedStoreId) {
      toast.error("Please select a store first");
      return;
    }
    if (items.some((i) => i.name.toLowerCase() === name.toLowerCase() && !i.checked)) {
      toast.error("Item already on your list");
      return;
    }
    let aisle = lookupAisle(name);
    let suggestedAisle: number | null = null;

    if (aisle === null) {
      suggestedAisle = await lookupGlobalAisle(name);
    }

    const newItem: GroceryItem = { id: crypto.randomUUID(), name, aisle, checked: false, suggestedAisle };
    setItems((prev) =>
      [...prev, newItem].sort((a, b) => (a.aisle ?? 999) - (b.aisle ?? 999))
    );
    setInputValue("");
    if (aisle === null) {
      if (suggestedAisle !== null) {
        setAisleInput(String(suggestedAisle));
      }
      setAisleDialogItem(newItem);
    }
  };

  const saveAisleMapping = async () => {
    if (!aisleDialogItem || !selectedStoreId) return;
    const aisleNum = parseInt(aisleInput);
    if (isNaN(aisleNum) || aisleNum < 1 || aisleNum > 99) {
      toast.error("Enter a valid aisle number (1–99)");
      return;
    }

    const { error } = await supabase.from("aisle_map").insert({
      item_name: aisleDialogItem.name.toLowerCase().trim(),
      aisle_number: aisleNum,
      store_id: selectedStoreId,
    });

    if (error) {
      toast.error("Couldn't save — item may already exist in aisle map");
      return;
    }

    setItems((prev) =>
      prev
        .map((i) => (i.id === aisleDialogItem.id ? { ...i, aisle: aisleNum } : i))
        .sort((a, b) => (a.aisle ?? 999) - (b.aisle ?? 999))
    );

    await queryClient.invalidateQueries({ queryKey: ["aisle-map", selectedStoreId] });
    toast.success(`"${aisleDialogItem.name}" mapped to Aisle ${aisleNum}`);
    setAisleDialogItem(null);
    setAisleInput("");
  };

  const skipAisleMapping = () => {
    toast.info(`"${aisleDialogItem?.name}" added — aisle unknown`);
    setAisleDialogItem(null);
    setAisleInput("");
  };

  const toggleItem = (id: string) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, checked: !i.checked } : i)));
  };

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((i) => i.id !== id));
  };

  const clearChecked = () => {
    setItems((prev) => prev.filter((i) => !i.checked));
  };

  const handleBulkImport = (imported: { name: string; aisle: number | null }[]) => {
    const newItems: GroceryItem[] = imported.map((item) => ({
      id: crypto.randomUUID(),
      name: item.name,
      aisle: item.aisle,
      checked: false,
    }));
    setItems((prev) =>
      [...prev, ...newItems].sort((a, b) => (a.aisle ?? 999) - (b.aisle ?? 999))
    );
  };

  const uncheckedItems = items.filter((i) => !i.checked);
  const checkedItems = items.filter((i) => i.checked);

  const grouped = uncheckedItems.reduce<Record<string, GroceryItem[]>>((acc, item) => {
    const key = item.aisle !== null ? `Aisle ${item.aisle}` : "Unknown Aisle";
    if (!acc[key]) acc[key] = [];
    acc[key].push(item);
    return acc;
  }, {});

  const sortedGroups = Object.entries(grouped).sort(([a], [b]) => {
    const numA = parseInt(a.replace(/\D/g, "")) || 999;
    const numB = parseInt(b.replace(/\D/g, "")) || 999;
    return numA - numB;
  });

  const selectedStore = stores?.find((s) => s.id === selectedStoreId);
  const selectedStoreName = selectedStore
    ? selectedStore.suburb
      ? `${selectedStore.name} - ${selectedStore.suburb}`
      : selectedStore.name
    : undefined;

  return (
    <div className="min-h-screen bg-background px-4 py-8">
      <div className="mx-auto max-w-md">
        {/* Header */}
        <div className="mb-6 flex items-start justify-between">
          <div className="text-center flex-1">
            <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-primary/10 px-4 py-1.5">
              <ShoppingCart className="h-4 w-4 text-primary" />
              <span className="text-sm font-medium text-primary">ShopMap</span>
            </div>
            <h1 className="text-2xl font-bold text-foreground">What do you need?</h1>
            <p className="text-sm text-muted-foreground">Items are sorted by aisle for an efficient trip</p>
          </div>
          <button onClick={signOut} className="mt-1 p-2 text-muted-foreground hover:text-foreground transition-colors" title="Sign out">
            <LogOut className="h-5 w-5" />
          </button>
        </div>

        {/* User Badges */}
        <div className="mb-6">
          <UserBadges />
        </div>

        <StoreSearch selectedStoreId={selectedStoreId} onStoreSelect={handleStoreChange} />

        {/* Tabs */}
        <Tabs defaultValue="list" className="w-full">
          <TabsList className="mb-4 grid w-full grid-cols-2">
            <TabsTrigger value="list" className="flex items-center gap-2">
              <ShoppingCart className="h-4 w-4" />
              Grocery List
            </TabsTrigger>
            <TabsTrigger value="map" className="flex items-center gap-2">
              <Map className="h-4 w-4" />
              Store Map
            </TabsTrigger>
          </TabsList>

          <TabsContent value="list">
            {/* Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                addItem();
              }}
              className="mb-6 flex gap-2"
            >
              <Input
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder={selectedStoreId ? "Add an item..." : "Select a store first..."}
                className="flex-1 bg-card"
                disabled={!selectedStoreId}
              />
              <Button type="submit" size="icon" className="shrink-0" disabled={!selectedStoreId}>
                <Plus className="h-4 w-4" />
              </Button>
              {selectedStoreId && (
                <BulkImport
                  storeId={selectedStoreId}
                  storeName={selectedStoreName ?? ""}
                  aisleMap={aisleMap ?? []}
                  existingItems={items.map((i) => i.name)}
                  onImport={handleBulkImport}
                />
              )}
            </form>

            {/* List */}
            {items.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center">
                <ShoppingCart className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">
                  {selectedStoreId ? "Your list is empty" : "Pick a store to get started"}
                </p>
                {selectedStoreId && (
                  <p className="text-xs text-muted-foreground/60">Try adding "milk", "bread", or "bananas"</p>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {selectedStoreName && (
                  <p className="text-xs text-muted-foreground">
                    Shopping at <span className="font-semibold text-foreground">{selectedStoreName}</span>
                  </p>
                )}
                {sortedGroups.map(([aisle, groupItems]) => (
                  <div key={aisle}>
                    <div className="mb-2 flex items-center gap-2">
                      <span className="inline-flex items-center rounded-md bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">
                        {aisle}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {groupItems.map((item) => (
                        <div
                          key={item.id}
                          className="group flex items-center gap-3 rounded-lg bg-card px-3 py-2.5 shadow-sm transition-colors hover:bg-secondary"
                        >
                          <button
                            onClick={() => toggleItem(item.id)}
                            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 border-primary/30 transition-colors hover:border-primary"
                          />
                          <span className="flex-1 text-sm text-card-foreground capitalize">{item.name}</span>
                          {item.aisle === null && (
                            <button
                              onClick={() => {
                                setAisleDialogItem(item);
                                setAisleInput("");
                              }}
                              className="text-accent transition-colors hover:text-primary"
                              title="Set aisle"
                            >
                              <MapPin className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            onClick={() => removeItem(item.id)}
                            className="text-muted-foreground/0 transition-colors group-hover:text-destructive"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

                {checkedItems.length > 0 && (
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        Checked off ({checkedItems.length})
                      </span>
                      <button onClick={clearChecked} className="text-xs text-destructive hover:underline">
                        Clear
                      </button>
                    </div>
                    <div className="space-y-1 opacity-50">
                      {checkedItems.map((item) => (
                        <div
                          key={item.id}
                          className="group flex items-center gap-3 rounded-lg bg-card px-3 py-2.5"
                        >
                          <button
                            onClick={() => toggleItem(item.id)}
                            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary"
                          >
                            <Check className="h-3 w-3 text-primary-foreground" />
                          </button>
                          <span className="flex-1 text-sm text-muted-foreground line-through capitalize">
                            {item.name}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </TabsContent>

          <TabsContent value="map">
            {selectedStoreId ? (
              <StoreMap
                storeId={selectedStoreId}
                storeName={selectedStoreName ?? ""}
                isOwner={!!user && stores?.find(s => s.id === selectedStoreId)?.created_by === user.id}
                activeAisles={new Set(uncheckedItems.filter(i => i.aisle !== null).map(i => i.aisle as number))}
                aisleItemCounts={items.reduce<Record<number, { total: number; remaining: number }>>((acc, item) => {
                  if (item.aisle === null) return acc;
                  if (!acc[item.aisle]) acc[item.aisle] = { total: 0, remaining: 0 };
                  acc[item.aisle].total++;
                  if (!item.checked) acc[item.aisle].remaining++;
                  return acc;
                }, {})}
              />
            ) : (
              <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center">
                <Map className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">Select a store to view its map</p>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </div>

      {/* Aisle mapping dialog */}
      <Dialog open={!!aisleDialogItem} onOpenChange={(open) => !open && skipAisleMapping()}>
        <DialogContent className="max-w-xs">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-primary" />
              Set Aisle
            </DialogTitle>
            <DialogDescription>
              <span className="capitalize font-medium text-foreground">"{aisleDialogItem?.name}"</span>{" "}
              isn't in the aisle map for {selectedStoreName ?? "this store"}.
              {aisleDialogItem?.suggestedAisle ? (
                <span className="block mt-1 text-primary font-medium">
                  💡 Other stores have it in Aisle {aisleDialogItem.suggestedAisle} — pre-filled below!
                </span>
              ) : (
                " What aisle is it in?"
              )}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveAisleMapping();
            }}
            className="flex flex-col gap-3"
          >
            <Input
              type="number"
              min={1}
              max={99}
              value={aisleInput}
              onChange={(e) => setAisleInput(e.target.value)}
              placeholder="Aisle number"
              autoFocus
            />
            <div className="flex gap-2">
              <Button type="button" variant="outline" className="flex-1" onClick={skipAisleMapping}>
                Skip
              </Button>
              <Button type="submit" className="flex-1">
                Save
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <InstallPrompt />
    </div>
  );
};

export default GroceryList;
