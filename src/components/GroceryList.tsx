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
import StoreChips, { type StoreChip } from "@/components/StoreChips";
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

// The list view: every store grouped, unassigned items only, or one
// store (its id). Items are fetched once for all stores and filtered
// client-side, so switching views never hides items behind a refetch.
export type ListView = "all" | "none" | (string & {});

interface RecentStore {
  id: string;
  name?: string;
  suburb?: string | null;
}

const RECENT_STORES_KEY = "shopmap-recent-stores";
const MAX_RECENT_STORES = 4;

function loadRecentStores(): RecentStore[] {
  try {
    const raw = localStorage.getItem(RECENT_STORES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((s) => s && typeof s.id === "string").slice(0, MAX_RECENT_STORES)
      : [];
  } catch {
    return [];
  }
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
  const [view, setView] = useState<ListView>("all");
  const [recentStores, setRecentStores] = useState<RecentStore[]>(loadRecentStores);
  const [storeSearchOpen, setStoreSearchOpen] = useState(false);
  const [aislePromptSuppressed, setAislePromptSuppressed] = useState(false);
  const [unmappedItem, setUnmappedItem] = useState<{ id: string; name: string; storeId: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [clearAllConfirmOpen, setClearAllConfirmOpen] = useState(false);
  const [shopMode, setShopMode] = useState(false);

  // Shared key for the items query, so optimistic updates touch the
  // exact cache entry the list renders from. All stores are fetched in
  // one query; the store view is a client-side filter (see `view`).
  const itemsQueryKey = ["shopping-items", familyId, user?.id] as const;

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
  }, [familyId, user?.id, queryClient]);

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

  // Remember recently used stores so they stay one tap away as chips,
  // even when they currently have no items.
  const rememberStore = (storeId: string) => {
    if (!storeId) return;
    setRecentStores((prev) => {
      if (prev[0]?.id === storeId) return prev;
      const found = stores?.find((s) => s.id === storeId);
      const entry: RecentStore = found
        ? { id: found.id, name: found.name, suburb: found.suburb }
        : prev.find((s) => s.id === storeId) ?? { id: storeId };
      const next = [entry, ...prev.filter((s) => s.id !== storeId)].slice(0, MAX_RECENT_STORES);
      try {
        localStorage.setItem(RECENT_STORES_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  // Switch the list view. A store view also sets the store context used
  // for adding items, aisle lookup and the Map tab; "all"/"none" clear it.
  const selectView = (next: ListView) => {
    setView(next);
    if (next === "all" || next === "none") {
      setSelectedStoreId("");
    } else {
      setSelectedStoreId(next);
      rememberStore(next);
    }
  };

  const handleStoreChange = (storeId: string) => {
    setStoreSearchOpen(false);
    selectView(storeId || "all");
  };

  // A store picked on the Map tab (or before the stores list loaded)
  // still lands in recents once we can name it.
  useEffect(() => {
    if (selectedStoreId && stores?.some((s) => s.id === selectedStoreId)) {
      rememberStore(selectedStoreId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStoreId, stores]);

  const addItem = async () => {
    const name = inputValue.trim();
    if (!name) return;
    if (!user) return;

    // Duplicates are per store: "milk" at Aldi and "milk" at
    // Woolworths are two different shopping trips, both allowed.
    const targetStoreId = selectedStoreId || null;
    if (items.some((i) => i.name.toLowerCase() === name.toLowerCase() && !i.checked && i.store_id === targetStoreId)) {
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
    await queryClient.invalidateQueries({ queryKey: ["shopping-items"] });
    if (aisle === null && selectedStoreId && inserted && !aislePromptSuppressed) {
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

  // ---- Derived view data -------------------------------------------------
  // Items are fetched for all stores; everything below is client-side.
  const selectedStore = stores?.find((s) => s.id === selectedStoreId);
  const selectedStoreName = selectedStore
    ? selectedStore.suburb
      ? `${selectedStore.name} - ${selectedStore.suburb}`
      : selectedStore.name
    : undefined;

  const storeDisplayName = (storeId: string) => {
    const s = stores?.find((x) => x.id === storeId);
    if (s) return s.suburb ? `${s.name} - ${s.suburb}` : s.name;
    const recent = recentStores.find((r) => r.id === storeId);
    if (recent?.name) return recent.suburb ? `${recent.name} - ${recent.suburb}` : recent.name;
    return "Unknown store";
  };
  const chipLabel = (storeId: string) => {
    const s = stores?.find((x) => x.id === storeId);
    if (s) return s.suburb ? `${s.name} ${s.suburb}` : s.name;
    const recent = recentStores.find((r) => r.id === storeId);
    if (recent?.name) return recent.suburb ? `${recent.name} ${recent.suburb}` : recent.name;
    return "Unknown store";
  };

  // Item counts per group: store id, or "none" for unassigned.
  const groupCounts = items.reduce<Record<string, number>>((acc, item) => {
    const key = item.store_id ?? "none";
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
  const groupsWithItems = Object.keys(groupCounts).filter((k) => groupCounts[k] > 0);
  const storesWithItems = groupsWithItems
    .filter((k) => k !== "none")
    .sort((a, b) => groupCounts[b] - groupCounts[a] || chipLabel(a).localeCompare(chipLabel(b)));

  const chips: StoreChip[] = [
    { key: "all", label: "All stores", count: items.length },
    ...storesWithItems.map((id) => ({ key: id, label: chipLabel(id), count: groupCounts[id] })),
    ...(groupCounts["none"]
      ? [{ key: "none", label: "No store", count: groupCounts["none"] }]
      : []),
    // Recently used stores with no items yet stay one tap away.
    ...recentStores
      .filter((r) => !groupCounts[r.id])
      .slice(0, MAX_RECENT_STORES)
      .map((r) => ({ key: r.id, label: chipLabel(r.id), count: 0 })),
  ];

  const viewItems =
    view === "all"
      ? items
      : items.filter((i) => (i.store_id ?? "none") === view);
  const checkedInView = viewItems.filter((i) => i.checked);

  // Groups outside the current view, so single-store view can point at
  // them instead of silently hiding their items.
  const otherGroups =
    view === "all"
      ? []
      : groupsWithItems
          .filter((k) => k !== view)
          .sort((a, b) => groupCounts[b] - groupCounts[a])
          .map((key) => ({
            key,
            count: groupCounts[key],
            label:
              key === "none"
                ? `${groupCounts[key]} item${groupCounts[key] === 1 ? "" : "s"} with no store`
                : `${groupCounts[key]} item${groupCounts[key] === 1 ? "" : "s"} at ${storeDisplayName(key)}`,
          }));

  const viewScopeLabel =
    view === "all"
      ? "across all stores"
      : view === "none"
        ? "with no store"
        : `for ${selectedStoreName ?? storeDisplayName(view)}`;
  const viewName =
    view === "all"
      ? "All stores"
      : view === "none"
        ? "No store"
        : (selectedStoreName ?? storeDisplayName(view));

  // Overall shop progress is only meaningful when more than one group
  // has items and we're looking at just one of them.
  const overallProgress =
    view !== "all" && groupsWithItems.length > 1
      ? { picked: items.filter((i) => i.checked).length, total: items.length }
      : null;

  // Unchecked items waiting outside the current view, so shop mode can
  // prompt "done here — continue at the next store?" on finish.
  const remainingElsewhere =
    view === "all"
      ? []
      : groupsWithItems
          .filter((k) => k !== view)
          .map((key) => ({
            key,
            label: key === "none" ? "No store" : storeDisplayName(key),
            count: items.filter(
              (i) => (i.store_id ?? "none") === key && !i.checked
            ).length,
          }))
          .filter((g) => g.count > 0)
          .sort((a, b) => b.count - a.count);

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

  // Clears checked items in the current view only (one store, no
  // store, or everywhere in the All stores view).
  const clearChecked = async () => {
    const checkedIds = checkedInView.map((i) => i.id);
    if (checkedIds.length === 0) return;
    // Optimistic update: drop checked rows immediately, roll back on error.
    await queryClient.cancelQueries({ queryKey: itemsQueryKey });
    const previous = queryClient.getQueryData<ShoppingItem[]>(itemsQueryKey);
    const idSet = new Set(checkedIds);
    queryClient.setQueryData<ShoppingItem[]>(itemsQueryKey, (old) =>
      old?.filter((i) => !idSet.has(i.id))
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

  // Deletes every item in the current view (one store, no store, or
  // the whole list in the All stores view), checked or not.
  const clearAllItems = async () => {
    const allIds = viewItems.map((i) => i.id);
    if (allIds.length === 0) return;
    // Optimistic update: drop the view's rows immediately, roll back on error.
    await queryClient.cancelQueries({ queryKey: itemsQueryKey });
    const previous = queryClient.getQueryData<ShoppingItem[]>(itemsQueryKey);
    const idSet = new Set(allIds);
    queryClient.setQueryData<ShoppingItem[]>(itemsQueryKey, (old) =>
      old?.filter((i) => !idSet.has(i.id))
    );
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

  // Doug's flow: build the list at home (no store), pick the store when
  // you get there. One tap assigns every unassigned item to the selected
  // store, re-sorting by that store's aisles where known.
  const unassignedItems = items.filter((i) => !i.store_id);
  const moveUnassignedToStore = async () => {
    if (!selectedStoreId || unassignedItems.length === 0) return;
    const targetStoreId = selectedStoreId;
    const moving = unassignedItems.map((item) => ({
      id: item.id,
      aisle: lookupAisle(item.name) ?? item.aisle,
    }));
    // Optimistic update: items join the store view immediately.
    await queryClient.cancelQueries({ queryKey: itemsQueryKey });
    const previous = queryClient.getQueryData<ShoppingItem[]>(itemsQueryKey);
    queryClient.setQueryData<ShoppingItem[]>(itemsQueryKey, (old) =>
      old?.map((i) => {
        const m = moving.find((x) => x.id === i.id);
        return m ? { ...i, store_id: targetStoreId, aisle: m.aisle } : i;
      })
    );
    try {
      const results = await Promise.all(
        moving.map((m) =>
          supabase
            .from("shopping_items")
            .update({ store_id: targetStoreId, aisle: m.aisle })
            .eq("id", m.id)
        )
      );
      const failed = results.find((r) => r.error);
      if (failed?.error) throw failed.error;
      toast.success(
        `Moved ${moving.length} item${moving.length === 1 ? "" : "s"} to ${selectedStoreName ?? "store"}`
      );
    } catch (e) {
      queryClient.setQueryData(itemsQueryKey, previous);
      toast.error("Couldn't move items");
      console.error("moveUnassignedToStore error:", e);
    } finally {
      await queryClient.invalidateQueries({ queryKey: itemsQueryKey });
    }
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
  const sortedItems = sortItemsCheckedLast(viewItems);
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

  // Group unchecked items by store for the "All stores" view
  const itemsByStore = uncheckedItems.reduce<Record<string, ShoppingItem[]>>((acc, item) => {
    const key = item.store_id ?? "__unassigned__";
    if (!acc[key]) acc[key] = [];
    acc[key].push(item);
    return acc;
  }, {});
  const storeGroups = Object.entries(itemsByStore).sort(([a], [b]) => {
    // Unassigned last; otherwise biggest group first.
    if (a === "__unassigned__") return 1;
    if (b === "__unassigned__") return -1;
    return itemsByStore[b].length - itemsByStore[a].length;
  });

  const storeLabel = (storeId: string) => {
    if (storeId === "__unassigned__") return "No store assigned";
    return storeDisplayName(storeId);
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


  // One-tap adoption of unassigned items into the selected store —
  // the "built the list at home, picked the store on arrival" flow.
  const renderMoveUnassigned = () =>
    view !== "all" && view !== "none" && unassignedItems.length > 0 ? (
      <Button className="w-full" onClick={() => { void moveUnassignedToStore(); }}>
        Move {unassignedItems.length} item{unassignedItems.length === 1 ? "" : "s"} to{" "}
        {selectedStoreName ?? storeDisplayName(view)}
      </Button>
    ) : null;

  // Tappable pointers to items outside the current view, so switching
  // stores never makes items silently disappear.
  const renderOtherGroups = () =>
    otherGroups.length > 0 ? (
      <div className="space-y-2">
        {otherGroups.map((group) => (
          <button
            key={group.key}
            type="button"
            onClick={() => selectView(group.key)}
            className="flex w-full items-center justify-between rounded-lg border border-border bg-card px-3 py-2.5 text-left text-sm transition-colors hover:bg-secondary"
          >
            <span className="text-foreground">{group.label}</span>
            <span className="text-xs font-medium text-primary">View</span>
          </button>
        ))}
      </div>
    ) : null;

  const renderStoreMap = (owner: boolean) => {
    // Map counts/highlights only ever describe this store's items.
    const storeItems = items.filter((i) => i.store_id === selectedStoreId);
    return (
    <MapErrorBoundary onReset={() => queryClient.invalidateQueries({ queryKey: ["aisle-map", selectedStoreId] })}>
      <StoreMap
        storeId={selectedStoreId}
        storeName={selectedStoreName ?? ""}
        isOwner={owner}
        activeAisles={new Set(storeItems.filter(i => !i.checked && i.aisle !== null).map(i => i.aisle as number))}
        aisleItemCounts={storeItems.reduce<Record<number, { total: number; remaining: number }>>((acc, item) => {
          if (item.aisle === null) return acc;
          if (!acc[item.aisle]) acc[item.aisle] = { total: 0, remaining: 0 };
          acc[item.aisle].total++;
          if (!item.checked) acc[item.aisle].remaining++;
          return acc;
        }, {})}
      />
    </MapErrorBoundary>
    );
  };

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

        {/* Shop mode replaces the tab area; the header stays. */}
        {shopMode ? (
          <ShopMode
            items={sortedItems}
            storeName={view === "none" ? "No store" : selectedStoreName}
            map={view !== "all" && view !== "none" && selectedStoreId ? renderStoreMap(false) : null}
            chips={chips}
            selectedView={view}
            onSelectView={selectView}
            overall={overallProgress}
            remainingElsewhere={remainingElsewhere}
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

            {/* Store filter chips: every store with items, recents, and
                a way to pick a new store without leaving the list. */}
            <div className="mb-4">
              <StoreChips
                chips={chips}
                selectedKey={view}
                onSelect={selectView}
                onAddStore={() => setStoreSearchOpen((open) => !open)}
              />
            </div>

            {storeSearchOpen && (
              <div className="mb-4">
                <StoreSearch selectedStoreId={selectedStoreId} onStoreSelect={handleStoreChange} />
              </div>
            )}

            {/* Item count for the current view + clear it in one go */}
            {viewItems.length > 0 && (
              <div className="mb-4 flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  {searchQuery.trim()
                    ? `${visibleItems.length} of ${viewItems.length} items`
                    : `${viewItems.length} item${viewItems.length === 1 ? "" : "s"}`}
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
            ) : viewItems.length === 0 ? (
              // This view is empty but items exist elsewhere — say so,
              // instead of pretending the whole list is empty.
              <div className="space-y-4">
                <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center">
                  <ShoppingCart className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
                  <p className="text-sm text-muted-foreground">
                    {view === "none"
                      ? "No items with no store yet"
                      : `No items for ${viewName} yet`}
                  </p>
                  <p className="mb-4 text-xs text-muted-foreground/60">
                    You have {items.length} item{items.length === 1 ? "" : "s"} elsewhere on your list.
                  </p>
                  <Button variant="outline" size="sm" onClick={() => selectView("all")}>
                    View all stores
                  </Button>
                </div>
                {renderMoveUnassigned()}
                {renderOtherGroups()}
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
                {visibleItems.length === 0 && (
                  <p className="py-4 text-center text-sm text-muted-foreground">
                    No items match &ldquo;{searchQuery}&rdquo;
                  </p>
                )}

                {/* Items in other stores stay visible as pointers */}
                {renderMoveUnassigned()}
                {renderOtherGroups()}

                {view === "all" ? (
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
          <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
            <Button variant="ghost" onClick={() => setUnmappedItem(null)}>
              Skip
            </Button>
            <Button
              variant="ghost"
              className="text-muted-foreground"
              onClick={() => {
                setAislePromptSuppressed(true);
                setUnmappedItem(null);
              }}
            >
              Don&apos;t ask again
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={clearConfirmOpen} onOpenChange={setClearConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear checked items?</AlertDialogTitle>
            <AlertDialogDescription>
              This will delete {checkedInView.length} checked item{checkedInView.length === 1 ? "" : "s"} {viewScopeLabel}. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => { void clearChecked(); }}>
              Delete {checkedInView.length} item{checkedInView.length === 1 ? "" : "s"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={clearAllConfirmOpen} onOpenChange={setClearAllConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {view === "all"
                ? "Clear your whole list?"
                : view === "none"
                  ? "Clear no-store items?"
                  : "Clear this store's list?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              This will delete all {viewItems.length} item{viewItems.length === 1 ? "" : "s"} {viewScopeLabel}, checked or not. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => { void clearAllItems(); }}>
              Delete {viewItems.length} item{viewItems.length === 1 ? "" : "s"}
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
