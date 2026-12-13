import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * One store-filter chip. `key` is the view it selects: "all" for every
 * store, "none" for unassigned items, or a store id.
 */
export interface StoreChip {
  key: string;
  label: string;
  count: number;
}

interface StoreChipsProps {
  chips: StoreChip[];
  selectedKey: string;
  onSelect: (key: string) => void;
  /** When provided, renders a trailing "+ Store" chip that opens store search. */
  onAddStore?: () => void;
}

/**
 * Horizontally scrolling row of store filter chips with live item
 * counts, shared by the List tab and Shop mode so switching stores is
 * always one tap instead of a fresh search.
 */
export default function StoreChips({
  chips,
  selectedKey,
  onSelect,
  onAddStore,
}: StoreChipsProps) {
  return (
    <div
      className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
      role="group"
      aria-label="Filter list by store"
    >
      {chips.map((chip) => {
        const selected = chip.key === selectedKey;
        return (
          <button
            key={chip.key}
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(chip.key)}
            className={cn(
              "shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
              selected
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-secondary"
            )}
          >
            {chip.label}{" "}
            <span className={selected ? "opacity-80" : "text-muted-foreground"}>
              ({chip.count})
            </span>
          </button>
        );
      })}
      {onAddStore && (
        <button
          type="button"
          onClick={onAddStore}
          className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-dashed border-primary/50 bg-card px-3 py-1.5 text-sm font-medium text-primary transition-colors hover:bg-primary/5"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Store
        </button>
      )}
    </div>
  );
}
