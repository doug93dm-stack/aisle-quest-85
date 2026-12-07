import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ClipboardPaste, Sparkles, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

interface BulkImportProps {
  storeId: string;
  storeName: string;
  aisleMap: { aisle_number: number; item_name: string }[];
  existingItems: string[];
  // Returns true only when the items were actually inserted, so the
  // dialog can stay open (and skip the success toast) on failure.
  onImport: (items: { name: string; aisle: number | null }[]) => Promise<boolean> | boolean;
}

const BulkImport = ({ storeId, storeName, aisleMap, existingItems, onImport }: BulkImportProps) => {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [processing, setProcessing] = useState(false);

  // Build aisle map grouped by aisle number for AI context
  const aisleContext = aisleMap.reduce<Record<number, string[]>>((acc, item) => {
    if (!acc[item.aisle_number]) acc[item.aisle_number] = [];
    acc[item.aisle_number].push(item.item_name);
    return acc;
  }, {});

  const handleImport = async () => {
    const lines = text
      .split(/[\n,;]+/)
      .map((l) => l.replace(/^[-•*\d.)\s]+/, "").trim().toLowerCase())
      .filter((l) => l.length > 0 && l.length < 100);

    if (lines.length === 0) {
      toast.error("No items found — paste a list of grocery items");
      return;
    }

    // Deduplicate against existing list
    const existingSet = new Set(existingItems.map((n) => n.toLowerCase()));
    const newItems = lines.filter((l) => !existingSet.has(l));

    if (newItems.length === 0) {
      toast.info("All items are already on your list");
      return;
    }

    if (newItems.length > 100) {
      toast.error("Maximum 100 items at once");
      return;
    }

    setProcessing(true);
    try {
      const { data, error } = await supabase.functions.invoke("bulk-aisle-sort", {
        body: { items: newItems, aisleMap: aisleContext },
      });

      if (error) throw error;

      const sortedItems: { name: string; aisle: number | null }[] =
        data?.sorted_items?.map((item: any) => ({
          name: String(item.name).toLowerCase().trim(),
          aisle: typeof item.aisle === "number" ? item.aisle : null,
        })) ?? newItems.map((n) => ({ name: n, aisle: null }));

      const ok = await onImport(sortedItems);
      if (!ok) {
        // Insert failed — the parent already toasted the error. Keep the
        // dialog open (and the pasted text) so the user can retry.
        return;
      }
      toast.success(`Added ${sortedItems.length} items to your list!`);
      setText("");
      setOpen(false);
    } catch (e: any) {
      console.error("Bulk import error:", e);
      if (e?.message?.includes("429") || e?.status === 429) {
        toast.error("Rate limited — please try again in a moment");
      } else if (e?.message?.includes("402") || e?.status === 402) {
        toast.error("AI credits exhausted — please add funds");
      } else {
        toast.error("Failed to process items. Try again.");
      }
    } finally {
      setProcessing(false);
    }
  };

  const lineCount = text
    .split(/[\n,;]+/)
    .map((l) => l.replace(/^[-•*\d.)\s]+/, "").trim())
    .filter((l) => l.length > 0).length;

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="gap-1.5 text-xs"
        onClick={() => setOpen(true)}
      >
        <ClipboardPaste className="h-3.5 w-3.5" />
        Paste List
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" />
              Bulk Import
            </DialogTitle>
            <DialogDescription>
              Paste your grocery list from notes or a text message. AI will sort every item into the right aisle at{" "}
              <span className="font-semibold text-foreground">{storeName}</span>.
            </DialogDescription>
          </DialogHeader>

          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={`milk\nbread\nbananas\nchicken breast\n...or comma-separated`}
            className="min-h-[160px] text-sm"
            disabled={processing}
          />

          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">
              {lineCount > 0 ? `${lineCount} item${lineCount !== 1 ? "s" : ""} detected` : "Paste items above"}
            </span>
            <Button
              onClick={handleImport}
              disabled={processing || lineCount === 0}
              className="gap-2"
            >
              {processing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Sorting...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Sort & Add All
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default BulkImport;
