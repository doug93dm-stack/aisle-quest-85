import { useState, useEffect, useRef, Component, type ReactNode, type ErrorInfo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchMajorChainStores } from "@/lib/fetchStores";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Plus, Play, ShoppingCart, Trash2, Check, Map, LogOut, AlertTriangle, Users, HelpCircle, MoreVertical, ArrowRightLeft, MapPin } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import Tutorial, { useTutorial } from "@/components/Tutorial";
import { useAuth } from "@/hooks/useAuth";
import { useFamily } from "@/hooks/useFamily";
import { toast } from "sonner";
import StoreSearch from "@/components/StoreSearch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import StoreMap from "@/components/StoreMap";
import ShopMode from "@/components/ShopMode";
import UserBadges from "@/components/UserBadges";
import BulkImport from "@/components/BulkImport";
import InstallPrompt from "@/components/InstallPrompt";
import FamilySettings from "@/components/FamilySettings";
import { useCategoryLookup } from "@/hooks/useCategoryLookup";

class MapErrorBoundary extends Component<{ children: ReactNode; onReset?: () => void }, { hasError: boolean }> {
  state = { hasError: false };
  static getDerivedStateFromError() { return { hasError: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error("StoreMap error:", error, info); }
  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-xl border border-dashed border-destructive/30 bg-card p-8 text-center">
          <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-destructive/60" />
          <p className="text-sm font-medium text-foreground mb-1">Map not found</p>
          <p className="text-xs text-muted-foreground mb-4">Something went wrong loading this store map.</p>
          <Button variant="outline" size="sm" onClick={() => { this.setState({ hasError: false }); this.props.onReset?.(); }}>
            Try again
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}

interface ShoppingItem {
  id: string;
  name: string;
  aisle: number | null;
  checked: boolean;
  family_id: string | null;
  store_id: string | null;
  added_by: string;
}

// Unchecked items first, then checked; by aisle within each group.
// Array.sort is stable, so relative order within a (checked, aisle) group
// is preserved.
export function sortItemsCheckedLast<T extends { checked: boolean; aisle: number | null }>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    if (a.checked !== b.checked) return a.checked ? 1 : -1;
    return (a.aisle ?? 999) - (b.aisle ?? 999);
  });
}

export function filterItemsBySearch<T extends { name: string }>(list: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...list];
  return list.filter((i) => i.name.toLowerCase().includes(q));
}

