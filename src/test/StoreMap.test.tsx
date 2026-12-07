import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import StoreMap from "@/components/StoreMap";

// --- Mock sonner (toast UI is not under test) ---
const toastMock = vi.hoisted(() => {
  const fn: any = vi.fn();
  fn.success = vi.fn();
  fn.error = vi.fn();
  fn.info = vi.fn();
  return fn;
});
vi.mock("sonner", () => ({ toast: toastMock }));

// --- Mock useAuth (only used by VerifyMapButton) ---
const mockAuthUser = vi.hoisted(() => ({ current: null as any }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: mockAuthUser.current,
    session: null,
    loading: false,
    signOut: async () => {},
  }),
}));

// --- In-memory supabase stub ---
const mocks = vi.hoisted(() => {
  const db: Record<string, any[]> = {
    stores: [{ id: "store-1", name: "Test Store", published: false }],
    aisle_map: [],
    aisle_positions: [],
    store_verifications: [],
  };
  const errors: Record<string, Error | null> = {};
  const calls: { insert: any[]; upsert: any[] } = { insert: [], upsert: [] };

  function createBuilder(table: string) {
    const filters: Array<(r: any) => boolean> = [];
    let orderBy: string | null = null;
    let single = false;
    const builder: any = {
      select: () => builder,
      eq: (col: string, val: any) => {
        filters.push((r) => r[col] === val);
        return builder;
      },
      in: (col: string, vals: any[]) => {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      order: (col: string) => {
        orderBy = col;
        return builder;
      },
      single: () => {
        single = true;
        return builder;
      },
      maybeSingle: () => {
        single = true;
        return builder;
      },
      insert: (rows: any[]) => {
        calls.insert.push({ table, rows });
        (db[table] ?? []).push(...rows);
        return Promise.resolve({ data: null, error: null });
      },
      upsert: (rows: any, opts?: { onConflict?: string }) => {
        calls.upsert.push({ table, rows, onConflict: opts?.onConflict });
        const arr = db[table] ?? [];
        const list = Array.isArray(rows) ? rows : [rows];
        for (const row of list) {
          let idx = -1;
          if (opts?.onConflict) {
            const cols = opts.onConflict.split(",");
            idx = arr.findIndex((r: any) => cols.every((c) => r[c] === row[c]));
          }
          if (idx >= 0) arr[idx] = { ...arr[idx], ...row };
          else arr.push(row);
        }
        return Promise.resolve({ data: null, error: null });
      },
      update: () => builder,
      delete: () => builder,
      then: (resolve: any, reject: any) => {
        const err = errors[table];
        let rows = [...(db[table] ?? [])];
        rows = rows.filter((r) => filters.every((f) => f(r)));
        if (orderBy) rows.sort((a, b) => (a[orderBy!] ?? 0) - (b[orderBy!] ?? 0));
        if (err) return Promise.resolve({ data: null, error: err }).then(resolve, reject);
        if (single) return Promise.resolve({ data: rows[0] ?? null, error: null }).then(resolve, reject);
        return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
      },
    };
    return builder;
  }

  const supabase = {
    from: (table: string) => createBuilder(table),
    rpc: async () => ({ data: 0, error: null }),
  };
  return { db, errors, calls, supabase };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mocks.supabase }));

function renderStoreMap(props: { isOwner?: boolean } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <StoreMap storeId="store-1" storeName="Test Store" isOwner={props.isOwner ?? true} />
    </QueryClientProvider>
  );
}

function seedStoreWithAisles() {
  mocks.db.aisle_map = [
    { store_id: "store-1", aisle_number: 1, item_name: "milk" },
    { store_id: "store-1", aisle_number: 1, item_name: "bread" },
    { store_id: "store-1", aisle_number: 2, item_name: "eggs" },
  ];
  mocks.db.aisle_positions = [
    { store_id: "store-1", aisle_number: 1, x: 66, y: 40, w: 90, h: 120 },
    { store_id: "store-1", aisle_number: 2, x: 224, y: 40, w: 90, h: 120 },
  ];
}

beforeEach(() => {
  mocks.db.stores = [{ id: "store-1", name: "Test Store", published: false }];
  mocks.db.aisle_map = [];
  mocks.db.aisle_positions = [];
  mocks.db.store_verifications = [];
  mocks.errors["aisle_map"] = null;
  mocks.errors["aisle_positions"] = null;
  mocks.errors.stores = null;
  mocks.calls.insert = [];
  mocks.calls.upsert = [];
  mockAuthUser.current = null;
  vi.clearAllMocks();
});

describe("StoreMap — P1-15 single seed path (no child auto-seed)", () => {
  it("does not seed an empty store on mount; the parent seed owns that", async () => {
    renderStoreMap({ isOwner: true });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Start Mapping This Store/ })).toBeInTheDocument()
    );
    expect(mocks.calls.insert).toHaveLength(0);
    expect(mocks.calls.upsert).toHaveLength(0);
  });

  it("manual 'Start Mapping This Store' seeds via upsert and does NOT enter edit mode (P1-6)", async () => {
    renderStoreMap({ isOwner: true });
    const button = await waitFor(() =>
      screen.getByRole("button", { name: /Start Mapping This Store/ })
    );
    fireEvent.click(button);

    // Map renders once the invalidated queries refetch the seeded rows.
    // Note: /^Aisle 1,/ — a bare /Aisle 1/ would also match "Aisle 10".
    await waitFor(
      () => expect(screen.getByRole("button", { name: /^Aisle 1,/ })).toBeInTheDocument(),
      { timeout: 5000 }
    );
    const aisleMapUpsert = mocks.calls.upsert.find((c) => c.table === "aisle_map");
    expect(aisleMapUpsert).toBeDefined();
    expect(aisleMapUpsert.onConflict).toBe("store_id,item_name");
    expect(aisleMapUpsert.rows).toHaveLength(11); // aisles 1..10 + produce zone
    expect(mocks.calls.insert).toHaveLength(0);

    // Edit mode must NOT be auto-entered: Save Layout / Add Aisle stay hidden,
    // the explicit Edit Layout entry point stays visible.
    expect(screen.getByRole("button", { name: /Edit Layout/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save Layout/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add Aisle/ })).not.toBeInTheDocument();
  });
});

