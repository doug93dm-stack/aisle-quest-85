import { useState, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchMajorChainStores } from "@/lib/fetchStores";
import { useAuth } from "@/hooks/useAuth";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Search,
  Store as StoreIcon,
  Plus,
  MapPin,
  Info,
  ArrowLeft,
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

const KNOWN_RETAILERS = [
  "woolworths", "woolies", "coles", "aldi", "iga", "costco", "foodworks", "spar",
];

const titleCase = (s: string) =>
  s.trim().split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");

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

  // Create store modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newStoreName, setNewStoreName] = useState("");
  const [newStoreSuburb, setNewStoreSuburb] = useState("");
  const [newStoreAddress, setNewStoreAddress] = useState("");
  const [creating, setCreating] = useState(false);

  // Explicit column list (not "*"): search, distance sorting and the
  // result rows need address/postcode/latitude/longitude. address and
  // postcode only exist in the live DB once the pending migration
  // adding them to public.stores is applied.
  // Fetch via fetchMajorChainStores: a plain select is capped at 1,000
  // rows by PostgREST, which silently dropped every store alphabetically
  // after "Port Melbourne IGA" — including all Woolworths — from search.
  const { data: stores, isError: isStoresError, refetch: refetchStores } = useQuery({
    queryKey: ["stores"],
    queryFn: fetchMajorChainStores,
  });

  // Only stores with a suburb value
  const storesWithSuburb = useMemo(() => {
    return (stores ?? []).filter((s) => s.suburb && s.suburb.trim().length > 0);
  }, [stores]);

  const parsedSearch = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return null;
    const tokens = q.split(/\s+/);
    const lowerTokens = tokens.map((t) => t.toLowerCase());
    const retailerIdx = lowerTokens.findIndex((t) => KNOWN_RETAILERS.includes(t));

    if (retailerIdx >= 0) {
      const retailer = tokens[retailerIdx];
      const rest = [...tokens.slice(0, retailerIdx), ...tokens.slice(retailerIdx + 1)].join(" ").trim();
      return { retailer, suburb: rest, isRetailerOnly: rest.length === 0 };
    }
    return { retailer: "", suburb: q, isRetailerOnly: false };
  }, [searchQuery]);

  const filteredStores = useMemo(() => {
    if (!parsedSearch) return [];
    const { retailer, suburb } = parsedSearch;
    const r = retailer.toLowerCase();
    // Every remaining token must match the store's name, suburb or
    // postcode, so "Woolworths 3121" and "Rowville 3121" both work.
    const tokens = suburb.toLowerCase().split(/\s+/).filter(Boolean);

    return storesWithSuburb.filter((store) => {
      const storeName = (store.name || "").toLowerCase();
      const storeSuburb = (store.suburb || "").toLowerCase();
      const storePostcode = (store.postcode || "").toLowerCase();
      const retailerOk = r ? storeName.includes(r) : true;
      const tokensOk = tokens.every(
        (t) => storeName.includes(t) || storeSuburb.includes(t) || storePostcode.includes(t)
      );
      return retailerOk && tokensOk;
    });
  }, [storesWithSuburb, parsedSearch]);

  const showResults = searchQuery.trim().length > 0 || locationDetected;

  const handleOpenCreateModal = () => {
    // Pre-fill from parsed search if available
    if (parsedSearch) {
      setNewStoreName(parsedSearch.retailer ? titleCase(parsedSearch.retailer) : "");
      setNewStoreSuburb(parsedSearch.suburb ? titleCase(parsedSearch.suburb) : "");
    } else {
      setNewStoreName("");
      setNewStoreSuburb(userCoords ? "" : "");
    }
    // Auto-fill suburb from search query if no retailer was detected
    if (!parsedSearch?.retailer && searchQuery.trim()) {
      setNewStoreSuburb(titleCase(searchQuery.trim()));
      setNewStoreName("");
    }
    setNewStoreAddress("");
    setShowCreateModal(true);
  };

  const handleCreateStore = async () => {
    if (!user) { toast.error("Please sign in to add a store"); return; }
    if (!newStoreName.trim() || !newStoreSuburb.trim()) {
      toast.error("Store name and suburb are required");
      return;
    }
    setCreating(true);
    const name = titleCase(newStoreName);
    const suburb = titleCase(newStoreSuburb);
    // Persist the optional address the form collects, plus GPS coords
    // when we have them (captured via "Use my current location" —
    // only accurate if the user is at the store when creating it).
    // address only exists in the live DB once the pending migration
    // adding it to public.stores is applied.
    const { data, error } = await supabase
      .from("stores")
      .insert({
        name,
        suburb,
        address: newStoreAddress.trim() || null,
        created_by: user.id,
        latitude: userCoords?.lat ?? null,
        longitude: userCoords?.lng ?? null,
      })
      .select()
      .single();
    setCreating(false);
    if (error) { toast.error("Couldn't create store"); return; }
    await queryClient.invalidateQueries({ queryKey: ["stores"] });
    onStoreSelect(data.id);
    setSearchQuery("");
    setShowCreateModal(false);
    toast.success(`Created "${name} — ${suburb}". You can now map its aisles!`);
  };

  const handleSelect = (storeId: string) => {
    onStoreSelect(storeId);
    const store = storesWithSuburb.find((s) => s.id === storeId);
    if (store) setSearchQuery(store.suburb ? `${store.name} ${store.suburb}` : store.name);
  };

  const handleUseLocation = () => {
    if (!("geolocation" in navigator)) { toast.error("Geolocation is not supported on this device"); return; }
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
        toast.error(err.code === err.PERMISSION_DENIED ? "Location permission denied" : "Couldn't get your location");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const haversineKm = (aLat: number, aLng: number, bLat: number, bLng: number) => {
    const R = 6371;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(bLat - aLat);
    const dLng = toRad(bLng - aLng);
    const lat1 = toRad(aLat);
    const lat2 = toRad(bLat);
    const h = Math.sin(dLat / 2) ** 2 + Math.sin(dLng / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
    return 2 * R * Math.asin(Math.sqrt(h));
  };

  const isGeolocationMode = searchQuery.trim().length === 0 && locationDetected;
  const baseResults = isGeolocationMode ? storesWithSuburb : filteredStores;

  const MAX_RESULTS = 25;

  const resultsToShow = useMemo(() => {
    const withDistance = baseResults.map((s) => {
      const distanceKm =
        userCoords && typeof s.latitude === "number" && typeof s.longitude === "number"
          ? haversineKm(userCoords.lat, userCoords.lng, s.latitude, s.longitude)
          : null;
      return { ...s, distanceKm };
    });
    const sorted = [...withDistance].sort((a, b) => {
      if (userCoords) {
        // Closest first; stores without coords fall back to name order
        // after the ones with a distance.
        if (a.distanceKm == null && b.distanceKm == null) {
          return (a.name || "").localeCompare(b.name || "");
        }
        if (a.distanceKm == null) return 1;
        if (b.distanceKm == null) return -1;
        return a.distanceKm - b.distanceKm;
      }
      return (a.name || "").localeCompare(b.name || "");
    });
    return { results: sorted.slice(0, MAX_RESULTS), total: sorted.length };
  }, [baseResults, userCoords]);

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
              onClick={() => { onStoreSelect(""); setSearchQuery(""); setLocationDetected(false); }}
              className="ml-auto text-xs text-muted-foreground hover:text-foreground"
            >
              Change
            </button>
          </div>
        )}

        <h2 className="mb-1 text-lg font-semibold text-foreground">Find your store</h2>
        <p className="mb-4 text-sm text-muted-foreground">We'll sort your shopping list by aisle</p>

        {/* Use my current location — top of card */}
        <Button
          onClick={handleUseLocation}
          disabled={locating}
          className="mb-4 h-11 w-full gap-2 text-sm font-semibold"
        >
          {locating ? <Loader2 className="h-4 w-4 animate-spin" /> : <MapPin className="h-4 w-4" />}
          {locating ? "Detecting location..." : "Use my current location"}
        </Button>

        {/* OR divider */}
        <div className="mb-4 flex items-center gap-3">
          <div className="h-px flex-1 bg-border" />
          <span className="text-xs uppercase tracking-wider text-muted-foreground">or</span>
          <div className="h-px flex-1 bg-border" />
        </div>

        {/* Address search */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (e.target.value.trim().length > 0) setLocationDetected(false);
            }}
            placeholder="Search by store name, suburb or postcode — e.g. Woolworths Rowville or 3121"
            className="h-11 bg-background pl-9 pr-9"
          />
          {searchQuery.length > 0 && (
            <button
              type="button"
              onClick={() => { setSearchQuery(""); setLocationDetected(false); }}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Search help — Popover, not Tooltip: hover tooltips never open
            on touch devices, and this is the main way in-store users get
            help. Copy matches what search actually does (store name /
            suburb / postcode). */}
        <div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" className="inline-flex items-center gap-1.5 hover:text-foreground">
                <Info className="h-3.5 w-3.5" />
                <span>Need help searching?</span>
              </button>
            </PopoverTrigger>
            <PopoverContent side="bottom" align="start" className="max-w-xs text-xs">
              Search by store name, suburb or postcode — e.g. Woolworths Rowville, or 3121 on its own.
            </PopoverContent>
          </Popover>
        </div>

        {/* Store search error state (P1-11) */}
        {isStoresError && (
          <div role="alert" className="mt-4 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-4 text-center">
            <p className="text-sm font-medium text-foreground">Couldn't load stores</p>
            <p className="mb-3 mt-1 text-xs text-muted-foreground">
              Check your connection and try again.
            </p>
            <Button variant="outline" size="sm" onClick={() => refetchStores()}>
              Try again
            </Button>
          </div>
        )}

        {/* Results — only when typing or after geolocation (and not on error) */}
        {showResults && !isStoresError && (
          <div className="mt-4 space-y-2">
            {resultsToShow.results.length > 0 ? (
              <>
                {resultsToShow.total > MAX_RESULTS && (
                  <p className="text-xs text-muted-foreground">
                    Showing {MAX_RESULTS} of {resultsToShow.total} stores — refine your search to narrow it down.
                  </p>
                )}
                {resultsToShow.results.map((store) => {
                  const isSelected = store.id === selectedStoreId;
                  return (
                    <button
                      key={store.id}
                      onClick={() => handleSelect(store.id)}
                      className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-all hover:border-primary/40 hover:shadow-sm ${
                        isSelected ? "border-primary bg-primary/5" : "border-border bg-background"
                      }`}
                    >
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <StoreIcon className="h-5 w-5" />
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-semibold text-foreground">{store.name}</span>
                        <span className="flex items-center gap-1 truncate text-sm text-muted-foreground">
                          <MapPin className="h-3 w-3 shrink-0" />
                          {store.suburb}
                          {store.postcode ? ` ${store.postcode}` : ""}
                          {typeof store.distanceKm === "number" && (
                            <span className="ml-1 text-xs text-muted-foreground/80">
                              · {store.distanceKm < 1
                                ? `${Math.round(store.distanceKm * 1000)} m`
                                : `${store.distanceKm.toFixed(1)} km`}
                            </span>
                          )}
                        </span>
                        {store.address && (
                          <span className="truncate text-xs text-muted-foreground">{store.address}</span>
                        )}
                      </div>
                      {isSelected && <Check className="h-4 w-4 shrink-0 text-primary" />}
                    </button>
                  );
                })}

                {/* Persistent "Can't find your store?" below results */}
                <button
                  onClick={handleOpenCreateModal}
                  className="flex w-full items-center gap-2 rounded-xl border border-dashed border-primary/40 bg-primary/5 px-4 py-3 text-left text-sm font-medium text-primary transition-colors hover:bg-primary/10"
                >
                  <Plus className="h-4 w-4" />
                  Can't find your store? Add it here.
                </button>
              </>
            ) : (
              /* No results state */
              <div className="rounded-xl border border-dashed border-border bg-background px-4 py-6 text-center">
                <p className="text-sm text-muted-foreground mb-3">
                  We couldn't find a matching store nearby.
                </p>
                <Button
                  onClick={handleOpenCreateModal}
                  className="gap-2"
                >
                  <Plus className="h-4 w-4" />
                  Create New Store
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Create Store Modal */}
      <Dialog open={showCreateModal} onOpenChange={setShowCreateModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add a New Store</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="space-y-2">
              <Label htmlFor="store-name">Store Name</Label>
              <Input
                id="store-name"
                value={newStoreName}
                onChange={(e) => setNewStoreName(e.target.value)}
                placeholder="e.g. Coles, IGA, local grocer"
                className="h-11"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="store-suburb">Suburb</Label>
              <Input
                id="store-suburb"
                value={newStoreSuburb}
                onChange={(e) => setNewStoreSuburb(e.target.value)}
                placeholder="e.g. Lilydale"
                className="h-11"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="store-address">
                Address <span className="text-muted-foreground font-normal">(optional)</span>
              </Label>
              <Input
                id="store-address"
                value={newStoreAddress}
                onChange={(e) => setNewStoreAddress(e.target.value)}
                placeholder="e.g. 123 Main St"
                className="h-11"
              />
            </div>
            <Button
              onClick={handleCreateStore}
              disabled={creating || !newStoreName.trim() || !newStoreSuburb.trim()}
              className="h-11 w-full gap-2 font-semibold"
            >
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {creating ? "Creating..." : "Create Store"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default StoreSearch;