const GroceryList = () => {
  const { signOut, user } = useAuth();
  const { familyId } = useFamily();
  const [inputValue, setInputValue] = useState("");
  const [selectedStoreId, setSelectedStoreId] = useState<string>("");
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState("list");
  const storeSearchRef = useRef<HTMLDivElement>(null);
  const { open: tutorialOpen, setOpen: setTutorialOpen } = useTutorial();
  const [showAllStores, setShowAllStores] = useState(false);
  const [unmappedItem, setUnmappedItem] = useState<{ id: string; name: string; storeId: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [clearAllConfirmOpen, setClearAllConfirmOpen] = useState(false);
  const [shopMode, setShopMode] = useState(false);

  // Shared key for the items query, so optimistic updates touch the
  // exact cache entry the list renders from.
  const itemsQueryKey = ["shopping-items", familyId, selectedStoreId, user?.id, showAllStores] as const;

  // Fetch shopping items from DB scoped to family or personal
  const { data: items = [], isError: itemsError, refetch: refetchItems } = useQuery({
    queryKey: itemsQueryKey,
    queryFn: async () => {
      if (!user) return [];
      let query = supabase
        .from("shopping_items")
        .select("*")
        .order("created_at", { ascending: true });

      if (familyId) {
        query = query.eq("family_id", familyId);
      } else {
        query = query.is("family_id", null).eq("added_by", user.id);
      }

      if (selectedStoreId && !showAllStores) {
        query = query.eq("store_id", selectedStoreId);
      }
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as ShoppingItem[];
    },
    enabled: !!user,
  });

  // Realtime subscription for shopping_items
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel("shopping-items-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "shopping_items" },
        () => {
          queryClient.invalidateQueries({ queryKey: ["shopping-items"] });
        }
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [familyId, selectedStoreId, user?.id, queryClient]);

  const { data: stores, isError: storesError, refetch: refetchStores } = useQuery({
    queryKey: ["stores"],
    // fetchMajorChainStores pages past PostgREST's 1,000-row cap; a plain
    // select silently dropped every store alphabetically after "Port
    // Melbourne IGA", including all Woolworths.
    queryFn: fetchMajorChainStores,
  });

  const { data: aisleMap, isError: aisleMapError, refetch: refetchAisleMap } = useQuery({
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

  const { smartLookupAisle } = useCategoryLookup(
    aisleMap?.map((a) => ({ aisle_number: a.aisle_number, item_name: a.item_name }))
  );

  const lookupAisle = (itemName: string): number | null => smartLookupAisle(itemName);

  const lookupGlobalAisle = async (itemName: string): Promise<number | null> => {
    const normalized = itemName.toLowerCase().trim();
    const { data, error } = await supabase
      .from("aisle_map")
      .select("aisle_number")
      .eq("item_name", normalized);
    if (error || !data || data.length === 0) return null;
    const counts: Record<number, number> = {};
    data.forEach((row) => { counts[row.aisle_number] = (counts[row.aisle_number] || 0) + 1; });
    return parseInt(Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]);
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
      // Seed matching positions too (same layout as StoreMap's
      // createUniversalTemplate): produce zone at top, 10 aisles in a
      // 2-column grid. Otherwise parent-seeded stores never get position
      // rows, since the child's template only fires when aisle_map is empty.
      const positionRows = [];
      positionRows.push({ store_id: storeId, aisle_number: 0, x: 40, y: 40, w: 300, h: 50 });
      const cols = 2;
      const aisleW = 90;
      const aisleH = 120;
      const gapX = (380 - cols * aisleW) / (cols + 1); // 380 = StoreMap CANVAS_W
      const startY = 110;
      const gapY = 16;
      for (let i = 0; i < 10; i++) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        positionRows.push({
          store_id: storeId,
          aisle_number: i + 1,
          x: gapX + col * (aisleW + gapX),
          y: startY + row * (aisleH + gapY),
          w: aisleW,
          h: aisleH,
        });
      }
      await supabase.from("aisle_positions").upsert(positionRows, { onConflict: "store_id,aisle_number" });
      await queryClient.invalidateQueries({ queryKey: ["aisle-map", storeId] });
      await queryClient.invalidateQueries({ queryKey: ["aisle-positions", storeId] });
    }
  };

  useEffect(() => {
    if (selectedStoreId && aisleMap && aisleMap.length === 0) {
      seedUniversalTemplate(selectedStoreId);
    }
  }, [selectedStoreId, aisleMap]);

  const handleStoreChange = (storeId: string) => {
    setSelectedStoreId(storeId);
  };

  const addItem = async () => {
    const name = inputValue.trim();
    if (!name) return;
    if (!user) return;

    if (items.some((i) => i.name.toLowerCase() === name.toLowerCase() && !i.checked)) {
      toast.error("Item already on your list");
      return;
    }

    let aisle: number | null = null;
    if (selectedStoreId) {
      aisle = lookupAisle(name);
    }
    if (aisle === null) {
      const suggested = await lookupGlobalAisle(name);
      if (suggested !== null) aisle = suggested;
    }

    const { data: inserted, error } = await supabase.from("shopping_items").insert({
      family_id: familyId || null,
      store_id: selectedStoreId || null,
      name,
      aisle,
      checked: false,
      added_by: user.id,
    }).select("id").single();
    if (error) { toast.error("Failed to add item"); return; }
    setInputValue("");
    if (aisle === null && selectedStoreId && inserted) {
      setUnmappedItem({ id: inserted.id, name, storeId: selectedStoreId });
    }
  };

  const assignAisleToUnmapped = async (aisleNumber: number) => {
    if (!unmappedItem) return;
    const normalized = unmappedItem.name.toLowerCase().trim();
    const { error: mapErr } = await supabase
      .from("aisle_map")
      .insert({ store_id: unmappedItem.storeId, item_name: normalized, aisle_number: aisleNumber });
    if (mapErr) {
      // ignore duplicate conflicts but still update item
      console.warn("aisle_map insert", mapErr);
    }
    await supabase
      .from("shopping_items")
      .update({ aisle: aisleNumber })
      .eq("id", unmappedItem.id);
    await queryClient.invalidateQueries({ queryKey: ["aisle-map", unmappedItem.storeId] });
    await queryClient.invalidateQueries({ queryKey: ["shopping-items"] });
    toast.success(`Mapped "${unmappedItem.name}" to aisle ${aisleNumber}`);
    setUnmappedItem(null);
  };

  const toggleItem = async (id: string) => {
    const item = items.find((i) => i.id === id);
    if (!item) return;
    const nextChecked = !item.checked;
    // Optimistic update: flip the checkbox immediately, roll back on error.
    await queryClient.cancelQueries({ queryKey: itemsQueryKey });
    const previous = queryClient.getQueryData<ShoppingItem[]>(itemsQueryKey);
    queryClient.setQueryData<ShoppingItem[]>(itemsQueryKey, (old) =>
      old?.map((i) => (i.id === id ? { ...i, checked: nextChecked } : i))
    );
    try {
      const { error } = await supabase.from("shopping_items").update({ checked: nextChecked }).eq("id", id);
      if (error) throw error;
    } catch (e) {
      queryClient.setQueryData(itemsQueryKey, previous);
      toast.error("Couldn't update item");
      console.error("toggleItem error:", e);
    } finally {
      await queryClient.invalidateQueries({ queryKey: itemsQueryKey });
    }
  };

  const removeItem = async (id: string) => {
    // Optimistic update: remove the row immediately, roll back on error.
    await queryClient.cancelQueries({ queryKey: itemsQueryKey });
    const previous = queryClient.getQueryData<ShoppingItem[]>(itemsQueryKey);
    queryClient.setQueryData<ShoppingItem[]>(itemsQueryKey, (old) =>
      old?.filter((i) => i.id !== id)
    );
    try {
      const { error } = await supabase.from("shopping_items").delete().eq("id", id);
      if (error) throw error;
    } catch (e) {
      queryClient.setQueryData(itemsQueryKey, previous);
      toast.error("Couldn't remove item");
      console.error("removeItem error:", e);
    } finally {
      await queryClient.invalidateQueries({ queryKey: itemsQueryKey });
    }
  };

  const clearChecked = async () => {
    const checkedIds = items.filter((i) => i.checked).map((i) => i.id);
    if (checkedIds.length === 0) return;
    // Optimistic update: drop checked rows immediately, roll back on error.
    await queryClient.cancelQueries({ queryKey: itemsQueryKey });
    const previous = queryClient.getQueryData<ShoppingItem[]>(itemsQueryKey);
    queryClient.setQueryData<ShoppingItem[]>(itemsQueryKey, (old) =>
      old?.filter((i) => !i.checked)
    );
    try {
      const { error } = await supabase.from("shopping_items").delete().in("id", checkedIds);
      if (error) throw error;
    } catch (e) {
      queryClient.setQueryData(itemsQueryKey, previous);
      toast.error("Couldn't clear checked items");
      console.error("clearChecked error:", e);
    } finally {
      await queryClient.invalidateQueries({ queryKey: itemsQueryKey });
    }
  };

  // Deletes every item in the current view (same scope as the list on
  // screen: one store's items when a store filter is active, otherwise
  // the whole list), checked or not.
  const clearAllItems = async () => {
    const allIds = items.map((i) => i.id);
    if (allIds.length === 0) return;
    // Optimistic update: empty the list immediately, roll back on error.
    await queryClient.cancelQueries({ queryKey: itemsQueryKey });
    const previous = queryClient.getQueryData<ShoppingItem[]>(itemsQueryKey);
    queryClient.setQueryData<ShoppingItem[]>(itemsQueryKey, []);
    try {
      const { error } = await supabase.from("shopping_items").delete().in("id", allIds);
      if (error) throw error;
    } catch (e) {
      queryClient.setQueryData(itemsQueryKey, previous);
      toast.error("Couldn't clear your list");
      console.error("clearAllItems error:", e);
    } finally {
      await queryClient.invalidateQueries({ queryKey: itemsQueryKey });
    }
  };

  const moveItem = async (id: string, newStoreId: string) => {
    // Re-lookup aisle for the new store
    const item = items.find((i) => i.id === id);
    if (!item) return;
    const { data: mapping } = await supabase
      .from("aisle_map")
      .select("aisle_number")
      .eq("store_id", newStoreId)
      .eq("item_name", item.name.toLowerCase().trim())
      .maybeSingle();
    const newAisle = mapping?.aisle_number ?? null;
    const { error } = await supabase
      .from("shopping_items")
      .update({ store_id: newStoreId, aisle: newAisle })
      .eq("id", id);
    if (error) { toast.error("Couldn't move item"); return; }
    const target = stores?.find((s) => s.id === newStoreId);
    toast.success(`Moved to ${target?.name ?? "store"}`);
  };

  // Returns true only when the insert actually succeeded, so the caller
  // (BulkImport) can keep the dialog open and skip the success toast on
  // failure.
  const handleBulkImport = async (imported: { name: string; aisle: number | null }[]) => {
    if (!user) return false;
    if (imported.length === 0) return false;
    const rows = imported.map((item) => ({
      family_id: familyId || null,
      store_id: selectedStoreId || null,
      name: item.name,
      aisle: item.aisle,
      checked: false,
      added_by: user.id,
    }));
    const { error } = await supabase.from("shopping_items").insert(rows);
    if (error) {
      console.error("Bulk import insert error:", error);
      toast.error("Failed to add items to your list");
      return false;
    }
    await queryClient.invalidateQueries({ queryKey: ["shopping-items"] });
    return true;
  };

  // Sort: unchecked first, then checked; by aisle within each group.
  const sortedItems = sortItemsCheckedLast(items);
  const visibleItems = filterItemsBySearch(sortedItems, searchQuery);
  const uncheckedItems = visibleItems.filter((i) => !i.checked);
  const checkedItems = visibleItems.filter((i) => i.checked);

  const grouped = uncheckedItems.reduce<Record<string, ShoppingItem[]>>((acc, item) => {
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

  // Group unchecked items by store for the "All stores" view
  const itemsByStore = uncheckedItems.reduce<Record<string, ShoppingItem[]>>((acc, item) => {
    const key = item.store_id ?? "__unassigned__";
    if (!acc[key]) acc[key] = [];
    acc[key].push(item);
    return acc;
  }, {});
  const storeGroups = Object.entries(itemsByStore).sort(([a], [b]) => {
    if (a === selectedStoreId) return -1;
    if (b === selectedStoreId) return 1;
    return 0;
  });

  const storeLabel = (storeId: string) => {
    if (storeId === "__unassigned__") return "No store assigned";
    const s = stores?.find((x) => x.id === storeId);
    if (!s) return "Unknown store";
    return s.suburb ? `${s.name} — ${s.suburb}` : s.name;
  };

  const renderItemRow = (item: ShoppingItem) => {
    const otherStores = (stores ?? []).filter((s) => s.id !== item.store_id);
    return (
      <div
        key={item.id}
        className="group flex items-center gap-3 rounded-lg bg-card px-3 py-2.5 shadow-sm transition-colors hover:bg-secondary"
      >
        <button
          onClick={() => toggleItem(item.id)}
          className="flex min-h-[28px] min-w-[28px] shrink-0 items-center justify-center rounded-full transition-colors"
          aria-label={`Mark ${item.name} as done`}
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-primary/30 transition-colors group-hover:border-primary" />
        </button>
        <span className="flex-1 text-sm text-card-foreground capitalize">{item.name}</span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="flex min-h-[28px] min-w-[28px] items-center justify-center rounded-md p-1 text-muted-foreground/40 transition-colors hover:text-foreground"
              aria-label="Item actions"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {otherStores.length > 0 && (
              <>
                <DropdownMenuLabel className="flex items-center gap-2 text-xs">
                  <ArrowRightLeft className="h-3 w-3" /> Move to
                </DropdownMenuLabel>
                {otherStores.map((s) => (
                  <DropdownMenuItem key={s.id} onClick={() => moveItem(item.id, s.id)}>
                    {s.suburb ? `${s.name} — ${s.suburb}` : s.name}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem
              onClick={() => removeItem(item.id)}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="mr-2 h-4 w-4" /> Remove
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  };


  const renderStoreMap = (owner: boolean) => (
    <MapErrorBoundary onReset={() => queryClient.invalidateQueries({ queryKey: ["aisle-map", selectedStoreId] })}>
      <StoreMap
        storeId={selectedStoreId}
        storeName={selectedStoreName ?? ""}
        isOwner={owner}
        activeAisles={new Set(uncheckedItems.filter(i => i.aisle !== null).map(i => i.aisle as number))}
        aisleItemCounts={items.reduce<Record<number, { total: number; remaining: number }>>((acc, item) => {
          if (item.aisle === null) return acc;
          if (!acc[item.aisle]) acc[item.aisle] = { total: 0, remaining: 0 };
          acc[item.aisle].total++;
          if (!item.checked) acc[item.aisle].remaining++;
          return acc;
        }, {})}
      />
    </MapErrorBoundary>
  );

  return (
    <div className="min-h-screen bg-background px-4 py-8">
      <div className="mx-auto max-w-md">
        {/* Header */}
        <h1 className="sr-only">ShopMap — Your Smart Grocery List</h1>
        <div className="mb-6 flex items-start justify-between">
          <div className="text-center flex-1">
            <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-primary/10 px-4 py-1.5">
              <ShoppingCart className="h-4 w-4 text-primary" aria-hidden="true" />
              <span className="text-sm font-medium text-primary">ShopMap</span>
            </div>
            <p className="text-2xl font-bold text-foreground">What do you need?</p>
            <p className="text-sm text-muted-foreground">Items are sorted by aisle for an efficient trip</p>
          </div>
          <div className="mt-1 flex items-center gap-1">
            <button onClick={() => setTutorialOpen(true)} className="p-2 text-muted-foreground hover:text-foreground transition-colors" title="How it works" aria-label="Open tutorial">
              <HelpCircle className="h-5 w-5" aria-hidden="true" />
            </button>
            <button onClick={signOut} className="p-2 text-muted-foreground hover:text-foreground transition-colors" title="Sign out" aria-label="Sign out">
              <LogOut className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* User Badges */}
        <div className="mb-6">
          <UserBadges />
        </div>

        {/* Stores failed to load */}
        {storesError && (
          <div role="alert" className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-card px-3 py-2 text-sm">
            <span className="text-foreground">Couldn't load stores</span>
            <Button variant="outline" size="sm" onClick={() => refetchStores()}>
              Retry
            </Button>
          </div>
        )}

        {/* Show selected store badge on the list, if any */}
        {selectedStoreId && selectedStoreName && (
          <div className="mb-4 flex items-center justify-between rounded-lg bg-primary/10 px-3 py-2 text-sm">
            <span className="font-medium text-foreground truncate">{selectedStoreName}</span>
            <button
              onClick={() => setSelectedStoreId("")}
              className="ml-2 shrink-0 text-xs text-muted-foreground hover:text-foreground"
              aria-label="Change store"
            >
              Change
            </button>
          </div>
        )}

        {/* Shop mode replaces the tab area; the header and store badge stay. */}
        {shopMode ? (
          <ShopMode
            items={sortedItems}
            storeName={selectedStoreName}
            map={selectedStoreId ? renderStoreMap(false) : null}
            onToggle={toggleItem}
            onClearChecked={clearChecked}
            onExit={() => setShopMode(false)}
          />
        ) : (
        <Tabs value={activeTab} onValueChange={(v) => {
          setActiveTab(v);
          if (v === "map" && !selectedStoreId) {
            setTimeout(() => storeSearchRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
          }
        }} className="w-full">
          <TabsList className="mb-4 grid w-full grid-cols-3">
            <TabsTrigger value="list" className="flex items-center gap-2">
              <ShoppingCart className="h-4 w-4" />
              List
            </TabsTrigger>
            <TabsTrigger value="map" className="flex items-center gap-2">
              <Map className="h-4 w-4" />
              Map
            </TabsTrigger>
            <TabsTrigger value="family" className="flex items-center gap-2">
              <Users className="h-4 w-4" />
              Family
            </TabsTrigger>
          </TabsList>

          <TabsContent value="list">
            <h2 className="sr-only">Shopping list</h2>
            {/* Input */}
            <form
              onSubmit={(e) => { e.preventDefault(); addItem(); }}
              className="mb-6 flex gap-2"
            >
              <Input
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="Add an item..."
                className="flex-1 bg-card"
                aria-label="Add an item to your list"
              />
              <Button type="submit" size="icon" className="shrink-0" aria-label="Add item">
                <Plus className="h-4 w-4" aria-hidden="true" />
              </Button>
              <BulkImport
                storeId={selectedStoreId}
                storeName={selectedStoreName ?? "no store yet"}
                aisleMap={aisleMap ?? []}
                existingItems={items.map((i) => i.name)}
                onImport={handleBulkImport}
              />
            </form>

            {/* In-list search */}
            {items.length > 0 && (
              <div className="mb-4">
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search items..."
                  className="bg-card"
                  aria-label="Search items in your list"
                />
              </div>
            )}

            {/* Shop mode entry — always visible, even with an empty list;
                ShopMode shows a friendly empty state when there is
                nothing to shop yet. */}
            <Button
              size="lg"
              className="mb-4 w-full text-base"
              onClick={() => setShopMode(true)}
            >
              <Play className="mr-2 h-5 w-5" aria-hidden="true" />
              Start shopping
            </Button>

            {/* Clear the whole list (current view) in one go */}
            {items.length > 0 && (
              <div className="mb-4 flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  {items.length} item{items.length === 1 ? "" : "s"}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => setClearAllConfirmOpen(true)}
                >
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  Clear all
                </Button>
              </div>
            )}

            {/* List */}
            {itemsError ? (
              <div role="alert" className="rounded-xl border border-dashed border-destructive/30 bg-card p-8 text-center">
                <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-destructive/60" />
                <p className="text-sm font-medium text-foreground mb-1">Couldn't load your list</p>
                <p className="text-xs text-muted-foreground mb-4">Check your connection and try again.</p>
                <Button variant="outline" size="sm" onClick={() => refetchItems()}>
                  Retry
                </Button>
              </div>
            ) : items.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center">
                <ShoppingCart className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">Your list is empty</p>
                <p className="text-xs text-muted-foreground/60">Try adding "milk", "bread", or "bananas" — pick a store later when you're ready to shop</p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Aisle info failed to load */}
                {aisleMapError && (
                  <div role="alert" className="flex items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-card px-3 py-2 text-sm">
                    <span className="text-foreground">Couldn't load aisle info</span>
                    <Button variant="outline" size="sm" onClick={() => refetchAisleMap()}>
                      Retry
                    </Button>
                  </div>
                )}

                {/* Search matched nothing */}
                {items.length > 0 && visibleItems.length === 0 && (
                  <p className="py-4 text-center text-sm text-muted-foreground">
                    No items match &ldquo;{searchQuery}&rdquo;
                  </p>
                )}

                {/* Scope toggle: active store vs all stores */}
                {selectedStoreId && (
                  <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2">
                    <div className="flex flex-col">
                      <span className="text-xs text-muted-foreground">Showing</span>
                      <span className="text-sm font-semibold text-foreground">
                        {showAllStores ? "All stores" : selectedStoreName}
                      </span>
                    </div>
                    <button
                      onClick={() => setShowAllStores((v) => !v)}
                      className="rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-secondary"
                    >
                      {showAllStores ? "Show this store" : "Show all stores"}
                    </button>
                  </div>
                )}

                {showAllStores ? (
                  // Group by store, then aisle
                  storeGroups.map(([storeId, storeItems]) => {
                    const groupedByAisle = storeItems.reduce<Record<string, ShoppingItem[]>>((acc, it) => {
                      const k = it.aisle !== null ? `Aisle ${it.aisle}` : "Unknown Aisle";
                      (acc[k] ||= []).push(it);
                      return acc;
                    }, {});
                    const aisleEntries = Object.entries(groupedByAisle).sort(([a], [b]) => {
                      const na = parseInt(a.replace(/\D/g, "")) || 999;
                      const nb = parseInt(b.replace(/\D/g, "")) || 999;
                      return na - nb;
                    });
                    return (
                      <div key={storeId} className="rounded-xl border border-border bg-background/40 p-3">
                        <div className="mb-3 flex items-center justify-between">
                          <span className="text-sm font-semibold text-foreground">{storeLabel(storeId)}</span>
                          <span className="text-xs text-muted-foreground">{storeItems.length} item{storeItems.length === 1 ? "" : "s"}</span>
                        </div>
                        <div className="space-y-3">
                          {aisleEntries.map(([aisle, gItems]) => (
                            <div key={aisle}>
                              <div className="mb-1.5 flex items-center gap-2">
                                <span className="inline-flex items-center rounded-md bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">
                                  {aisle}
                                </span>
                              </div>
                              <div className="space-y-1">
                                {gItems.map((item) => renderItemRow(item))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <>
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
                          {groupItems.map((item) => renderItemRow(item))}
                        </div>
                      </div>
                    ))}
                  </>
                )}


                {checkedItems.length > 0 && (
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        Checked off ({checkedItems.length})
                      </span>
                      <button onClick={() => setClearConfirmOpen(true)} className="text-xs text-destructive hover:underline">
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
                            className="flex min-h-[28px] min-w-[28px] shrink-0 items-center justify-center rounded-full"
                            aria-label={`Uncheck ${item.name}`}
                          >
                            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary">
                              <Check className="h-3 w-3 text-primary-foreground" aria-hidden="true" />
                            </span>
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
            <h2 className="sr-only">Store map</h2>
            {selectedStoreId ? (
              <>{renderStoreMap(!!user)}</>
            ) : (
              <div ref={storeSearchRef} className="space-y-3">
                <div className="rounded-xl border border-dashed border-primary/30 bg-primary/5 p-4 text-center">
                  <Map className="mx-auto mb-2 h-8 w-8 text-primary/60" aria-hidden="true" />
                  <p className="text-sm font-medium text-foreground mb-1">Pick a store to view the map</p>
                  <p className="text-xs text-muted-foreground">We'll match your list to its aisles</p>
                </div>
                <StoreSearch selectedStoreId={selectedStoreId} onStoreSelect={handleStoreChange} />
              </div>
            )}
          </TabsContent>

          <TabsContent value="family">
            <h2 className="sr-only">Family sharing</h2>
            <FamilySettings onBack={() => setActiveTab("list")} />
          </TabsContent>
        </Tabs>
        )}
      </div>

      <Dialog open={!!unmappedItem} onOpenChange={(o) => { if (!o) setUnmappedItem(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-primary" aria-hidden="true" />
              Not in an aisle yet
            </DialogTitle>
            <DialogDescription>
              "{unmappedItem?.name}" isn't mapped at {selectedStoreName ?? "this store"}. Want to tell us which aisle it's in? It'll help everyone shopping here.
            </DialogDescription>
          </DialogHeader>
          <div className="my-2">
            <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">Pick an aisle</p>
            <div className="grid grid-cols-5 gap-2">
              {Array.from(new Set((aisleMap ?? []).map((a) => a.aisle_number))).sort((a, b) => a - b).map((n) => (
                <button
                  key={n}
                  onClick={() => assignAisleToUnmapped(n)}
                  className="rounded-md border border-border bg-card px-2 py-2 text-sm font-semibold text-foreground hover:bg-primary hover:text-primary-foreground transition-colors"
                  aria-label={`Assign to aisle ${n}`}
                >
                  {n === 0 ? "Prod" : n}
                </button>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setUnmappedItem(null)}>
              Skip
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={clearConfirmOpen} onOpenChange={setClearConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear checked items?</AlertDialogTitle>
            <AlertDialogDescription>
              This will delete {checkedItems.length} checked item{checkedItems.length === 1 ? "" : "s"} from your list. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => { void clearChecked(); }}>
              Delete {checkedItems.length} item{checkedItems.length === 1 ? "" : "s"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={clearAllConfirmOpen} onOpenChange={setClearAllConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear your whole list?</AlertDialogTitle>
            <AlertDialogDescription>
              This will delete all {items.length} item{items.length === 1 ? "" : "s"}
              {selectedStoreId && !showAllStores && selectedStoreName
                ? ` for ${selectedStoreName}`
                : ""}{" "}
              from your list, checked or not. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => { void clearAllItems(); }}>
              Delete {items.length} item{items.length === 1 ? "" : "s"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <InstallPrompt />
      <Tutorial open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
    </div>
  );
};

export default GroceryList;