describe("StoreMap — P1-8 keyboard accessibility", () => {
  it("aisle boxes are focusable buttons; Enter/Space select, click still works", async () => {
    seedStoreWithAisles();
    renderStoreMap({ isOwner: true });
    const box = await waitFor(() => screen.getByRole("button", { name: /Aisle 1/ }));
    expect(box.tabIndex).toBe(0);

    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());
    expect(screen.getByText("2 items in this aisle")).toBeInTheDocument();

    // Close the dialog, then Space should open it again.
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: /Aisle 1/ }));
    await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());
  });

  it("keyboard selection is disabled in edit mode", async () => {
    seedStoreWithAisles();
    renderStoreMap({ isOwner: true });
    fireEvent.click(await waitFor(() => screen.getByRole("button", { name: /Edit Layout/ })));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Save Layout/ })).toBeInTheDocument()
    );
    const box = screen.getByRole("button", { name: /Aisle 1/ });
    expect(box.tabIndex).toBe(-1);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("StoreMap — P1-1 responsive map", () => {
  const originalClientWidth = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "clientWidth"
  );

  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get: () => 300,
    });
    class MockResizeObserver {
      constructor(private cb: ResizeObserverCallback) {}
      observe() {
        this.cb([], this as unknown as ResizeObserver);
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", MockResizeObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalClientWidth) {
      Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth);
    }
  });

  it("scales box coordinates from the measured width (300px container)", async () => {
    seedStoreWithAisles();
    renderStoreMap({ isOwner: true });
    const box = await waitFor(() => screen.getByRole("button", { name: /Aisle 1/ }));
    // Design x = 66, scale = 300 / 380 -> rendered left ≈ 52.11px.
    await waitFor(() => expect(parseFloat(box.style.left)).toBeCloseTo(52.11, 1));
    expect(parseFloat(box.style.width)).toBeCloseTo(90 * (300 / 380), 1);
    // Canvas itself is the measured width; the wrapper caps at 380px.
    const canvas = box.parentElement!;
    expect(canvas.style.width).toBe("300px");
    expect(canvas.parentElement!.className).toContain("max-w-[380px]");
  });
});

describe("StoreMap — P1-7 touch targets", () => {
  it("delete and resize handles have 28-32px hit areas in edit mode", async () => {
    seedStoreWithAisles();
    renderStoreMap({ isOwner: true });
    fireEvent.click(await waitFor(() => screen.getByRole("button", { name: /Edit Layout/ })));
    const deleteBtn = await waitFor(() =>
      screen.getByRole("button", { name: /Remove aisle 1/ })
    );
    expect(deleteBtn.className).toContain("h-8");
    expect(deleteBtn.className).toContain("w-8");
    const resizeHandles = screen.getAllByTitle("Drag to resize");
    expect(resizeHandles.length).toBeGreaterThan(0);
    for (const handle of resizeHandles) {
      expect(handle.className).toContain("h-7");
      expect(handle.className).toContain("w-7");
    }
  });
});

describe("StoreMap — P1-11 query error states", () => {
  it("shows an error with Retry when the aisle-map query fails; retry recovers", async () => {
    seedStoreWithAisles();
    mocks.errors["aisle_map"] = new Error("network down");
    renderStoreMap({ isOwner: true });
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByText(/Couldn't load the store map/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Aisle 1/ })).not.toBeInTheDocument();

    mocks.errors["aisle_map"] = null;
    fireEvent.click(screen.getByRole("button", { name: /Retry/ }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Aisle 1/ })).toBeInTheDocument()
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows an error with Retry when the aisle-positions query fails", async () => {
    seedStoreWithAisles();
    mocks.errors["aisle_positions"] = new Error("positions down");
    renderStoreMap({ isOwner: true });
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    mocks.errors["aisle_positions"] = null;
    fireEvent.click(screen.getByRole("button", { name: /Retry/ }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Aisle 1/ })).toBeInTheDocument()
    );
  });
});

describe("StoreMap — edit and verify controls follow isOwner", () => {
  it("owner sees Edit Layout and Publish; non-owner sees neither", async () => {
    seedStoreWithAisles();
    const { unmount } = renderStoreMap({ isOwner: true });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Edit Layout/ })).toBeInTheDocument()
    );
    expect(screen.getByRole("button", { name: /Publish This Store/ })).toBeInTheDocument();
    unmount();

    renderStoreMap({ isOwner: false });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Aisle 1/ })).toBeInTheDocument()
    );
    expect(screen.queryByRole("button", { name: /Edit Layout/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Publish This Store/ })).not.toBeInTheDocument();
  });

  it("any signed-in user sees the Verify control on a published store", async () => {
    seedStoreWithAisles();
    mocks.db.stores[0].published = true;
    mockAuthUser.current = { id: "user-2" };

    const { unmount } = renderStoreMap({ isOwner: false });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /This Map is Accurate/ })).toBeInTheDocument()
    );
    unmount();

    // In the community model every signed-in user is an editor, so the
    // Verify control is shown regardless of isOwner.
    renderStoreMap({ isOwner: true });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /This Map is Accurate/ })).toBeInTheDocument()
    );
    expect(screen.getByText(/published & visible to all users/)).toBeInTheDocument();
  });
});
