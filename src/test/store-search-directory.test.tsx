import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

// Shared mutable mock state (vi.hoisted so the hoisted vi.mock factories can use it).
const mockState = vi.hoisted(() => ({
  rows: [
    { id: "s1", name: "Woolworths", suburb: "Rowville", address: "1200 Stud Rd", postcode: "3178", latitude: -37.9, longitude: 145.3 },
    { id: "s2", name: "Coles", suburb: "Lilydale", address: "50 Main St", postcode: "3140", latitude: -37.75, longitude: 145.35 },
    { id: "s3", name: "Aldi", suburb: "Mooroolbark", address: "10 Hull Rd", postcode: "3138", latitude: -37.78, longitude: 145.32 },
  ] as Record<string, unknown>[],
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
                range: async () => ({ data: mockState.rows, error: null }),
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

import StoreSearch from "@/components/StoreSearch";

const BASE_ROWS = [
  { id: "s1", name: "Woolworths", suburb: "Rowville", address: "1200 Stud Rd", postcode: "3178", latitude: -37.9, longitude: 145.3 },
  { id: "s2", name: "Coles", suburb: "Lilydale", address: "50 Main St", postcode: "3140", latitude: -37.75, longitude: 145.35 },
  { id: "s3", name: "Aldi", suburb: "Mooroolbark", address: "10 Hull Rd", postcode: "3138", latitude: -37.78, longitude: 145.32 },
];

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

async function searchFor(value: string) {
  const input = await screen.findByPlaceholderText(/Search by store name, suburb or postcode/);
  fireEvent.change(input, { target: { value } });
  return input;
}

beforeEach(() => {
  mockState.rows = [...BASE_ROWS];
  mockState.capturedInsert = null;
  Object.defineProperty(window.navigator, "geolocation", {
    value: {
      getCurrentPosition: (onSuccess: (pos: unknown) => void) =>
        onSuccess({ coords: { latitude: -37.9, longitude: 145.3 } }),
    },
    configurable: true,
  });
});

describe("store directory search: name / suburb / postcode", () => {
  it("matches by store name", async () => {
    renderStoreSearch();
    await searchFor("Coles");
    expect(await screen.findByText("50 Main St")).toBeInTheDocument();
    expect(screen.queryByText("1200 Stud Rd")).toBeNull();
  });

  it("matches by suburb", async () => {
    renderStoreSearch();
    await searchFor("Mooroolbark");
    expect(await screen.findByText("10 Hull Rd")).toBeInTheDocument();
    expect(screen.queryByText("50 Main St")).toBeNull();
  });

  it("matches by postcode on its own", async () => {
    renderStoreSearch();
    await searchFor("3140");
    expect(await screen.findByText("50 Main St")).toBeInTheDocument();
    expect(screen.queryByText("1200 Stud Rd")).toBeNull();
    expect(screen.queryByText("10 Hull Rd")).toBeNull();
  });

  it("matches retailer + postcode together", async () => {
    renderStoreSearch();
    await searchFor("Woolworths 3178");
    expect(await screen.findByText("1200 Stud Rd")).toBeInTheDocument();
    expect(screen.queryByText("50 Main St")).toBeNull();
  });

  it("matches suburb + postcode together", async () => {
    renderStoreSearch();
    await searchFor("Lilydale 3140");
    expect(await screen.findByText("50 Main St")).toBeInTheDocument();
    expect(screen.queryByText("1200 Stud Rd")).toBeNull();
  });

  it("shows each result's address and postcode", async () => {
    renderStoreSearch();
    await searchFor("Woolworths");
    expect(await screen.findByText("1200 Stud Rd")).toBeInTheDocument();
    // Postcode is shown next to the suburb.
    expect(screen.getByText(/Rowville 3178/)).toBeInTheDocument();
  });
});

describe("store directory search: sorting", () => {
  it("sorts by name when no location is known", async () => {
    renderStoreSearch();
    // "o" matches all three rows (name or suburb); mock rows are not
    // in name order, so the component must sort them itself.
    await searchFor("o");
    const hits = await screen.findAllByText(/Rowville|Lilydale|Mooroolbark/);
    expect(hits.map((el) => el.textContent)).toEqual([
      expect.stringContaining("Mooroolbark"),
      expect.stringContaining("Lilydale"),
      expect.stringContaining("Rowville"),
    ]);
  });

  it("sorts closest first when user coordinates exist, and shows distances", async () => {
    renderStoreSearch();
    fireEvent.click(screen.getByRole("button", { name: /Use my current location/ }));
    // Geolocation returns s1's exact coords, so Rowville is 0 m away.
    const hits = await screen.findAllByText(/Rowville|Lilydale|Mooroolbark/);
    expect(hits.map((el) => el.textContent)).toEqual([
      expect.stringContaining("Rowville"),
      expect.stringContaining("Mooroolbark"),
      expect.stringContaining("Lilydale"),
    ]);
    expect(screen.getByText(/0 m/)).toBeInTheDocument();
  });
});

describe("store directory search: 25-result cap", () => {
  it("shows at most 25 results with a 'Showing 25 of N' line", async () => {
    // Rows must be major-chain names: the directory filter drops
    // independents before the cap is applied.
    const chains = ["Woolworths", "Coles", "Aldi", "IGA", "Foodworks"];
    mockState.rows = Array.from({ length: 30 }, (_, i) => ({
      id: `cap-${i}`,
      name: `${chains[i % chains.length]} ${String(i).padStart(2, "0")}`,
      suburb: "Capville",
      address: `${i} Test St`,
      postcode: "3000",
      latitude: null,
      longitude: null,
    }));
    renderStoreSearch();
    await searchFor("Capville");
    expect(await screen.findByText(/Showing 25 of 30 stores/)).toBeInTheDocument();
    expect(screen.getAllByText(/Capville/).length).toBe(25);
  });

  it("shows no cap line when results fit under the cap", async () => {
    renderStoreSearch();
    await searchFor("o");
    await screen.findByText("1200 Stud Rd");
    expect(screen.queryByText(/Showing \d+ of \d+ stores/)).toBeNull();
  });
});

describe("create-store: saves address and GPS coords", () => {
  it("includes the address field and the detected lat/lng in the insert", async () => {
    const { onStoreSelect } = renderStoreSearch();

    fireEvent.click(screen.getByRole("button", { name: /Use my current location/ }));
    await screen.findByText(/Rowville/);

    const input = screen.getByPlaceholderText(/Search by store name, suburb or postcode/);
    fireEvent.change(input, { target: { value: "Zzznope" } });
    fireEvent.click(await screen.findByRole("button", { name: /Create New Store/ }));

    fireEvent.change(screen.getByLabelText("Store Name"), { target: { value: "Coles" } });
    fireEvent.change(screen.getByLabelText("Suburb"), { target: { value: "Lilydale" } });
    fireEvent.change(screen.getByLabelText(/Address/), { target: { value: "77 Main St" } });
    fireEvent.click(screen.getByRole("button", { name: /Create Store/ }));

    await waitFor(() => {
      expect(mockState.capturedInsert).toMatchObject({
        name: "Coles",
        suburb: "Lilydale",
        address: "77 Main St",
        created_by: "user-1",
        latitude: -37.9,
        longitude: 145.3,
      });
      expect(onStoreSelect).toHaveBeenCalledWith("new-store");
    });
  });

  it("sends address as null when the optional field is left blank", async () => {
    renderStoreSearch();
    const input = await screen.findByPlaceholderText(/Search by store name, suburb or postcode/);
    fireEvent.change(input, { target: { value: "Zzznope" } });
    fireEvent.click(await screen.findByRole("button", { name: /Create New Store/ }));

    fireEvent.change(screen.getByLabelText("Store Name"), { target: { value: "IGA" } });
    fireEvent.change(screen.getByLabelText("Suburb"), { target: { value: "Healesville" } });
    fireEvent.click(screen.getByRole("button", { name: /Create Store/ }));

    await waitFor(() => {
      expect(mockState.capturedInsert).toMatchObject({
        // titleCase("IGA") === "Iga" — the component title-cases names.
        name: "Iga",
        suburb: "Healesville",
        address: null,
        latitude: null,
        longitude: null,
      });
    });
  });
});
