import { useState, useRef, useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Store, Package, ClipboardList, Globe, Lock, Unlock, PlusCircle, X, HelpCircle, Plus, XCircle, Undo2 } from "lucide-react";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import VerifyMapButton from "@/components/VerifyMapButton";
import { Input } from "@/components/ui/input";

interface StoreMapProps {
  storeId: string;
  storeName: string;
  isOwner?: boolean;
  activeAisles?: Set<number>;
  aisleItemCounts?: Record<number, { total: number; remaining: number }>;
}

interface AisleBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const DEFAULT_W = 90;
const DEFAULT_H = 120;
const LABEL_W = 100;
const LABEL_H = 28;
const MIN_W = 28;
const MIN_H = 28;
// Fixed floor plan dimensions — the inner pannable canvas. Map never grows beyond this.
const FLOOR_W = 2000;
const FLOOR_H = 2000;
// Legacy aliases — kept so existing layout math (default grid) stays consistent.
const CANVAS_W = FLOOR_W;
const CANVAS_H = FLOOR_H;
const ENTRANCE_KEY = -1;
const CHECKOUT_KEY = -2;

type InteractionMode = null | { type: "drag"; aisleNum: number; offsetX: number; offsetY: number }
  | { type: "resize"; aisleNum: number; startX: number; startY: number; startW: number; startH: number };

const draftStorageKey = (storeId: string) => `storemap-draft-${storeId}`;

