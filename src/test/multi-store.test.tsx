import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import GroceryList from "@/components/GroceryList";
import ShopMode from "@/components/ShopMode";
import StoreMap from "@/components/StoreMap";

// Multi-store model (Doug's simplification, no chips): one list
// grouped by store, a store picker row for shopping context,
// move-unassigned adoption, shop-mode finish/continue prompts,
// aisle-prompt suppression, and StoreMap count grammar / placeholder
// exclusion.

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const db = vi.hoisted(() => ({
  items: [] as any[],
  stores: [] as any[],
  aisleMap: [] as any[],
  pickStoreId: "store-woolies",
  insertSeq: 0,
}));

vi.mock("@/integrations/supabase/client", () => {
  const makeBuilder = (table: string) => {
    const builder: any = {};
    let op: string | null = null;
    let eqVal: any = undefined;
    const eqFilters: Array<[string, any]> = [];
    let inVals: any[] | null = null;
    let patch: any = null;
    let insertRows: any = null;

    const resultFor = () => {
      if (table === "shopping_items") return { data: db.items, error: null };
      if (table === "stores") return { data: db.stores, error: null };
      if (table === "aisle_map")
        return {
          data: db.aisleMap.filter((r) =>
            eqFilters.every(([c, v]) => r[c] === v)
          ),
          error: null,
        };
      return { data: [], error: null };
    };

    const applyMutation = () => {
      if (op === "update" && table === "shopping_items") {
        db.items = db.items.map((i) => (i.id === eqVal ? { ...i, ...patch } : i));
        return { data: null, error: null };
      }
      if (op === "delete" && table === "shopping_items") {
        if (inVals) db.items = db.items.filter((i) => !inVals!.includes(i.id));
        else if (eqVal !== undefined) db.items = db.items.filter((i) => i.id !== eqVal);
        return { data: null, error: null };
      }
      if (op === "insert") {
        if (table === "shopping_items") {
          const rows = Array.isArray(insertRows) ? insertRows : [insertRows];
          const withIds = rows.map((r: any) => ({ id: `new-${++db.insertSeq}`, ...r }));
          db.items = [...db.items, ...withIds];
          return { data: withIds, error: null };
        }
        return { data: insertRows ?? null, error: null };
      }
      if (op === "upsert") return { data: null, error: null };
      return resultFor();
    };

    builder.select = () => builder;
    builder.order = () => builder;
    builder.range = () => builder;
    builder.eq = (c: string, v: any) => {
      eqVal = v;
      eqFilters.push([c, v]);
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
    builder.single = () => {
      const res = applyMutation();
      const row = Array.isArray(res.data) ? res.data[0] : res.data;
      return Promise.resolve({
        data: row ?? db.stores[0] ?? { id: "new-id" },
        error: null,
      });
    };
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
  useAuth: () => ({ user: { id: "user-1" }, session: null, signOut: vi.fn() }),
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

vi.mock("@/components/StoreSearch", () => ({
  default: (props: any) => (
    <button
      type="button"
      data-testid="pick-store"
      onClick={() => props.onStoreSelect(db.pickStoreId)}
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

const STORES = [
  { id: "store-aldi", name: "Aldi", suburb: "Hoppers Crossing", created_by: "user-1" },
  { id: "store-woolies", name: "Woolworths", suburb: "Rowville", created_by: "user-1" },
  { id: "store-coles", name: "Coles", suburb: "Lilydale", created_by: "user-1" },
];

const item = (
  id: string,
  name: string,
  store_id: string | null,
  checked = false,
  aisle: number | null = null
) => ({ id, name, aisle, checked, family_id: null, store_id, added_by: "user-1" });

const renderWithClient = (ui: React.ReactElement) => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
};

const renderList = () => renderWithClient(<GroceryList />);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  db.items = [];
  db.stores = [...STORES];
  db.aisleMap = [];
  db.pickStoreId = "store-woolies";
  db.insertSeq = 0;
});

describe("one list, grouped by store", () => {
  it("shows every item grouped by store, unassigned last, with no chips", async () => {
    db.items = [
      item("1", "milk", "store-aldi"),
      item("2", "bread", "store-aldi"),
      item("3", "salmon", "store-woolies"),
      item("4", "batteries", null),
    ];
    const { container } = renderList();
    expect(await screen.findByText("milk")).toBeInTheDocument();

    // Everything is visible at once; nothing hides behind a filter.
    expect(screen.getByText("bread")).toBeInTheDocument();
    expect(screen.getByText("salmon")).toBeInTheDocument();
    expect(screen.getByText("batteries")).toBeInTheDocument();
    expect(screen.getByText("Aldi - Hoppers Crossing")).toBeInTheDocument();
    expect(screen.getByText("Woolworths - Rowville")).toBeInTheDocument();
    expect(screen.getByText("No store assigned")).toBeInTheDocument();
    expect(screen.getByText("4 items")).toBeInTheDocument();

    // No chips anywhere.
    expect(
      screen.queryByRole("button", { name: /All stores/ })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /No store \(1\)/ })
    ).not.toBeInTheDocument();

    // Unassigned group renders after the store groups.
    const text = container.textContent ?? "";
    expect(text.indexOf("No store assigned")).toBeGreaterThan(
      text.indexOf("Woolworths - Rowville")
    );
    expect(text.indexOf("batteries")).toBeGreaterThan(text.indexOf("salmon"));
  });

  it("store picker row selects and clears the shopping context; list stays whole", async () => {
    db.items = [item("1", "milk", "store-aldi")];
    db.pickStoreId = "store-coles";
    renderList();
    expect(await screen.findByText("milk")).toBeInTheDocument();
    expect(screen.getByText("No store picked yet")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Pick a store" }));
    fireEvent.click(await screen.findByTestId("pick-store"));

    // Context row names the store; the Aldi item is still on the list.
    expect(
      await screen.findByText(/Shopping at/)
    ).toBeInTheDocument();
    expect(screen.getByText("Coles - Lilydale")).toBeInTheDocument();
    expect(screen.getByText("milk")).toBeInTheDocument();
    expect(screen.getByText("Aldi - Hoppers Crossing")).toBeInTheDocument();
    expect(screen.queryByText("Your list is empty")).not.toBeInTheDocument();

    // Change reopens the search; Clear unsets the store.
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(await screen.findByTestId("pick-store")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(await screen.findByText("No store picked yet")).toBeInTheDocument();
    expect(screen.getByText("milk")).toBeInTheDocument();
  });

  it("clear all deletes the whole list across stores and says so", async () => {
    db.items = [
      item("1", "milk", "store-aldi"),
      item("2", "bread", "store-aldi"),
      item("3", "salmon", "store-woolies"),
      item("4", "batteries", null, true),
    ];
    renderList();
    expect(await screen.findByText("milk")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Clear all/ }));
    expect(await screen.findByText("Clear your whole list?")).toBeInTheDocument();
    expect(
      screen.getByText(/delete all 4 items on your list, checked or not/)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Delete 4 items" }));
    await waitFor(() => expect(db.items).toHaveLength(0));
    expect(await screen.findByText("Your list is empty")).toBeInTheDocument();
  });

  it("clear checked deletes checked items across all stores", async () => {
    db.items = [
      item("1", "milk", "store-aldi", true),
      item("2", "salmon", "store-woolies", true),
      item("3", "bread", "store-aldi"),
    ];
    renderList();
    expect(await screen.findByText("bread")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Clear"));
    expect(await screen.findByText("Clear checked items?")).toBeInTheDocument();
    expect(
      screen.getByText(/delete 2 checked items from your list/)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Delete 2 items" }));
    await waitFor(() => expect(db.items).toHaveLength(1));
    expect(db.items[0].name).toBe("bread");
  });
});

describe("aisle prompt suppression", () => {
  it("'Don't ask again' stops the unmapped-aisle prompt for the session", async () => {
    db.items = [];
    db.aisleMap = [1, 2, 3].map((n) => ({
      store_id: "store-woolies",
      aisle_number: n,
      item_name: `(unmapped – aisle ${n})`,
    }));
    renderList();
    expect(await screen.findByText("Your list is empty")).toBeInTheDocument();

    // Pick Woolworths via the store picker row.
    fireEvent.click(screen.getByRole("button", { name: "Pick a store" }));
    fireEvent.click(await screen.findByTestId("pick-store"));
    expect(await screen.findByText(/Shopping at/)).toBeInTheDocument();
    expect(screen.getByText("Woolworths - Rowville")).toBeInTheDocument();

    const addItem = async (name: string) => {
      const input = screen.getByPlaceholderText("Add an item...");
      fireEvent.change(input, { target: { value: name } });
      fireEvent.submit(input.closest("form")!);
    };

    await addItem("milk");
    expect(await screen.findByText("Not in an aisle yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Don't ask again" }));
    await waitFor(() =>
      expect(screen.queryByText("Not in an aisle yet")).not.toBeInTheDocument()
    );

    await addItem("bread");
    expect(await screen.findByText("bread")).toBeInTheDocument();
    expect(screen.queryByText("Not in an aisle yet")).not.toBeInTheDocument();
    expect(screen.getByText("milk")).toBeInTheDocument();
  });
});

describe("shop mode multi-store", () => {
  it("shows per-store and overall progress", () => {
    renderWithClient(
      <ShopMode
        items={[
          { id: "1", name: "milk", aisle: 1, checked: true },
          { id: "2", name: "bread", aisle: 2, checked: false },
        ]}
        storeName="Aldi - Hoppers Crossing"
        onContinueAt={vi.fn()}
        overall={{ picked: 3, total: 5 }}
        onToggle={vi.fn()}
        onClearChecked={vi.fn()}
        onExit={vi.fn()}
      />
    );

    expect(screen.getByText(/1 of 2 picked/)).toBeInTheDocument();
    expect(screen.getByText(/3 of 5 overall/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /All stores/ })
    ).not.toBeInTheDocument();
  });

  it("empty group with items elsewhere offers Continue buttons", () => {
    const onContinueAt = vi.fn();
    renderWithClient(
      <ShopMode
        items={[]}
        storeName="Coles - Lilydale"
        onContinueAt={onContinueAt}
        overall={{ picked: 0, total: 5 }}
        remainingElsewhere={[
          { key: "store-aldi", label: "Aldi - Hoppers Crossing", count: 2 },
          { key: "none", label: "No store", count: 3 },
        ]}
        onToggle={vi.fn()}
        onClearChecked={vi.fn()}
        onExit={vi.fn()}
      />
    );

    expect(screen.getByText("Nothing to shop here")).toBeInTheDocument();
    expect(
      screen.getByText(/Still to get: 2 items at Aldi - Hoppers Crossing, 3 items at No store/)
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /Continue at Aldi - Hoppers Crossing \(2 left\)/ })
    );
    expect(onContinueAt).toHaveBeenCalledWith("store-aldi");
  });
});

describe("StoreMap counts", () => {
  it("excludes placeholder rows from counts and uses correct grammar", async () => {
    db.stores = [
      { id: "store-1", name: "Test Store", suburb: "Rowville", published: false },
    ];
    db.aisleMap = [
      { store_id: "store-1", aisle_number: 0, item_name: "(produce zone)" },
      { store_id: "store-1", aisle_number: 1, item_name: "(unmapped – aisle 1)" },
      { store_id: "store-1", aisle_number: 2, item_name: "milk" },
      { store_id: "store-1", aisle_number: 3, item_name: "bread" },
      { store_id: "store-1", aisle_number: 3, item_name: "eggs" },
    ];
    renderWithClient(<StoreMap storeId="store-1" storeName="Test Store" />);

    // Aisle boxes still render for placeholder-only aisles, with 0 items.
    const aisle1 = await screen.findByRole("button", { name: "Aisle 1, 0 items" });
    expect(screen.getByRole("button", { name: "Aisle 2, 1 item" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aisle 3, 2 items" })).toBeInTheDocument();
    expect(screen.getByText("1 item")).toBeInTheDocument();
    expect(screen.queryByText("1 items")).not.toBeInTheDocument();

    // Popup for a placeholder-only aisle: no fake item listed.
    fireEvent.click(aisle1);
    expect(await screen.findByText("No items in this aisle yet")).toBeInTheDocument();
    expect(screen.queryByText(/unmapped/i)).not.toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });

    // Popup grammar for a single real item.
    fireEvent.click(screen.getByRole("button", { name: "Aisle 2, 1 item" }));
    expect(await screen.findByText("1 item in this aisle")).toBeInTheDocument();
  });
});

describe("move unassigned items to selected store", () => {
  it("adopts no-store items into the store in one tap (list-first flow)", async () => {
    db.items = [
      item("1", "milk", null),
      item("2", "bread", null),
      item("3", "salmon", "store-aldi"),
    ];
    db.pickStoreId = "store-woolies";
    renderList();
    expect(await screen.findByText("milk")).toBeInTheDocument();
    // No store picked yet: no move button.
    expect(
      screen.queryByRole("button", { name: /Move .* items to/ })
    ).not.toBeInTheDocument();

    // Pick Woolworths after building the list. The whole list stays
    // visible and the move button appears above the groups.
    fireEvent.click(screen.getByRole("button", { name: "Pick a store" }));
    fireEvent.click(await screen.findByTestId("pick-store"));
    const moveButton = await screen.findByRole("button", {
      name: /Move 2 items to Woolworths - Rowville/,
    });
    expect(screen.getByText("salmon")).toBeInTheDocument();

    fireEvent.click(moveButton);

    await waitFor(() => {
      expect(db.items.find((i) => i.id === "1")?.store_id).toBe("store-woolies");
      expect(db.items.find((i) => i.id === "2")?.store_id).toBe("store-woolies");
      expect(db.items.find((i) => i.id === "3")?.store_id).toBe("store-aldi");
    });
    // Everything still on the one list; move button is gone.
    expect(screen.getByText("milk")).toBeInTheDocument();
    expect(screen.getByText("bread")).toBeInTheDocument();
    expect(screen.getByText("salmon")).toBeInTheDocument();
    expect(screen.queryByText("No store assigned")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Move .* items to/ })
    ).not.toBeInTheDocument();
  });
});

describe("finish shop prompts to change stores", () => {
  const shopItem = (id: string, name: string, checked: boolean) => ({
    id,
    name,
    aisle: 1,
    checked,
    store_id: "store-aldi",
  });

  it("all picked here, items outstanding elsewhere: offers Continue", () => {
    const onContinueAt = vi.fn();
    const onClearChecked = vi.fn();
    renderWithClient(
      <ShopMode
        items={[shopItem("1", "milk", true), shopItem("2", "bread", true)]}
        storeName="Aldi - Hoppers Crossing"
        onContinueAt={onContinueAt}
        overall={{ picked: 2, total: 6 }}
        remainingElsewhere={[
          { key: "store-woolies", label: "Woolworths - Rowville", count: 4 },
        ]}
        onToggle={vi.fn()}
        onClearChecked={onClearChecked}
        onExit={vi.fn()}
      />
    );
    expect(screen.getByText("All picked at Aldi - Hoppers Crossing!")).toBeInTheDocument();
    expect(screen.getByText(/Still to get: 4 items at Woolworths - Rowville/)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /Continue at Woolworths - Rowville \(4 left\)/ })
    );
    expect(onClearChecked).toHaveBeenCalled();
    expect(onContinueAt).toHaveBeenCalledWith("store-woolies");
  });

  it("finish dialog lists outstanding stores before clearing", () => {
    const onContinueAt = vi.fn();
    renderWithClient(
      <ShopMode
        items={[shopItem("1", "milk", true), shopItem("2", "eggs", false)]}
        storeName="Aldi - Hoppers Crossing"
        onContinueAt={onContinueAt}
        overall={{ picked: 1, total: 3 }}
        remainingElsewhere={[{ key: "none", label: "No store", count: 1 }]}
        onToggle={vi.fn()}
        onClearChecked={vi.fn()}
        onExit={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Finish shopping" }));
    expect(screen.getByText(/Still to get elsewhere: 1 item at No store/)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /Continue at No store \(1 left\)/ })
    );
    expect(onContinueAt).toHaveBeenCalledWith("none");
  });
});
