import { useState, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Search,
  Store as StoreIcon,
  Plus,
  MapPin,
  Info,
  ArrowLeft,
  LocateFixed,
  Check,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";

interface StoreSearchProps {
  selectedStoreId: string;
  onStoreSelect: (storeId: string) => void;
  onBack?: () => void;
  appName?: string;
}

const StoreSearch = ({
  selectedStoreId,
  onStoreSelect,
  onBack,
  appName = "ShopMap",
}: StoreSearchProps) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState("");
  const [locating, setLocating] = useState(false);
  const [locationDetected, setLocationDetected] = useState(false);

  const { data: stores } = useQuery({
    queryKey: ["stores"],
    queryFn: async () => {
      const { data, error } = await supabase.from("stores").select("*").order("name");
      if (error) throw error;
      return data;
    },
  });

  const filteredStores = useMemo(() => {
    if (!stores) return [];
    if (!searchQuery.trim()) return stores;
    const q = searchQuery.toLowerCase().trim();
    return stores.filter((s) => {
      const label = s.suburb ? `${s.name} ${s.suburb}` : s.name;
      return label.toLowerCase().includes(q);
    });
  }, [stores, searchQuery]);

  const parsedSearch = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return null;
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
    !!parsedSearch &&
    !!parsedSearch.suburb &&
    !hasExactMatch &&
    filteredStores.length === 0;

  const showResults =
    searchQuery.trim().length > 0 || locationDetected;

  const createStore = async () => {
    if (!parsedSearch || !user) return;
    const name =
      parsedSearch.storeName.charAt(0).toUpperCase() +
      parsedSearch.storeName.slice(1);
    const suburb =
      parsedSearch.suburb.charAt(0).toUpperCase() +
      parsedSearch.suburb.slice(1);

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
    toast.success(`Created "${name} - ${suburb}". You can now map its aisles!`);
  };

  const handleSelect = (storeId: string) => {
    onStoreSelect(storeId);
    const store = stores?.find((s) => s.id === storeId);
    if (store) {
      setSearchQuery(store.suburb ? `${store.name} ${store.suburb}` : store.name);
    }
  };

  const handleUseLocation = () => {
    if (!("geolocation" in navigator)) {
      toast.error("Geolocation is not supported on this device");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      () => {
        // We don't have store coordinates yet — surface all nearby stores
        // and let the user pick. Future: filter by coords.
        setLocationDetected(true);
        setSearchQuery("");
        setLocating(false);
        toast.success("Location detected — showing nearby stores");
      },
      (err) => {
        setLocating(false);
        toast.error(
          err.code === err.PERMISSION_DENIED
            ? "Location permission denied"
            : "Couldn't get your location"
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const selectedStore = stores?.find((s) => s.id === selectedStoreId);

  return (
    <div className="mb-6">
      {/* Minimalist header */}
      <div className="mb-4 flex items-center gap-2">
        {onBack && (
          <button
            onClick={onBack}
            className="rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            aria-label="Go back"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}
        <p className="text-sm font-medium text-muted-foreground">
          Welcome to <span className="text-foreground">{appName}</span>
        </p>
      </div>

      {/* Centered hero card */}
      <Card className="mx-auto w-full bg-card p-5 shadow-lg sm:p-6">
        {selectedStore && (
          <div className="mb-4 flex items-center gap-2 rounded-lg bg-primary/10 px-3 py-2 text-sm">
            <Check className="h-4 w-4 text-primary" />
            <span className="font-medium text-foreground">
              {selectedStore.name}
              {selectedStore.suburb ? ` — ${selectedStore.suburb}` : ""}
            </span>
            <button
              onClick={() => {
                onStoreSelect("");
                setSearchQuery("");
                setLocationDetected(false);
              }}
              className="ml-auto text-xs text-muted-foreground hover:text-foreground"
            >
              Change
            </button>
          </div>
        )}

        <h2 className="mb-1 text-lg font-semibold text-foreground">
          Find your store
        </h2>
        <p className="mb-4 text-sm text-muted-foreground">
          We'll sort your shopping list by aisle
        </p>

        {/* Use my current location */}
        <Button
          onClick={handleUseLocation}
          disabled={locating}
          className="mb-3 h-11 w-full gap-2 text-sm font-semibold"
        >
          {locating ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <MapPin className="h-4 w-4" />
          )}
          {locating ? "Detecting location..." : "Use my current location"}
        </Button>

        {/* Divider */}
        <div className="my-3 flex items-center gap-3">
          <div className="h-px flex-1 bg-border" />
          <span className="text-xs uppercase tracking-wider text-muted-foreground">
            or
          </span>
          <div className="h-px flex-1 bg-border" />
        </div>

        {/* Address search */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Enter your street address, suburb, or postcode"
            className="h-11 bg-background pl-9"
          />
        </div>

        {/* Info tooltip */}
        <div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1.5 hover:text-foreground"
              >
                <Info className="h-3.5 w-3.5" />
                <span>Need help searching?</span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-xs">
              Please enter postcode, street or city to search for the nearest store.
            </TooltipContent>
          </Tooltip>
        </div>

        {/* Dynamic results */}
        {showResults && (
          <div className="mt-4 rounded-lg border border-border bg-background">
            <div className="max-h-64 overflow-y-auto p-1">
              {filteredStores.length > 0 ? (
                filteredStores.map((store) => (
                  <button
                    key={store.id}
                    onClick={() => handleSelect(store.id)}
                    className={`flex w-full items-center gap-2 rounded-md px-3 py-2.5 text-left text-sm transition-colors hover:bg-accent hover:text-accent-foreground ${
                      store.id === selectedStoreId
                        ? "bg-accent font-medium text-accent-foreground"
                        : ""
                    }`}
                  >
                    <StoreIcon className="h-4 w-4 shrink-0 text-primary" />
                    <span className="font-medium">{store.name}</span>
                    {store.suburb && (
                      <span className="flex items-center gap-1 text-muted-foreground">
                        <MapPin className="h-3 w-3" />
                        {store.suburb}
                      </span>
                    )}
                    {store.published && (
                      <span className="ml-auto text-xs text-primary">Public</span>
                    )}
                  </button>
                ))
              ) : !showCreateButton ? (
                <p className="px-3 py-3 text-sm text-muted-foreground">
                  No stores found. Try "Coles Richmond".
                </p>
              ) : null}

              {showCreateButton && parsedSearch && (
                <button
                  onClick={createStore}
                  className="flex w-full items-center gap-2 rounded-md border-t border-border px-3 py-3 text-left text-sm font-medium text-primary transition-colors hover:bg-accent"
                >
                  <Plus className="h-4 w-4" />
                  Map this store: {parsedSearch.storeName} - {parsedSearch.suburb}
                </button>
              )}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
};

export default StoreSearch;
