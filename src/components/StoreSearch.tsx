import { useState, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, Store as StoreIcon, Plus, MapPin } from "lucide-react";
import { toast } from "sonner";

interface StoreSearchProps {
  selectedStoreId: string;
  onStoreSelect: (storeId: string) => void;
}

const StoreSearch = ({ selectedStoreId, onStoreSelect }: StoreSearchProps) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState("");
  const [isFocused, setIsFocused] = useState(false);

  const { data: stores } = useQuery({
    queryKey: ["stores"],
    queryFn: async () => {
      const { data, error } = await supabase.from("stores").select("*").order("name");
      if (error) throw error;
      return data;
    },
  });

  const filteredStores = useMemo(() => {
    if (!stores || !searchQuery.trim()) return stores ?? [];
    const q = searchQuery.toLowerCase().trim();
    return stores.filter((s) => {
      const label = s.suburb ? `${s.name} ${s.suburb}` : s.name;
      return label.toLowerCase().includes(q);
    });
  }, [stores, searchQuery]);

  const parsedSearch = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return null;
    // Try to split "Coles Richmond" into storeName + suburb
    const parts = q.split(/\s+/);
    if (parts.length >= 2) {
      return { storeName: parts[0], suburb: parts.slice(1).join(" ") };
    }
    return { storeName: q, suburb: "" };
  }, [searchQuery]);

  const hasExactMatch = useMemo(() => {
    if (!parsedSearch || !stores) return false;
    const q = searchQuery.toLowerCase().trim();
    return stores.some((s) => {
      const label = s.suburb ? `${s.name} ${s.suburb}` : s.name;
      return label.toLowerCase() === q;
    });
  }, [parsedSearch, stores, searchQuery]);

  const showCreateButton =
    parsedSearch &&
    parsedSearch.suburb &&
    !hasExactMatch &&
    filteredStores.length === 0;

  const createStore = async () => {
    if (!parsedSearch || !user) return;
    const name = parsedSearch.storeName.charAt(0).toUpperCase() + parsedSearch.storeName.slice(1);
    const suburb = parsedSearch.suburb.charAt(0).toUpperCase() + parsedSearch.suburb.slice(1);

    const { data, error } = await supabase
      .from("stores")
      .insert({ name, suburb, created_by: user.id })
      .select()
      .single();

    if (error) {
      toast.error("Couldn't create store");
      return;
    }

    await queryClient.invalidateQueries({ queryKey: ["stores"] });
    onStoreSelect(data.id);
    setSearchQuery("");
    setIsFocused(false);
    toast.success(`Created "${name} - ${suburb}". You can now map its aisles!`);
  };

  const handleSelect = (storeId: string) => {
    onStoreSelect(storeId);
    const store = stores?.find((s) => s.id === storeId);
    if (store) {
      setSearchQuery(store.suburb ? `${store.name} ${store.suburb}` : store.name);
    }
    setIsFocused(false);
  };

  const selectedStore = stores?.find((s) => s.id === selectedStoreId);

  return (
    <div className="relative mb-4">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setTimeout(() => setIsFocused(false), 200)}
          placeholder="Search store & suburb (e.g. Coles Richmond)..."
          className="bg-card pl-9"
        />
      </div>

      {isFocused && (searchQuery.trim() || !selectedStoreId) && (
        <div className="absolute z-50 mt-1 w-full rounded-lg border border-border bg-popover shadow-lg">
          <div className="max-h-48 overflow-y-auto p-1">
            {filteredStores.length > 0 ? (
              filteredStores.map((store) => (
                <button
                  key={store.id}
                  onMouseDown={() => handleSelect(store.id)}
                  className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors hover:bg-accent ${
                    store.id === selectedStoreId ? "bg-accent font-medium" : ""
                  }`}
                >
                  <StoreIcon className="h-4 w-4 shrink-0 text-primary" />
                  <span>{store.name}</span>
                  {store.suburb && (
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <MapPin className="h-3 w-3" />
                      {store.suburb}
                    </span>
                  )}
                  {store.published && (
                    <span className="ml-auto text-xs text-green-600">Public</span>
                  )}
                </button>
              ))
            ) : !showCreateButton ? (
              <p className="px-3 py-2 text-sm text-muted-foreground">No stores found</p>
            ) : null}

            {showCreateButton && (
              <button
                onMouseDown={createStore}
                className="flex w-full items-center gap-2 rounded-md border-t border-border px-3 py-2.5 text-left text-sm font-medium text-primary transition-colors hover:bg-accent"
              >
                <Plus className="h-4 w-4" />
                Map this store: {parsedSearch.storeName} - {parsedSearch.suburb}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default StoreSearch;
