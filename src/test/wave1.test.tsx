import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

// Shared mutable mock state (vi.hoisted so the hoisted vi.mock factories can use it).
const mockState = vi.hoisted(() => ({
  mode: "ok" as "ok" | "error",
  rows: [
    { id: "s1", name: "Woolworths", suburb: "Rowville", latitude: -37.9, longitude: 145.3 },
    { id: "s2", name: "Coles", suburb: "Lilydale", latitude: null, longitude: null },
  ],
  capturedInsert: null as Record<string, unknown> | null,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      if (table === "stores") {
        return {
          select: () => ({
            order: () => ({
              order: () => ({
                range: async () =>
                  mockState.mode === "error"
                    ? { data: null, error: { message: "boom" } }
                    : { data: mockState.rows, error: null },
              }),
            }),
            single: async () => ({ data: { id: "new-store" }, error: null }),
          }),
          insert: (payload: Record<string, unknown>) => {
            mockState.capturedInsert = payload;
            return {
              select: () => ({
                single: async () => ({ data: { id: "new-store" }, error: null }),
              }),
            };
          },
        };
      }
      // brand_categories / keyword_categories (useCategoryLookup)
      return {
        select: async () => ({ data: [], error: null }),
      };
    },
  },
}));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "user-1" }, session: null, loading: false }),
  AuthProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("@/hooks/usePwaInstall", () => ({
  usePwaInstall: () => ({ canInstall: true, install: vi.fn(), isInstalled: false }),
}));

// App.tsx imports these pages; Index pulls in GroceryList, whose working
// tree is currently syntactically broken (another agent's uncommitted
// crash fix — not ours to touch). Stub the pages so the AppErrorBoundary
// test can import App.tsx without parsing GroceryList.
vi.mock("@/pages/Index", () => ({ default: () => null }));
vi.mock("@/pages/Auth", () => ({ default: () => null }));
vi.mock("@/pages/NotFound", () => ({ default: () => null }));
vi.mock("@/components/SwUpdateBanner", () => ({ default: () => null }));

import StoreSearch from "@/components/StoreSearch";
import InstallPrompt from "@/components/InstallPrompt";
import { AppErrorBoundary } from "@/App";
import { useCategoryLookup } from "@/hooks/useCategoryLookup";

function createQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function renderStoreSearch() {
  const onStoreSelect = vi.fn();
  const utils = render(
    <QueryClientProvider client={createQueryClient()}>
      <StoreSearch selectedStoreId="" onStoreSelect={onStoreSelect} />
    </QueryClientProvider>
  );
  return { ...utils, onStoreSelect };
}

beforeEach(() => {
  mockState.mode = "ok";
  mockState.capturedInsert = null;
  // jsdom has no geolocation; StoreSearch checks `"geolocation" in navigator`.
  Object.defineProperty(window.navigator, "geolocation", {
    value: {
      getCurrentPosition: (onSuccess: (pos: unknown) => void) =>
        onSuccess({ coords: { latitude: -37.9, longitude: 145.3 } }),
    },
    configurable: true,
  });
});

describe("P1-10: search placeholder copy", () => {
  it("promises name/suburb/postcode search, matching what search actually does", async () => {
    renderStoreSearch();
    const input = await screen.findByPlaceholderText(/Search by store name, suburb or postcode/);
    expect(input.getAttribute("placeholder")).toMatch(/postcode/i);
    expect(input.getAttribute("placeholder")).toMatch(/Woolworths Rowville/);
  });
});

describe("P1-4: search help is a tap-to-open Popover, not a hover Tooltip", () => {
  it("opens the help content on click (touch-friendly)", async () => {
    renderStoreSearch();
    // Help content is not visible until the trigger is tapped/clicked.
    expect(screen.queryByText(/Search by store name, suburb or postcode/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Need help searching\?/ }));
    expect(await screen.findByText(/Search by store name, suburb or postcode/)).toBeInTheDocument();
  });
});

describe("P1-11: store search query error state", () => {
  it("shows a visible error with a retry button instead of an empty state, and retry recovers", async () => {
    mockState.mode = "error";
    renderStoreSearch();

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Couldn't load stores")).toBeInTheDocument();
    // The old behaviour rendered the "no matching store" empty state on failure.
    expect(screen.queryByText(/couldn't find a matching store/i)).toBeNull();

    // Retry with a healthy backend recovers and shows results.
    mockState.mode = "ok";
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    const input = screen.getByPlaceholderText(/Search by store name, suburb or postcode/);
    fireEvent.change(input, { target: { value: "Woolworths" } });
    await waitFor(() => {
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByText("Woolworths")).toBeInTheDocument();
    });
  });
});

describe("P1-9: create-store persists GPS coords", () => {
  it("includes latitude/longitude from the detected location in the store insert", async () => {
    const { onStoreSelect } = renderStoreSearch();

    // Detect location first so userCoords are captured.
    fireEvent.click(screen.getByRole("button", { name: /Use my current location/ }));
    await screen.findByText("Rowville");

    // Search for something with no match, then open the create modal.
    const input = screen.getByPlaceholderText(/Search by store name, suburb or postcode/);
    fireEvent.change(input, { target: { value: "Zzznope" } });
    fireEvent.click(await screen.findByRole("button", { name: /Create New Store/ }));

    fireEvent.change(screen.getByLabelText("Store Name"), { target: { value: "Coles" } });
    fireEvent.change(screen.getByLabelText("Suburb"), { target: { value: "Lilydale" } });
    fireEvent.click(screen.getByRole("button", { name: /Create Store/ }));

    await waitFor(() => {
      expect(mockState.capturedInsert).toMatchObject({
        name: "Coles",
        suburb: "Lilydale",
        created_by: "user-1",
        latitude: -37.9,
        longitude: 145.3,
      });
      expect(onStoreSelect).toHaveBeenCalledWith("new-store");
    });
  });
});

describe("P1-16: install prompt offline copy", () => {
  it("says saved lists work offline and changes need a connection", () => {
    render(<InstallPrompt />);
    expect(
      screen.getByText(/Your saved lists work offline; adding or changing items needs a connection/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/Works offline in stores with bad reception/)).toBeNull();
  });
});

describe("P1-14: app-level error boundary", () => {
  it("renders a friendly fallback with retry, and retry recovers", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    let shouldThrow = true;
    const Flaky = () => {
      if (shouldThrow) throw new Error("boom");
      return <p>Recovered</p>;
    };

    render(
      <AppErrorBoundary>
        <Flaky />
      </AppErrorBoundary>
    );

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reload page" })).toBeInTheDocument();

    shouldThrow = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Recovered")).toBeInTheDocument();
    errorSpy.mockRestore();
  });
});

describe("P2-7b: useCategoryLookup after dead-code removal", () => {
  it("still resolves aisles and no longer exposes learnBrandCategory", () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={createQueryClient()}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(
      () => useCategoryLookup([{ aisle_number: 3, item_name: "milk" }]),
      { wrapper }
    );
    expect(result.current.smartLookupAisle("milk")).toBe(3);
    expect("learnBrandCategory" in result.current).toBe(false);
  });
});
