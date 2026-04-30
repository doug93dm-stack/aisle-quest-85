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
  X,
} from "lucide-react";
import { toast } from "sonner";

interface StoreSearchProps {
  selectedStoreId: string;
  onStoreSelect: (storeId: string) => void;
  onBack?: () => void;
  appName?: string;
}

// Known retailer brand names — used to split a query like
// "Coles Mooroolbark" into { retailer: 'Coles', suburb: 'Mooroolbark' }
// without truncating multi-word suburbs like "Endeavour Hills".
const KNOWN_RETAILERS = [
  "woolworths",
  "woolies",
  "coles",
  "aldi",
  "iga",
  "costco",
  "foodworks",
  "spar",
];

const titleCase = (s: string) =>
  s
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");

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
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);

  const { data: stores } = useQuery({
    queryKey: ["stores"],
    queryFn: async () => {
      const { data, error } = await supabase.from("stores").select("*").order("name");
      if (error) throw error;
      return data;
    },
  });

  // Parse the query into a possible retailer + suburb pair, recognising
  // the known retailer keyword in any position so multi-word suburbs are
  // preserved.
  const parsedSearch = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return null;
    const tokens = q.split(/\s+/);
    const lowerTokens = tokens.map((t) => t.toLowerCase());
    const retailerIdx = lowerTokens.findIndex((t) => KNOWN_RETAILERS.includes(t));

    if (retailerIdx >= 0) {
      const retailer = tokens[retailerIdx];
      const rest = [...tokens.slice(0, retailerIdx), ...tokens.slice(retailerIdx + 1)]
        .join(" ")
        .trim();
      return { retailer, suburb: rest, isRetailerOnly: rest.length === 0 };
    }
    // No known retailer in the query — treat the whole thing as suburb/free text
    return { retailer: "", suburb: q, isRetailerOnly: false };
  }, [searchQuery]);

  // Smart filter: match if either the retailer name OR the suburb contains
  // the relevant token. Typing 'Coles' shows only Coles. Typing
  // 'Mooroolbark' shows only stores in Mooroolbark.
  const filteredStores = useMemo(() => {
    if (!stores) return [];
    if (!parsedSearch) return [];

    const { retailer, suburb } = parsedSearch;
    const r = retailer.toLowerCase();
    const s = suburb.toLowerCase();

    return stores.filter((store) => {
      const storeName = (store.name || "").toLowerCase();
      const storeSuburb = (store.suburb || "").toLowerCase();

      const retailerOk = r ? storeName.includes(r) : true;
      const suburbOk = s
        ? storeSuburb.includes(s) || storeName.includes(s)
        : true;

      return retailerOk && suburbOk;
    });
  }, [stores, parsedSearch]);

  const hasExactMatch = useMemo(() => {
    if (!parsedSearch || !stores) return false;
    const r = parsedSearch.retailer.toLowerCase();
    const s = parsedSearch.suburb.toLowerCase();
    return stores.some(
      (store) =>
        (store.name || "").toLowerCase() === r &&
        (store.suburb || "").toLowerCase() === s
    );
  }, [parsedSearch, stores]);

  // Only offer "Map this store" when we have BOTH a known retailer and a
  // suburb, and there is no existing match.
  const showCreateButton =
    !!parsedSearch &&
    !!parsedSearch.retailer &&
    !!parsedSearch.suburb &&
    !hasExactMatch;

  const showResults = searchQuery.trim().length > 0 || locationDetected;

  const createStore = async () => {
    if (!parsedSearch || !user) return;
    const name = titleCase(parsedSearch.retailer);
    const suburb = titleCase(parsedSearch.suburb);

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
      (pos) => {
        setUserCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocationDetected(true);
        setSearchQuery("");
        setLocating(false);
        toast.success("Location detected — sorted by closest first");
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

  // Haversine distance in kilometres between two lat/lng points.
  const haversineKm = (
    aLat: number,
    aLng: number,
    bLat: number,
    bLng: number
  ) => {
    const R = 6371; // Earth radius in km
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(bLat - aLat);
    const dLng = toRad(bLng - aLng);
    const lat1 = toRad(aLat);
    const lat2 = toRad(bLat);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.sin(dLng / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
    return 2 * R * Math.asin(Math.sqrt(h));
  };

  // When location is detected (and no search typed), show all stores as
  // candidates — they'll be ranked by distance and capped to the 5 closest.
  // Otherwise show smart-filtered results from the typed query.
  const isGeolocationMode =
    searchQuery.trim().length === 0 && locationDetected;
  const baseResults = isGeolocationMode ? stores ?? [] : filteredStores;

  // Annotate with distance and sort closest first when we have user coords.
  const resultsToShow = useMemo(() => {
    if (!userCoords) {
      return baseResults.map((s) => ({ ...s, distanceKm: null as number | null }));
    }

    const withDistance = baseResults.map((s) => {
      const lat = (s as any).latitude as number | null;
      const lng = (s as any).longitude as number | null;
      const distanceKm =
        typeof lat === "number" && typeof lng === "number"
          ? haversineKm(userCoords.lat, userCoords.lng, lat, lng)
          : null;
      return { ...s, distanceKm };
    });

    // Closest first; stores without coordinates fall to the bottom.
    const sorted = withDistance.sort((a, b) => {
      if (a.distanceKm == null && b.distanceKm == null) return 0;
      if (a.distanceKm == null) return 1;
      if (b.distanceKm == null) return -1;
      return a.distanceKm - b.distanceKm;
    });

    // In pure geolocation mode (no typed query), only show the 5 closest.
    return isGeolocationMode ? sorted.slice(0, 5) : sorted;
  }, [baseResults, userCoords, isGeolocationMode]);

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
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (e.target.value.trim().length > 0) {
                // Typing overrides the "show all nearby" state from geolocation
                setLocationDetected(false);
              }
            }}
            placeholder="Enter your street address, suburb, or postcode"
            className="h-11 bg-background pl-9 pr-9"
          />
          {searchQuery.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setLocationDetected(false);
              }}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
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

        {/* Dynamic results — only when typing or after geolocation */}
        {showResults && (
          <div className="mt-4 space-y-2">
            {resultsToShow.length > 0 ? (
              resultsToShow.map((store) => {
                const isSelected = store.id === selectedStoreId;
                return (
                  <button
                    key={store.id}
                    onClick={() => handleSelect(store.id)}
                    className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-all hover:border-primary/40 hover:shadow-sm ${
                      isSelected
                        ? "border-primary bg-primary/5"
                        : "border-border bg-background"
                    }`}
                  >
                    {/* Store logo / icon badge */}
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <StoreIcon className="h-5 w-5" />
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-semibold text-foreground">
                          {store.name}
                        </span>
                        {store.published && (
                          <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-primary">
                            Public
                          </span>
                        )}
                      </div>
                      {store.suburb && (
                        <span className="flex items-center gap-1 truncate text-sm text-muted-foreground">
                          <MapPin className="h-3 w-3 shrink-0" />
                          {store.suburb}
                          {typeof (store as any).distanceKm === "number" && (
                            <span className="ml-1 text-xs text-muted-foreground/80">
                              · {(store as any).distanceKm < 1
                                ? `${Math.round((store as any).distanceKm * 1000)} m`
                                : `${(store as any).distanceKm.toFixed(1)} km`}
                            </span>
                          )}
                        </span>
                      )}
                    </div>

                    {isSelected && (
                      <Check className="h-4 w-4 shrink-0 text-primary" />
                    )}
                  </button>
                );
              })
            ) : (
              <div className="rounded-xl border border-dashed border-border bg-background px-4 py-6 text-center">
                <p className="text-sm text-muted-foreground">
                  No stores found in this area. Try a different postcode.
                </p>
              </div>
            )}

            {showCreateButton && parsedSearch && (
              <button
                onClick={createStore}
                className="flex w-full items-center gap-2 rounded-xl border border-dashed border-primary/40 bg-primary/5 px-4 py-3 text-left text-sm font-medium text-primary transition-colors hover:bg-primary/10"
              >
                <Plus className="h-4 w-4" />
                Map this store: {titleCase(parsedSearch.retailer)} —{" "}
                {titleCase(parsedSearch.suburb)}
              </button>
            )}
          </div>
        )}
      </Card>
    </div>
  );
};

export default StoreSearch;
