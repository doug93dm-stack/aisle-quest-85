import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import GroceryList from "@/components/GroceryList";

// ---------------------------------------------------------------------------
// Mocks — same Supabase mock pattern as grocery-list-wave1.test.tsx
// ---------------------------------------------------------------------------

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

// Mutable fake backend state, reset in beforeEach.
const db = vi.hoisted(() => ({
  items: [] as any[],
  itemsError: null as any,
  stores: [] as any[],
  storesError: null as any,
  aisleMap: [] as any[],
  aisleMapError: null as any,
  insertError: null as any,
  updateError: null as any,
  deleteError: null as any,
}));

vi.mock("@/integrations/supabase/client", () => {
  const makeBuilder = (table: string) => {
    const builder: any = {};
    let op: string | null = null;
    let eqVal: any = undefined;
    let inVals: any[] | null = null;
    let patch: any = null;
    let insertRows: any = null;

    const resultFor = () => {
      if (table === "shopping_items")
        return { data: db.items, error: db.itemsError };
      if (table === "stores") return { data: db.stores, error: db.storesError };
      if (table === "aisle_map")
        return { data: db.aisleMap, error: db.aisleMapError };
      return { data: [], error: null };
    };

    const applyMutation = () => {
      if (op === "update" && table === "shopping_items") {
        if (!db.updateError && eqVal !== undefined && patch) {
          db.items = db.items.map((i) =>
            i.id === eqVal ? { ...i, ...patch } : i
          );
        }
        return { data: null, error: db.updateError };
      }
      if (op === "delete" && table === "shopping_items") {
        if (!db.deleteError) {
          if (inVals) db.items = db.items.filter((i) => !inVals!.includes(i.id));
          else if (eqVal !== undefined)
            db.items = db.items.filter((i) => i.id !== eqVal);
        }
        return { data: null, error: db.deleteError };
      }
      if (op === "insert") return { data: insertRows ?? null, error: db.insertError };
      if (op === "upsert") return { data: null, error: null };
      return resultFor();
    };

    builder.select = () => builder;
    builder.order = () => builder;
    builder.range = () => builder;
    builder.eq = (_c: string, v: any) => {
      eqVal = v;
      return builder;
    };
    builder.is = () => builder;
    builder.in = (_c: string, vals: any[]) => {
      inVals = vals;
      return builder;
    };
    builder.insert = (rows: any) => {
      op = "insert";
      insertRows = rows;
      return builder;
    };
    builder.update = (p: any) => {
      op = "update";
      patch = p;
      return builder;
    };
    builder.delete = () => {
      op = "delete";
      return builder;
    };
    builder.upsert = () => {
      op = "upsert";
      return builder;
    };
    builder.single = () =>
      Promise.resolve({ data: { id: "new-id" }, error: db.insertError });
    builder.maybeSingle = () => Promise.resolve({ data: null, error: null });
    builder.then = (resolve: any, reject: any) =>
      Promise.resolve(applyMutation()).then(resolve, reject);
    return builder;
  };

  return {
    supabase: {
      from: (table: string) => makeBuilder(table),
      channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
      removeChannel: vi.fn(),
      functions: { invoke: vi.fn() },
    },
  };
});

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "user-1" }, signOut: vi.fn() }),
}));

vi.mock("@/hooks/useFamily", () => ({
  useFamily: () => ({ familyId: null }),
}));

vi.mock("@/hooks/useCategoryLookup", () => ({
  useCategoryLookup: () => ({ smartLookupAisle: () => null }),
}));

vi.mock("@/components/Tutorial", () => ({
  default: () => null,
  useTutorial: () => ({ open: false, setOpen: vi.fn() }),
}));

vi.mock("@/components/StoreMap", () => ({
  default: (props: any) => (
    <div data-testid="store-map" data-is-owner={String(props.isOwner)} />
  ),
}));

vi.mock("@/components/StoreSearch", () => ({
  default: (props: any) => (
    <button
      type="button"
      data-testid="pick-store"
      onClick={() => props.onStoreSelect("store-1")}
    >
      Pick store
    </button>
  ),
}));