const StoreMap = ({ storeId, storeName, isOwner = false, activeAisles, aisleItemCounts }: StoreMapProps) => {
  const queryClient = useQueryClient();
  const [selectedAisle, setSelectedAisle] = useState<{ number: number; items: string[] } | null>(null);
  const [isPublishing, setIsPublishing] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [interaction, setInteraction] = useState<InteractionMode>(null);
  const [localBoxes, setLocalBoxes] = useState<Record<number, AisleBox>>({});
  // Draft-mode state — only committed to DB on Save
  const [draftAisleNumbers, setDraftAisleNumbers] = useState<number[] | null>(null);
  const [draftDeletedAisles, setDraftDeletedAisles] = useState<Set<number>>(new Set());
  const [hasUnrecoveredDraft, setHasUnrecoveredDraft] = useState(false);
  // Undo stack — keeps last 3 box snapshots taken before each drag/resize
  const [undoStack, setUndoStack] = useState<Record<number, AisleBox>[]>([]);
  const canvasRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const didCenterRef = useRef(false);
  const [newItemName, setNewItemName] = useState("");
  const [autoSeeding, setAutoSeeding] = useState(false);
  const autoSeededRef = useRef(false);

  const { data: storeData } = useQuery({
    queryKey: ["store-detail", storeId],
    queryFn: async () => {
      const { data, error } = await supabase.from("stores").select("*").eq("id", storeId).single();
      if (error) throw error;
      return data;
    },
  });

  const { data: aisleMap, isLoading } = useQuery({
    queryKey: ["aisle-map", storeId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("aisle_map")
        .select("*")
        .eq("store_id", storeId)
        .order("aisle_number");
      if (error) throw error;
      return data;
    },
  });

  const { data: savedPositions } = useQuery({
    queryKey: ["aisle-positions", storeId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("aisle_positions")
        .select("*")
        .eq("store_id", storeId);
      if (error) throw error;
      return data;
    },
  });

  const aisles = (aisleMap ?? []).reduce<Record<number, string[]>>((acc, item) => {
    if (!acc[item.aisle_number]) acc[item.aisle_number] = [];
    acc[item.aisle_number].push(item.item_name);
    return acc;
  }, {});

  // Base aisle numbers from DB
  const dbAisleNumbers = Object.keys(aisles).map(Number).sort((a, b) => a - b);

  // Effective aisle numbers — uses draft list when in edit mode, otherwise DB
  const effectiveAisleNumbers = editMode && draftAisleNumbers
    ? draftAisleNumbers
    : dbAisleNumbers.filter((n) => !draftDeletedAisles.has(n));

  const sortedAisles = effectiveAisleNumbers
    .map((num) => ({ number: num, items: (aisles[num] ?? []).sort() }))
    .sort((a, b) => a.number - b.number);

  // Stable key for aisle numbers to avoid infinite useEffect loops
  const aisleNumbersKey = sortedAisles.map((a) => a.number).join(",");

  // Check for an unrecovered draft on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftStorageKey(storeId));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.boxes && Object.keys(parsed.boxes).length > 0) {
          setHasUnrecoveredDraft(true);
        }
      }
    } catch {}
  }, [storeId]);

  // Persist draft to localStorage while editing
  useEffect(() => {
    if (!editMode) return;
    try {
      localStorage.setItem(
        draftStorageKey(storeId),
        JSON.stringify({
          boxes: localBoxes,
          aisleNumbers: draftAisleNumbers,
          deleted: Array.from(draftDeletedAisles),
          savedAt: Date.now(),
        })
      );
    } catch {}
  }, [editMode, localBoxes, draftAisleNumbers, draftDeletedAisles, storeId]);

  useEffect(() => {
    // Don't overwrite the draft while editing
    if (editMode) return;

    const boxes: Record<number, AisleBox> = {};
    const nums = aisleNumbersKey ? aisleNumbersKey.split(",").map(Number) : [];
    // Seed aisles in a centered grid block (not spread across the full 2000px floor)
    const cols = 2;
    const blockW = 380;
    const blockX = (FLOOR_W - blockW) / 2;
    const gapX = (blockW - cols * DEFAULT_W) / (cols + 1);
    const gapY = 16;
    const startY = FLOOR_H / 2 - 200;
    nums.forEach((num, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      boxes[num] = {
        x: blockX + gapX + col * (DEFAULT_W + gapX),
        y: startY + row * (DEFAULT_H + gapY),
        w: DEFAULT_W,
        h: DEFAULT_H,
      };
    });
    // Center Entrance and Checkout markers on the floor as anchor points
    boxes[ENTRANCE_KEY] = { x: FLOOR_W / 2 - LABEL_W / 2, y: startY - LABEL_H - 16, w: LABEL_W, h: LABEL_H };
    boxes[CHECKOUT_KEY] = {
      x: FLOOR_W / 2 - LABEL_W / 2,
      y: startY + Math.ceil(nums.length / cols) * (DEFAULT_H + gapY) + 16,
      w: LABEL_W,
      h: LABEL_H,
    };

    const merged = { ...boxes };
    (savedPositions ?? []).forEach((p: any) => {
      merged[p.aisle_number] = { x: p.x, y: p.y, w: p.w ?? DEFAULT_W, h: p.h ?? DEFAULT_H };
    });
    setLocalBoxes(merged);
  }, [savedPositions, aisleNumbersKey, editMode]);

  // Auto-load universal template for empty stores
  useEffect(() => {
    if (sortedAisles.length === 0 && isOwner && !autoSeededRef.current && !autoSeeding && !editMode) {
      autoSeededRef.current = true;
      setAutoSeeding(true);
      createUniversalTemplate().finally(() => setAutoSeeding(false));
    }
  }, [sortedAisles.length, isOwner, editMode]);

  const enterEditMode = () => {
    // Snapshot current aisle numbers into the draft
    setDraftAisleNumbers(dbAisleNumbers);
    setDraftDeletedAisles(new Set());
    setUndoStack([]);
    setEditMode(true);
  };

  const cancelEdit = () => {
    setEditMode(false);
    setDraftAisleNumbers(null);
    setDraftDeletedAisles(new Set());
    setUndoStack([]);
    try { localStorage.removeItem(draftStorageKey(storeId)); } catch {}
    // Force a re-sync from DB
    queryClient.invalidateQueries({ queryKey: ["aisle-positions", storeId] });
    queryClient.invalidateQueries({ queryKey: ["aisle-map", storeId] });
    toast("Changes discarded");
  };

  const undoLastMove = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setLocalBoxes(previous);
    setUndoStack((prev) => prev.slice(0, -1));
    toast(`Undid last move (${undoStack.length - 1} left)`);
  };

  const recoverDraft = () => {
    try {
      const raw = localStorage.getItem(draftStorageKey(storeId));
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed?.boxes) setLocalBoxes(parsed.boxes);
      if (Array.isArray(parsed?.aisleNumbers)) setDraftAisleNumbers(parsed.aisleNumbers);
      if (Array.isArray(parsed?.deleted)) setDraftDeletedAisles(new Set(parsed.deleted));
      setEditMode(true);
      setHasUnrecoveredDraft(false);
      toast.success("Draft recovered");
    } catch {
      toast.error("Couldn't recover draft");
    }
  };

  const discardRecoveredDraft = () => {
    try { localStorage.removeItem(draftStorageKey(storeId)); } catch {}
    setHasUnrecoveredDraft(false);
  };

  const handlePointerDown = useCallback(
    (aisleNum: number, mode: "drag" | "resize", e: React.PointerEvent) => {
      if (!editMode) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;
      const box = localBoxes[aisleNum];
      if (!box) return;

      // Snapshot for undo (keep most recent 3)
      setUndoStack((prev) => [...prev, localBoxes].slice(-3));

      if (mode === "drag") {
        setInteraction({
          type: "drag",
          aisleNum,
          offsetX: e.clientX - rect.left - box.x,
          offsetY: e.clientY - rect.top - box.y,
        });
      } else {
        setInteraction({
          type: "resize",
          aisleNum,
          startX: e.clientX,
          startY: e.clientY,
          startW: box.w,
          startH: box.h,
        });
      }
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    [editMode, localBoxes]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!interaction) return;
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;

      if (interaction.type === "drag") {
        const box = localBoxes[interaction.aisleNum];
        if (!box) return;
        const x = Math.max(0, Math.min(FLOOR_W - box.w, e.clientX - rect.left - interaction.offsetX));
        const y = Math.max(0, Math.min(FLOOR_H - box.h, e.clientY - rect.top - interaction.offsetY));
        setLocalBoxes((prev) => ({ ...prev, [interaction.aisleNum]: { ...prev[interaction.aisleNum], x, y } }));
      } else {
        const dx = e.clientX - interaction.startX;
        const dy = e.clientY - interaction.startY;
        const w = Math.max(MIN_W, interaction.startW + dx);
        const h = Math.max(MIN_H, interaction.startH + dy);
        setLocalBoxes((prev) => ({ ...prev, [interaction.aisleNum]: { ...prev[interaction.aisleNum], w, h } }));
      }
    },
    [interaction, localBoxes]
  );

  const handlePointerUp = useCallback(() => {
    setInteraction(null);
  }, []);

  const savePositions = async () => {
    // 1. Insert any newly-added draft aisles into aisle_map
    const newAisleNums = (draftAisleNumbers ?? []).filter((n) => !dbAisleNumbers.includes(n) && n >= 0);
    if (newAisleNums.length > 0) {
      const newRows = newAisleNums.map((n) => ({
        store_id: storeId,
        aisle_number: n,
        item_name: `(unmapped – aisle ${n})`,
      }));
      const { error } = await supabase.from("aisle_map").insert(newRows);
      if (error) {
        toast.error("Failed to save new aisles");
        return;
      }
    }

    // 2. Delete any draft-removed aisles
    if (draftDeletedAisles.size > 0) {
      const nums = Array.from(draftDeletedAisles);
      const { error: delMapErr } = await supabase
        .from("aisle_map")
        .delete()
        .eq("store_id", storeId)
        .in("aisle_number", nums);
      const { error: delPosErr } = await supabase
        .from("aisle_positions")
        .delete()
        .eq("store_id", storeId)
        .in("aisle_number", nums);
      if (delMapErr || delPosErr) {
        toast.error("Failed to remove deleted aisles");
        return;
      }
    }

    // 3. Upsert positions for everything in the current draft
    const activeKeys = new Set<number>([
      ...(draftAisleNumbers ?? dbAisleNumbers),
      ENTRANCE_KEY,
      CHECKOUT_KEY,
    ]);
    const upserts = Object.entries(localBoxes)
      .filter(([k]) => activeKeys.has(parseInt(k)))
      .map(([aisleNum, box]) => ({
        store_id: storeId,
        aisle_number: parseInt(aisleNum),
        x: box.x,
        y: box.y,
        w: box.w,
        h: box.h,
      }));

    for (const row of upserts) {
      const { error } = await supabase
        .from("aisle_positions")
        .upsert(row, { onConflict: "store_id,aisle_number" });
      if (error) {
        toast.error("Failed to save layout");
        return;
      }
    }
    await queryClient.invalidateQueries({ queryKey: ["aisle-positions", storeId] });
    await queryClient.invalidateQueries({ queryKey: ["aisle-map", storeId] });
    try { localStorage.removeItem(draftStorageKey(storeId)); } catch {}
    setDraftAisleNumbers(null);
    setDraftDeletedAisles(new Set());
    setUndoStack([]);
    setEditMode(false);
    toast.success("Floor plan layout saved!");
  };

  // Center the scroll viewport on the floor's center on first render
  useEffect(() => {
    if (didCenterRef.current) return;
    const scroller = scrollerRef.current;
    if (!scroller) return;
    if (sortedAisles.length === 0) return;
    // Center on the entrance/checkout anchor area (middle of floor)
    scroller.scrollLeft = (FLOOR_W - scroller.clientWidth) / 2;
    scroller.scrollTop = (FLOOR_H - scroller.clientHeight) / 2 - 100;
    didCenterRef.current = true;
  }, [sortedAisles.length]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }


  const createUniversalTemplate = async () => {
    const templateItems: { aisle_number: number; item_name: string }[] = [];
    for (let i = 1; i <= 10; i++) {
      templateItems.push({ aisle_number: i, item_name: `(unmapped – aisle ${i})` });
    }
    // Aisle 0 = Produce zone, Aisle 99 = Checkouts zone
    templateItems.push({ aisle_number: 0, item_name: "(produce zone)" });

    const rows = templateItems.map((t) => ({
      store_id: storeId,
      aisle_number: t.aisle_number,
      item_name: t.item_name,
    }));
    const { error } = await supabase.from("aisle_map").insert(rows);
    if (error) {
      toast.error("Failed to create template");
      return;
    }

    // Position produce at top, 10 aisles in a 2-col grid — centered on the floor.
    const positions: { store_id: string; aisle_number: number; x: number; y: number; w: number; h: number }[] = [];
    const cols = 2;
    const aisleW = 90;
    const aisleH = 120;
    const blockW = 380;
    const blockX = (FLOOR_W - blockW) / 2;
    const gapX = (blockW - cols * aisleW) / (cols + 1);
    const gapY = 16;
    const produceY = FLOOR_H / 2 - 260;
    // Produce zone — wide bar near entrance
    positions.push({ store_id: storeId, aisle_number: 0, x: blockX + 40, y: produceY, w: 300, h: 50 });
    const startY = produceY + 70;
    for (let i = 0; i < 10; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      positions.push({
        store_id: storeId,
        aisle_number: i + 1,
        x: blockX + gapX + col * (aisleW + gapX),
        y: startY + row * (aisleH + gapY),
        w: aisleW,
        h: aisleH,
      });
    }
    for (const pos of positions) {
      await supabase.from("aisle_positions").upsert(pos, { onConflict: "store_id,aisle_number" });
    }

    await queryClient.invalidateQueries({ queryKey: ["aisle-map", storeId] });
    await queryClient.invalidateQueries({ queryKey: ["aisle-positions", storeId] });
    toast.success("Universal template loaded! Customize the layout in edit mode.");
    setEditMode(true);
  };


  if (sortedAisles.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-card p-10 text-center">
        <Store className="mx-auto mb-4 h-12 w-12 text-muted-foreground/40" />
        {autoSeeding ? (
          <div className="flex flex-col items-center gap-2">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            <p className="text-sm text-muted-foreground">Loading universal template…</p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No aisle data for {storeName} yet</p>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <p className="text-xs text-muted-foreground flex-1">
            <span className="font-semibold text-foreground">{storeName}</span> — {editMode ? "drag to move, corner handle to resize" : "tap an aisle to see items"}
          </p>
          <Popover>
            <PopoverTrigger asChild>
              <button className="rounded-full p-1 text-muted-foreground/60 hover:text-muted-foreground transition-colors" title="How to map">
                <HelpCircle className="h-4 w-4" />
              </button>
            </PopoverTrigger>
            <PopoverContent side="bottom" align="end" className="max-w-[280px] p-3 text-xs space-y-2">
              <p className="font-semibold text-foreground">How to Map a Store</p>
              <div className="space-y-1.5 text-muted-foreground">
                <p><span className="font-medium text-foreground">1. Create a store</span> — Search for your store or create a new one from the store selector.</p>
                <p><span className="font-medium text-foreground">2. Start mapping</span> — Tap "Start Mapping This Store" and choose a template or start from scratch.</p>
                <p><span className="font-medium text-foreground">3. Add aisles</span> — In edit mode, tap "+ Add Aisle" to add new aisles. Remove with the ✕ button.</p>
                <p><span className="font-medium text-foreground">4. Arrange layout</span> — Drag aisles to move them. Use the corner handle to resize.</p>
                <p><span className="font-medium text-foreground">5. Map items</span> — Switch to the Grocery List tab, add items, and assign them to aisles when prompted.</p>
                <p><span className="font-medium text-foreground">6. Save & publish</span> — Tap "Save Layout" to keep your arrangement, then "Publish" to share with others.</p>
              </div>
            </PopoverContent>
          </Popover>
        </div>
        {isOwner && (
          <div className="flex items-center gap-1.5">
            {editMode && (
              <Button
                variant="outline"
                size="sm"
                className="gap-1 text-xs"
                onClick={() => {
                  const current = draftAisleNumbers ?? dbAisleNumbers;
                  const nextAisle = Math.max(...current, 0) + 1;
                  // Drop new aisle near the center of the floor so it's visible in the viewport
                  const scroller = canvasRef.current?.parentElement;
                  const scrollLeft = scroller?.scrollLeft ?? FLOOR_W / 2 - 100;
                  const scrollTop = scroller?.scrollTop ?? FLOOR_H / 2 - 100;
                  const viewW = scroller?.clientWidth ?? 380;
                  const viewH = scroller?.clientHeight ?? 500;
                  // Stagger so multiple new aisles don't overlap
                  const offset = (current.length % 6) * 12;
                  const newBox: AisleBox = {
                    x: Math.max(0, Math.min(FLOOR_W - DEFAULT_W, scrollLeft + viewW / 2 - DEFAULT_W / 2 + offset)),
                    y: Math.max(0, Math.min(FLOOR_H - DEFAULT_H, scrollTop + viewH / 2 - DEFAULT_H / 2 + offset)),
                    w: DEFAULT_W,
                    h: DEFAULT_H,
                  };
                  setDraftAisleNumbers([...current, nextAisle]);
                  setLocalBoxes((prev) => ({ ...prev, [nextAisle]: newBox }));
                  toast.success(`Aisle ${nextAisle} added to draft`);
                }}
              >
                <PlusCircle className="h-3.5 w-3.5" /> Add Aisle
              </Button>
            )}
            {editMode && (
              <Button
                variant="ghost"
                size="sm"
                className="gap-1 text-xs"
                onClick={undoLastMove}
                disabled={undoStack.length === 0}
                title={undoStack.length === 0 ? "Nothing to undo" : `Undo last move (${undoStack.length} available)`}
              >
                <Undo2 className="h-3.5 w-3.5" /> Undo{undoStack.length > 0 ? ` (${undoStack.length})` : ""}
              </Button>
            )}
            {editMode && (
              <Button
                variant="ghost"
                size="sm"
                className="gap-1 text-xs"
                onClick={cancelEdit}
              >
                <XCircle className="h-3.5 w-3.5" /> Cancel
              </Button>
            )}
            <Button
              variant={editMode ? "default" : "outline"}
              size="sm"
              className="gap-1.5 text-xs"
              onClick={() => {
                if (editMode) savePositions();
                else enterEditMode();
              }}
            >
              {editMode ? <><Lock className="h-3.5 w-3.5" /> Save Layout</> : <><Unlock className="h-3.5 w-3.5" /> Edit Layout</>}
            </Button>
          </div>
        )}
      </div>

      {hasUnrecoveredDraft && !editMode && isOwner && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
          <span className="text-foreground">Unsaved layout draft found</span>
          <div className="flex gap-1.5">
            <Button size="sm" variant="default" className="h-7 text-xs" onClick={recoverDraft}>Recover</Button>
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={discardRecoveredDraft}>Discard</Button>
          </div>
        </div>
      )}

      <div
        ref={scrollerRef}
        className="relative w-full rounded-xl border border-border bg-muted/30 overflow-auto overscroll-contain"
        style={{ height: "calc(100vh - 320px)", maxHeight: 700, minHeight: 360, touchAction: "pan-x pan-y" }}
      >
        <div
          ref={canvasRef}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className="relative bg-card shadow-inner"
          style={{ width: FLOOR_W, height: FLOOR_H, touchAction: editMode ? "none" : "pan-x pan-y" }}
        >
        {/* Entrance label */}
        {(() => {
          const entranceBox = localBoxes[ENTRANCE_KEY];
          if (!entranceBox) return null;
          const isBeingDragged = interaction?.aisleNum === ENTRANCE_KEY;
          return (
            <div
              onPointerDown={(e) => editMode && handlePointerDown(ENTRANCE_KEY, "drag", e)}
              className={`absolute z-10 flex items-center justify-center ${editMode ? "cursor-grab active:cursor-grabbing border border-dashed border-muted-foreground/40 rounded-md" : ""}`}
              style={{ left: entranceBox.x, top: entranceBox.y, width: entranceBox.w, height: entranceBox.h, touchAction: editMode ? "none" : "auto", zIndex: isBeingDragged ? 50 : 10 }}
            >
              <span className="rounded-md bg-muted px-3 py-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">Entrance</span>
            </div>
          );
        })()}

        {sortedAisles.map((aisle) => {
          const box = localBoxes[aisle.number] ?? { x: 0, y: 0, w: DEFAULT_W, h: DEFAULT_H };
          const isActive = activeAisles?.has(aisle.number);
          const counts = aisleItemCounts?.[aisle.number];
          const isBeingInteracted = interaction?.aisleNum === aisle.number;

          return (
            <div
              key={aisle.number}
              onPointerDown={(e) => handlePointerDown(aisle.number, "drag", e)}
              onClick={() => {
                if (!editMode && !interaction) setSelectedAisle(aisle);
              }}
              className={`absolute flex items-center justify-center rounded-md border-2 transition-shadow select-none overflow-hidden ${
                editMode
                  ? "cursor-grab active:cursor-grabbing border-dashed border-primary/40 bg-primary/10"
                  : isActive
                  ? "animate-pulse border-primary bg-primary/20 shadow-[0_0_12px_hsl(var(--primary)/0.4)] cursor-pointer"
                  : "border-primary/20 bg-primary/5 hover:border-primary hover:bg-primary/10 cursor-pointer"
              }`}
              style={{
                width: box.w,
                height: box.h,
                left: box.x,
                top: box.y,
                zIndex: isBeingInteracted ? 50 : 1,
                touchAction: editMode ? "none" : "auto",
              }}
            >
              {(() => {
                const label = aisle.number === 0 ? "Produce" : `Aisle ${aisle.number}`;
                const shortLabel = aisle.number === 0 ? "P" : String(aisle.number);
                const isNarrow = box.w < 55;
                const isTiny = box.w < 38;
                const isShort = box.h < 50;
                const fontSize = Math.max(8, Math.min(12, box.w / 7, box.h / 5));
                const subFontSize = Math.max(7, fontSize - 2);

                return (
                  <div className="flex flex-col items-center justify-center text-center" style={{ fontSize, lineHeight: 1.2 }}>
                    <div className="font-bold text-primary whitespace-nowrap">
                      {isTiny ? shortLabel : isNarrow ? (aisle.number === 0 ? "P" : `A${aisle.number}`) : label}
                    </div>
                    {!isShort && counts && counts.remaining > 0 ? (
                      <div className="mt-0.5 flex items-center gap-0.5 rounded-full bg-primary/15 px-1 py-0.5">
                        <ClipboardList style={{ width: subFontSize, height: subFontSize }} className="text-primary" />
                        <span className="font-semibold text-primary" style={{ fontSize: subFontSize }}>{counts.remaining}</span>
                      </div>
                    ) : !isShort && !isTiny ? (
                      <div className="text-muted-foreground" style={{ fontSize: subFontSize }}>{aisle.items.length} items</div>
                    ) : null}
                  </div>
                );
              })()}

              {/* Delete handle — top-right corner (draft only; commit on Save) */}
              {editMode && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setDraftAisleNumbers((prev) => (prev ?? dbAisleNumbers).filter((n) => n !== aisle.number));
                    // Only mark for DB deletion if it actually exists in the DB
                    if (dbAisleNumbers.includes(aisle.number)) {
                      setDraftDeletedAisles((prev) => {
                        const next = new Set(prev);
                        next.add(aisle.number);
                        return next;
                      });
                    }
                    setLocalBoxes((prev) => {
                      const next = { ...prev };
                      delete next[aisle.number];
                      return next;
                    });
                    toast(`Aisle ${aisle.number} removed from draft`);
                  }}
                  className="absolute -top-2 -right-2 flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/80"
                  title="Remove aisle"
                >
                  <X className="h-3 w-3" />
                </button>
              )}

              {/* Resize handle — bottom-right corner */}
              {editMode && (
                <div
                  onPointerDown={(e) => handlePointerDown(aisle.number, "resize", e)}
                  className="absolute -bottom-1 -right-1 flex h-5 w-5 cursor-nwse-resize items-center justify-center rounded-sm bg-primary shadow-sm"
                  title="Drag to resize"
                >
                  <svg width="10" height="10" viewBox="0 0 10 10" className="text-primary-foreground">
                    <path d="M9 1L1 9M9 5L5 9M9 9L9 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </div>
              )}
            </div>
          );
        })}

        {/* Checkout label */}
        {(() => {
          const checkoutBox = localBoxes[CHECKOUT_KEY];
          if (!checkoutBox) return null;
          const isBeingDragged = interaction?.aisleNum === CHECKOUT_KEY;
          return (
            <div
              onPointerDown={(e) => editMode && handlePointerDown(CHECKOUT_KEY, "drag", e)}
              className={`absolute z-10 flex items-center justify-center ${editMode ? "cursor-grab active:cursor-grabbing border border-dashed border-muted-foreground/40 rounded-md" : ""}`}
              style={{ left: checkoutBox.x, top: checkoutBox.y, width: checkoutBox.w, height: checkoutBox.h, touchAction: editMode ? "none" : "auto", zIndex: isBeingDragged ? 50 : 10 }}
            >
              <span className="rounded-md bg-muted px-3 py-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">Checkout</span>
            </div>
          );
        })()}
        </div>
      </div>

      <div className={`flex flex-col items-center gap-2 ${editMode ? "mt-4 pb-24" : "mt-4"}`}>
        {storeData?.published && !isOwner && (
          <VerifyMapButton storeId={storeId} />
        )}
        {storeData?.published ? (
          <div className="flex items-center gap-2 rounded-full bg-primary/10 px-4 py-2 text-sm font-medium text-primary">
            <Globe className="h-4 w-4" />
            This store is published & visible to all users
          </div>
        ) : isOwner ? (
          <Button
            onClick={async () => {
              setIsPublishing(true);
              const { error } = await supabase.from("stores").update({ published: true }).eq("id", storeId);
              setIsPublishing(false);
              if (error) { toast.error("Failed to publish store"); return; }
              await queryClient.invalidateQueries({ queryKey: ["store-detail", storeId] });
              toast.success(`${storeName} is now published and visible to all users!`);
            }}
            disabled={isPublishing || sortedAisles.length === 0}
            className="gap-2"
          >
            <Globe className="h-4 w-4" />
            {isPublishing ? "Publishing..." : "Publish This Store"}
          </Button>
        ) : null}
      </div>

      <Dialog open={!!selectedAisle} onOpenChange={(open) => { if (!open) { setSelectedAisle(null); setNewItemName(""); } }}>
        <DialogContent className="max-w-xs">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Package className="h-5 w-5 text-primary" />
              Aisle {selectedAisle?.number}
            </DialogTitle>
            <DialogDescription>{selectedAisle?.items.length} items in this aisle</DialogDescription>
          </DialogHeader>
          <div className="flex max-h-60 flex-wrap gap-1.5 overflow-y-auto">
            {selectedAisle?.items.map((item) => (
              <span key={item} className="inline-flex items-center gap-1 rounded-md bg-secondary px-2.5 py-1 text-xs capitalize text-secondary-foreground">
                {item}
                {isOwner && (
                  <button
                    onClick={async () => {
                      const { error } = await supabase
                        .from("aisle_map")
                        .delete()
                        .eq("store_id", storeId)
                        .eq("aisle_number", selectedAisle.number)
                        .eq("item_name", item);
                      if (error) { toast.error("Failed to remove item"); return; }
                      await queryClient.invalidateQueries({ queryKey: ["aisle-map", storeId] });
                      setSelectedAisle((prev) =>
                        prev ? { ...prev, items: prev.items.filter((i) => i !== item) } : null
                      );
                      toast.success(`"${item}" removed from Aisle ${selectedAisle.number}`);
                    }}
                    className="ml-0.5 rounded-full p-0.5 hover:bg-destructive/20 hover:text-destructive transition-colors"
                    title="Remove item"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
          {isOwner && selectedAisle && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const name = newItemName.trim().toLowerCase();
                if (!name) return;
                if (selectedAisle.items.includes(name)) {
                  toast.error("Item already in this aisle");
                  return;
                }
                const { error } = await supabase.from("aisle_map").insert({
                  store_id: storeId,
                  aisle_number: selectedAisle.number,
                  item_name: name,
                });
                if (error) { toast.error("Failed to add item"); return; }
                await queryClient.invalidateQueries({ queryKey: ["aisle-map", storeId] });
                setSelectedAisle((prev) =>
                  prev ? { ...prev, items: [...prev.items, name].sort() } : null
                );
                setNewItemName("");
                toast.success(`"${name}" added to Aisle ${selectedAisle.number}`);
              }}
              className="flex gap-2 pt-1"
            >
              <Input
                value={newItemName}
                onChange={(e) => setNewItemName(e.target.value)}
                placeholder="Add item to this aisle..."
                className="flex-1 text-sm"
              />
              <Button type="submit" size="icon" className="shrink-0">
                <Plus className="h-4 w-4" />
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};

export default StoreMap;
