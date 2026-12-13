import { useState, type ReactNode } from "react";
import { ArrowLeft, Check, ChevronDown, Flag, MoonStar, ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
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
import {
  getNextAislePrompt,
  getShopProgress,
  groupUncheckedByAisle,
  tryVibrate,
  type ShopItem,
} from "@/lib/shopMode";
import { useWakeLock } from "@/hooks/useWakeLock";
import StoreChips, { type StoreChip } from "@/components/StoreChips";
import { cn } from "@/lib/utils";

interface ShopModeProps {
  /** Items in the current view (one store, no store, or all). */
  items: ShopItem[];
  storeName?: string;
  map?: ReactNode;
  /** Store filter chips; switching re-filters items/map via the parent. */
  chips?: StoreChip[];
  selectedView?: string;
  onSelectView?: (key: string) => void;
  /** Picked/total across every store, when more than one has items. */
  overall?: { picked: number; total: number } | null;
  /** Unchecked items waiting at other stores (or with no store). */
  remainingElsewhere?: { key: string; label: string; count: number }[];
  onToggle: (id: string) => void;
  onClearChecked: () => void;
  onExit: () => void;
}

function ShopItemRow({
  item,
  onToggle,
}: {
  item: ShopItem;
  onToggle: (item: ShopItem) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onToggle(item)}
      className="flex min-h-[56px] w-full items-center gap-3 rounded-lg bg-card px-3 py-2.5 text-left shadow-sm transition-colors hover:bg-secondary active:bg-secondary"
      aria-label={
        item.checked ? `Uncheck ${item.name}` : `Mark ${item.name} as picked`
      }
    >
      <span
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
          item.checked
            ? "border-primary bg-primary"
            : "border-primary/30"
        )}
        aria-hidden="true"
      >
        {item.checked && (
          <Check className="h-5 w-5 text-primary-foreground" aria-hidden="true" />
        )}
      </span>
      <span
        className={cn(
          "flex-1 text-base capitalize",
          item.checked
            ? "text-muted-foreground line-through"
            : "text-card-foreground"
        )}
      >
        {item.name}
      </span>
    </button>
  );
}

