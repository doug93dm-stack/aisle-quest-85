import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Plus, ShoppingCart, Trash2, Check, MapPin } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

interface GroceryItem {
  id: string;
  name: string;
  aisle: number | null;
  checked: boolean;
}

const GroceryList = () => {
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [aisleDialogItem, setAisleDialogItem] = useState<GroceryItem | null>(null);
  const [aisleInput, setAisleInput] = useState("");
  const queryClient = useQueryClient();

  const { data: aisleMap } = useQuery({
    queryKey: ["aisle-map"],
    queryFn: async () => {
      const { data, error } = await supabase.from("aisle_map").select("*");
      if (error) throw error;
      return data;
    },
  });

  const lookupAisle = (itemName: string): number | null => {
    if (!aisleMap) return null;
    const normalized = itemName.toLowerCase().trim();
    const match = aisleMap.find((a) => a.item_name === normalized);
    return match ? match.aisle_number : null;
  };

  const addItem = () => {
    const name = inputValue.trim();
    if (!name) return;
    if (items.some((i) => i.name.toLowerCase() === name.toLowerCase() && !i.checked)) {
      toast.error("Item already on your list");
      return;
    }
    const aisle = lookupAisle(name);
    const newItem: GroceryItem = { id: crypto.randomUUID(), name, aisle, checked: false };
    setItems((prev) =>
      [...prev, newItem].sort((a, b) => (a.aisle ?? 999) - (b.aisle ?? 999))
    );
    setInputValue("");
    if (aisle === null) {
      setAisleDialogItem(newItem);
    }
  };

  const saveAisleMapping = async () => {
    if (!aisleDialogItem) return;
    const aisleNum = parseInt(aisleInput);
    if (isNaN(aisleNum) || aisleNum < 1 || aisleNum > 99) {
      toast.error("Enter a valid aisle number (1–99)");
      return;
    }

    const { error } = await supabase.from("aisle_map").insert({
      item_name: aisleDialogItem.name.toLowerCase().trim(),
      aisle_number: aisleNum,
    });

    if (error) {
      toast.error("Couldn't save — item may already exist in aisle map");
      return;
    }

    // Update the item in the list with the new aisle
    setItems((prev) =>
      prev
        .map((i) => (i.id === aisleDialogItem.id ? { ...i, aisle: aisleNum } : i))
        .sort((a, b) => (a.aisle ?? 999) - (b.aisle ?? 999))
    );

    await queryClient.invalidateQueries({ queryKey: ["aisle-map"] });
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

  return (
    <div className="min-h-screen bg-background px-4 py-8">
      <div className="mx-auto max-w-md">
        {/* Header */}
        <div className="mb-8 text-center">
          <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-primary/10 px-4 py-1.5">
            <ShoppingCart className="h-4 w-4 text-primary" />
            <span className="text-sm font-medium text-primary">Smart Grocery List</span>
          </div>
          <h1 className="text-2xl font-bold text-foreground">What do you need?</h1>
          <p className="text-sm text-muted-foreground">Items are sorted by aisle for an efficient trip</p>
        </div>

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
            placeholder="Add an item..."
            className="flex-1 bg-card"
          />
          <Button type="submit" size="icon" className="shrink-0">
            <Plus className="h-4 w-4" />
          </Button>
        </form>

        {/* List */}
        {items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center">
            <ShoppingCart className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">Your list is empty</p>
            <p className="text-xs text-muted-foreground/60">Try adding "milk", "bread", or "bananas"</p>
          </div>
        ) : (
          <div className="space-y-4">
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
              isn't in the aisle map yet. What aisle is it in?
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
    </div>
  );
};

export default GroceryList;
