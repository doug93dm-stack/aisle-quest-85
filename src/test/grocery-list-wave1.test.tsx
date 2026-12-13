import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import GroceryList, {
  sortItemsCheckedLast,
  filterItemsBySearch,
} from "@/components/GroceryList";
import { toast } from "sonner";

// ---------------------------------------------------------------------------
// Mocks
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

    // Applies a mutation to the fake state (only on success, so error
    // paths leave server state untouched and rollback can be observed).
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
// P2-10: sort checked to the bottom + in-list search (pure helpers)
// ---------------------------------------------------------------------------

describe("sortItemsCheckedLast", () => {
  it("sorts unchecked first, then checked, by aisle within each group, stably", () => {
    const list = [
      { name: "a", checked: true, aisle: 1 },
      { name: "b", checked: false, aisle: 2 },
      { name: "c", checked: false, aisle: 1 },
      { name: "d", checked: true, aisle: 1 },
      { name: "e", checked: false, aisle: null },
    ];
    expect(sortItemsCheckedLast(list).map((i) => i.name)).toEqual([
      "c",
      "b",
      "e",
      "a",
      "d",
    ]);
  });
});

describe("filterItemsBySearch", () => {
  it("filters by case-insensitive substring; empty query returns all", () => {
    const list = [{ name: "Milk" }, { name: "Bread" }, { name: "almond milk" }];
    expect(filterItemsBySearch(list, "milk").map((i) => i.name)).toEqual([
      "Milk",
      "almond milk",
    ]);
    expect(filterItemsBySearch(list, "  ")).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
// P2-10: in-list search (rendered)
// ---------------------------------------------------------------------------

describe("in-list search", () => {
  it("filters the visible list and shows a no-match note", async () => {
    db.items = [item("1", "milk", 1, false), item("2", "bread", 2, false)];
    renderList();
    expect(await screen.findByText("milk")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search items in your list"), {
      target: { value: "mil" },
    });
    expect(screen.getByText("milk")).toBeInTheDocument();
    expect(screen.queryByText("bread")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search items in your list"), {
      target: { value: "zzz" },
    });
    expect(await screen.findByText(/No items match/)).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// P1-11: query error states
// ---------------------------------------------------------------------------

describe("query error states", () => {
  it("shows an error state with a retry button when the items query fails", async () => {
    db.items = [item("1", "milk", 1, false)];
    db.itemsError = { message: "boom" };
    renderList();

    expect(await screen.findByText("Couldn't load your list")).toBeInTheDocument();

    db.itemsError = null;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("milk")).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load your list")).not.toBeInTheDocument();
  });

  it("shows a stores error banner with a retry button", async () => {
    db.items = [item("1", "milk", 1, false)];
    db.storesError = { message: "boom" };
    renderList();

    expect(await screen.findByText("Couldn't load stores")).toBeInTheDocument();

    db.storesError = null;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(screen.queryByText("Couldn't load stores")).not.toBeInTheDocument()
    );
  });
});

// ---------------------------------------------------------------------------
// P1-5: confirm before Clear
// ---------------------------------------------------------------------------

describe("clear checked confirmation", () => {
  it("shows the count, cancels without deleting, and deletes on confirm", async () => {
    db.items = [
      item("1", "milk", 1, false),
      item("2", "bread", 2, true),
      item("3", "eggs", 2, true),
    ];
    renderList();
    expect(await screen.findByText("milk")).toBeInTheDocument();

    // Cancel path: nothing is deleted.
    fireEvent.click(screen.getByText("Clear"));
    expect(await screen.findByText("Clear checked items?")).toBeInTheDocument();
    expect(
      screen.getByText(/This will delete 2 checked items/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByText("Clear checked items?")).not.toBeInTheDocument()
    );
    expect(screen.getByText("bread")).toBeInTheDocument();

    // Confirm path: checked items are deleted, unchecked stays.
    fireEvent.click(screen.getByText("Clear"));
    fireEvent.click(
      await screen.findByRole("button", { name: "Delete 2 items" })
    );
    await waitFor(() =>
      expect(screen.queryByText("bread")).not.toBeInTheDocument()
    );
    expect(screen.queryByText("eggs")).not.toBeInTheDocument();
    expect(screen.getByText("milk")).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Clear all: delete every item in the list, checked or not
// ---------------------------------------------------------------------------

describe("clear all confirmation", () => {
  it("shows the count, cancels without deleting, and deletes everything on confirm", async () => {
    db.items = [
      item("1", "milk", 1, false),
      item("2", "bread", 2, true),
      item("3", "eggs", 2, false),
    ];
    renderList();
    expect(await screen.findByText("milk")).toBeInTheDocument();

    // Cancel path: nothing is deleted.
    fireEvent.click(screen.getByRole("button", { name: /Clear all/ }));
    expect(await screen.findByText("Clear your whole list?")).toBeInTheDocument();
    expect(
      screen.getByText(/This will delete all 3 items/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByText("Clear your whole list?")).not.toBeInTheDocument()
    );
    expect(screen.getByText("milk")).toBeInTheDocument();
    expect(screen.getByText("bread")).toBeInTheDocument();

    // Confirm path: every item is deleted, checked or not.
    fireEvent.click(screen.getByRole("button", { name: /Clear all/ }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Delete 3 items" })
    );
    await waitFor(() =>
      expect(screen.queryByText("milk")).not.toBeInTheDocument()
    );
    expect(screen.queryByText("bread")).not.toBeInTheDocument();
    expect(screen.queryByText("eggs")).not.toBeInTheDocument();
    expect(screen.getByText("Your list is empty")).toBeInTheDocument();
  });

  it("hides the Clear all button when the list is empty", async () => {
    db.items = [];
    renderList();
    expect(await screen.findByText("Your list is empty")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Clear all/ })
    ).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// P1-2: optimistic toggle with rollback
// ---------------------------------------------------------------------------

describe("optimistic toggle", () => {
  it("rolls back and toasts on failure, and sticks on success", async () => {
    db.items = [item("1", "milk", 1, false)];
    renderList();
    expect(await screen.findByText("milk")).toBeInTheDocument();

    db.updateError = { message: "nope" };
    fireEvent.click(
      screen.getByRole("button", { name: "Mark milk as done" })
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Couldn't update item")
    );
    expect(screen.queryByText("Checked off (1)")).not.toBeInTheDocument();
    expect(screen.getByText("milk")).toBeInTheDocument();

    db.updateError = null;
    fireEvent.click(
      screen.getByRole("button", { name: "Mark milk as done" })
    );
    expect(await screen.findByText("Checked off (1)")).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Community editing: any signed-in user can edit any store's map
// ---------------------------------------------------------------------------

describe("store editing (isOwner)", () => {
  const selectStoreAndReadMap = async () => {
    // Radix Tabs activates on mousedown, not click.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Map" }));
    fireEvent.click(await screen.findByTestId("pick-store"));
    return screen.findByTestId("store-map");
  };

  it("passes isOwner=true when someone else created the store", async () => {
    db.items = [item("1", "milk", 1, false)];
    db.stores = [
      {
        id: "store-1",
        name: "Woolies",
        suburb: "Rowville",
        created_by: "someone-else",
      },
    ];
    renderList();

    const map = await selectStoreAndReadMap();
    expect(map).toHaveAttribute("data-is-owner", "true");
  });

  it("passes isOwner=true when the signed-in user created the store", async () => {
    db.items = [item("1", "milk", 1, false)];
    db.stores = [
      {
        id: "store-1",
        name: "Woolies",
        suburb: "Rowville",
        created_by: "user-1",
      },
    ];
    renderList();

    const map = await selectStoreAndReadMap();
    expect(map).toHaveAttribute("data-is-owner", "true");
  });
});