export default function ShopMode({
  items,
  storeName,
  map,
  chips,
  selectedView,
  onSelectView,
  overall,
  remainingElsewhere = [],
  onToggle,
  onClearChecked,
  onExit,
}: ShopModeProps) {
  // Keep the screen awake while shopping; the hook no-ops gracefully
  // where the Wake Lock API is unavailable.
  const { held: wakeLockHeld } = useWakeLock(true);
  const [pickedOpen, setPickedOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(true);
  const [finishOpen, setFinishOpen] = useState(false);

  const { picked, total, percent } = getShopProgress(items);
  const remaining = total - picked;

  const topBar = (
    <div className="mb-4 flex items-center justify-between">
      <Button variant="ghost" size="sm" onClick={onExit}>
        <ArrowLeft className="mr-1 h-4 w-4" aria-hidden="true" />
        Back to list
      </Button>
      {wakeLockHeld && (
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
          <MoonStar className="h-3.5 w-3.5" aria-hidden="true" />
          Screen stays awake
        </span>
      )}
    </div>
  );

  const chipsRow =
    chips && onSelectView ? (
      <div className="mb-4">
        <StoreChips
          chips={chips}
          selectedKey={selectedView ?? "all"}
          onSelect={onSelectView}
        />
      </div>
    ) : null;

  // Empty view: if other stores still have items, keep the chips so
  // the shopper can switch instead of hitting a dead end.
  if (items.length === 0) {
    const hasItemsElsewhere = chips?.some(
      (c) => c.key !== "all" && c.key !== selectedView && c.count > 0
    );
    if (hasItemsElsewhere) {
      return (
        <div>
          {topBar}
          {chipsRow}
          <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center">
            <ShoppingCart className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
            <p className="text-base font-medium text-foreground">
              No items here yet
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {storeName
                ? `Nothing on your list for ${storeName}. Pick another store above.`
                : "Pick another store above to keep shopping."}
            </p>
          </div>
        </div>
      );
    }
    return (
      <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center">
        <ShoppingCart className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
        <p className="text-base font-medium text-foreground">
          Your list is empty
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          Add some items first, then come back to shop mode when
          you&apos;re ready.
        </p>
        <Button className="mt-4" onClick={onExit}>
          Back to list
        </Button>
      </div>
    );
  }

  const groups = groupUncheckedByAisle(items);
  const nextPrompt = getNextAislePrompt(groups);
  const checkedItems = items.filter((i) => i.checked);
  const allPicked = total > 0 && picked === total;

  const handleToggle = (item: ShopItem) => {
    // Only buzz when picking an item up, not when unchecking one.
    if (!item.checked) {
      tryVibrate(10);
    }
    onToggle(item.id);
  };

  const nextGroupItemCount =
    nextPrompt != null
      ? groups.find((g) => g.aisle === nextPrompt.aisle)?.items.length ?? 0
      : 0;
  const nextHasMore =
    nextPrompt != null &&
    nextGroupItemCount > nextPrompt.sampleItems.length;

  const stillElsewhere = remainingElsewhere.filter((g) => g.count > 0);
  // Done here, more to get elsewhere: clear this store's picked items
  // and jump straight into the next store, staying in shop mode.
  const continueAt = (key: string) => {
    setFinishOpen(false);
    onClearChecked();
    onSelectView?.(key);
  };
  const stillText = stillElsewhere
    .map((g) => `${g.count} item${g.count === 1 ? "" : "s"} at ${g.label}`)
    .join(", ");

  return (
    <div>
      {topBar}
      {chipsRow}

        {/* Progress header */}
        <div className="mb-4">
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <h1 className="text-2xl font-bold text-foreground">Shop mode</h1>
            <span className="shrink-0 text-sm font-medium text-foreground">
              {picked} of {total} picked
              {overall && (
                <span className="text-muted-foreground">
                  {" "}&middot; {overall.picked} of {overall.total} overall
                </span>
              )}
            </span>
          </div>
          {storeName && (
            <p className="mb-2 text-sm text-muted-foreground">
              Shopping at <span className="font-medium text-foreground">{storeName}</span>
            </p>
          )}
          <Progress value={percent} aria-label="Shopping progress" />
        </div>

        {/* Next aisle banner / all-picked state */}
        {allPicked ? (
          <div className="mb-4 rounded-xl bg-primary/10 px-4 py-3">
            <div className="flex items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary">
                <Check className="h-5 w-5 text-primary-foreground" aria-hidden="true" />
              </span>
              <div>
                <p className="text-base font-semibold text-foreground">
                  {stillElsewhere.length > 0 && storeName
                    ? `All picked at ${storeName}!`
                    : "All picked!"}
                </p>
                <p className="text-sm text-muted-foreground">
                  {stillElsewhere.length > 0
                    ? `Still to get: ${stillText}.`
                    : "Everything on your list is in the trolley. Ready to check out."}
                </p>
              </div>
            </div>
            {stillElsewhere.length > 0 && onSelectView && (
              <div className="mt-3 space-y-2">
                {stillElsewhere.map((g) => (
                  <Button
                    key={g.key}
                    className="w-full"
                    onClick={() => continueAt(g.key)}
                  >
                    Continue at {g.label} ({g.count} left)
                  </Button>
                ))}
              </div>
            )}
          </div>
        ) : nextPrompt ? (
          <div
            data-testid="next-aisle-banner"
            className="mb-4 flex items-start gap-3 rounded-xl bg-primary/10 px-4 py-3"
          >
            <Flag className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <p className="text-base font-semibold text-foreground">
                Next: {nextPrompt.label}{" "}
                <span className="font-normal text-muted-foreground">
                  &middot; {nextPrompt.sampleItems.join(", ")}
                  {nextHasMore ? ", \u2026" : ""}
                </span>
              </p>
            </div>
          </div>
        ) : null}

        {/* Store map, expanded by default */}
        {map ? (
          <Collapsible
            open={mapOpen}
            onOpenChange={setMapOpen}
            className="mb-4"
          >
            <CollapsibleTrigger className="flex w-full items-center justify-between rounded-lg bg-card px-3 py-3 text-left shadow-sm transition-colors hover:bg-secondary">
              <span className="text-sm font-medium text-foreground">
                Store map
              </span>
              <span className="flex items-center gap-1 text-sm text-muted-foreground">
                {mapOpen ? "Hide map" : "Show map"}
                <ChevronDown
                  className={cn(
                    "h-5 w-5 transition-transform",
                    mapOpen && "rotate-180"
                  )}
                  aria-hidden="true"
                />
              </span>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-1">{map}</CollapsibleContent>
          </Collapsible>
        ) : (
          <p className="mb-4 text-sm text-muted-foreground">
            Pick a store to see its map
          </p>
        )}

        {/* Remaining items, grouped by aisle */}
        <div data-testid="remaining-items" className="space-y-4">
          {groups.map((group) => (
            <div key={group.aisle ?? "unknown"}>
              <div className="mb-2 flex items-center gap-2">
                <span className="inline-flex items-center rounded-md bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">
                  {group.label}
                </span>
                <span className="text-xs text-muted-foreground">
                  {group.items.length} item{group.items.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="space-y-1">
                {group.items.map((item) => (
                  <ShopItemRow key={item.id} item={item} onToggle={handleToggle} />
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Picked items, collapsed by default */}
        {checkedItems.length > 0 && (
          <Collapsible
            open={pickedOpen}
            onOpenChange={setPickedOpen}
            className="mt-6"
          >
            <CollapsibleTrigger className="flex w-full items-center justify-between rounded-lg bg-card px-3 py-3 text-left shadow-sm transition-colors hover:bg-secondary">
              <span className="text-sm font-medium text-foreground">
                Picked ({checkedItems.length})
              </span>
              <ChevronDown
                className={cn(
                  "h-5 w-5 text-muted-foreground transition-transform",
                  pickedOpen && "rotate-180"
                )}
                aria-hidden="true"
              />
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-1 space-y-1">
              {checkedItems.map((item) => (
                <ShopItemRow key={item.id} item={item} onToggle={handleToggle} />
              ))}
            </CollapsibleContent>
          </Collapsible>
        )}

        {/* Finish */}
        <Button
          size="lg"
          className="mt-6 w-full text-base"
          onClick={() => setFinishOpen(true)}
        >
          <Flag className="mr-2 h-5 w-5" aria-hidden="true" />
          Finish shopping
        </Button>

      {/* Finish summary dialog */}
      <AlertDialog open={finishOpen} onOpenChange={setFinishOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Finish shopping?</AlertDialogTitle>
            <AlertDialogDescription>
              You picked {picked} of {total} items
              {storeName ? ` at ${storeName}` : ""}
              {remaining > 0
                ? ` \u2014 ${remaining} still on the list.`
                : "."}
              {overall &&
                ` Across all stores: ${overall.picked} of ${overall.total} picked.`}
              {stillElsewhere.length > 0 &&
                ` Still to get elsewhere: ${stillText}.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
            {stillElsewhere.length > 0 &&
              onSelectView &&
              stillElsewhere.map((g) => (
                <AlertDialogAction key={g.key} onClick={() => continueAt(g.key)}>
                  Continue at {g.label} ({g.count} left)
                </AlertDialogAction>
              ))}
            <AlertDialogAction
              onClick={() => {
                onClearChecked();
                onExit();
              }}
            >
              Clear picked items
            </AlertDialogAction>
            <AlertDialogAction
              onClick={onExit}
              className="bg-secondary text-secondary-foreground hover:bg-secondary/80"
            >
              Keep list &amp; exit
            </AlertDialogAction>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