vi.mock("@/components/UserBadges", () => ({ default: () => null }));
vi.mock("@/components/BulkImport", () => ({
  default: () => <button type="button">Paste List</button>,
}));
vi.mock("@/components/InstallPrompt", () => ({ default: () => null }));
vi.mock("@/components/FamilySettings", () => ({
  default: () => <div data-testid="family-settings" />,
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const renderList = () => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <GroceryList />
    </QueryClientProvider>
  );
};

const item = (
  id: string,
  name: string,
  aisle: number | null,
  checked: boolean
) => ({
  id,
  name,
  aisle,
  checked,
  family_id: null,
  store_id: "store-1",
  added_by: "user-1",
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  db.items = [];
  db.itemsError = null;
  db.stores = [];
  db.storesError = null;
  db.aisleMap = [];
  db.aisleMapError = null;
  db.insertError = null;
  db.updateError = null;
  db.deleteError = null;
});

// ---------------------------------------------------------------------------
// Shop mode integration
// ---------------------------------------------------------------------------

describe("shop mode integration", () => {
  it("shows Start shopping only with items, switches to shop mode, and exits back with nothing cleared", async () => {
    db.items = [item("1", "milk", 1, false), item("2", "bread", 2, false)];
    db.stores = [{ id: "store-1", name: "Woolworths", suburb: "Rowville" }];
    renderList();
    expect(await screen.findByText("milk")).toBeInTheDocument();

    // Shop mode shops the picked store's items, so pick it first
    // (the StoreSearch mock selects store-1).
    fireEvent.click(screen.getByRole("button", { name: "Pick a store" }));
    fireEvent.click(await screen.findByTestId("pick-store"));
    expect(await screen.findByText(/Shopping at/)).toBeInTheDocument();

    // Enter shop mode: tabs disappear, shop mode appears.
    fireEvent.click(screen.getByRole("button", { name: "Start shopping" }));
    expect(await screen.findByText("Shop mode")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "List" })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Start shopping" })
    ).not.toBeInTheDocument();

    // Picking an item in shop mode updates progress via the shared toggle.
    fireEvent.click(
      screen.getByRole("button", { name: "Mark milk as picked" })
    );
    expect(await screen.findByText("1 of 2 picked")).toBeInTheDocument();

    // Exit: back to the normal list, no items cleared, button reappears.
    fireEvent.click(screen.getByRole("button", { name: "Back to list" }));
    expect(await screen.findByText("milk")).toBeInTheDocument();
    expect(screen.getByText("bread")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Start shopping" })
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "List" })).toBeInTheDocument();
  });

  it("shows Start shopping even when the list is empty, and it opens the shop-mode empty state", async () => {
    db.items = [];
    renderList();
    expect(await screen.findByText("Your list is empty")).toBeInTheDocument();
    // The entry button is always visible so the feature is discoverable;
    // ShopMode itself explains that items are needed first.
    fireEvent.click(screen.getByRole("button", { name: "Start shopping" }));
    expect(
      await screen.findByText("Add some items first, then come back to shop mode when you're ready.")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to list" }));
    expect(await screen.findByText("Your list is empty")).toBeInTheDocument();
  });

  it("with a store selected, entering shop mode shows the store map section (read-only)", async () => {
    db.items = [item("1", "milk", 1, false), item("2", "bread", 2, false)];
    db.stores = [{ id: "store-1", name: "Woolworths", suburb: "Rowville" }];
    renderList();
    expect(await screen.findByText("milk")).toBeInTheDocument();

    // Pick a store via the Map tab (the StoreSearch mock selects store-1).
    // jsdom has no scrollIntoView, and the tab handler calls it on a
    // timeout when no store is selected yet — stub it so the call is a
    // no-op instead of a jsdom "not implemented" error. Radix Tabs
    // activates on mousedown, not click, so use mouseDown here.
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Map" }));
    fireEvent.click(await screen.findByTestId("pick-store"));
    expect(await screen.findByTestId("store-map")).toBeInTheDocument();

    // Back to the list and into shop mode: the map comes along, in its
    // read-only form (isOwner false), expanded by default.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "List" }));
    fireEvent.click(screen.getByRole("button", { name: "Start shopping" }));
    expect(await screen.findByText("Shop mode")).toBeInTheDocument();
    const map = screen.getByTestId("store-map");
    expect(map).toBeVisible();
    expect(map).toHaveAttribute("data-is-owner", "false");
    expect(
      screen.getByRole("button", { name: /Hide map/ })
    ).toBeInTheDocument();

    // Collapsing hides the map; the rest of shop mode is unaffected.
    fireEvent.click(screen.getByRole("button", { name: /Hide map/ }));
    expect(screen.queryByTestId("store-map")).toBeNull();
    expect(screen.getByText("0 of 2 picked")).toBeInTheDocument();
  });
});
