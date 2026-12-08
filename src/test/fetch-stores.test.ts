import { describe, it, expect, vi, beforeEach } from "vitest";
import { fetchMajorChainStores, isMajorChainStore } from "@/lib/fetchStores";

const mockState = vi.hoisted(() => ({
  pages: [] as Record<string, unknown>[][],
  errorOnPage: 0,
  rangeCalls: [] as [number, number][],
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        order: () => ({
          order: () => ({
            range: async (from: number, to: number) => {
              mockState.rangeCalls.push([from, to]);
              const pageIndex = from / 1000;
              if (mockState.errorOnPage === pageIndex + 1) {
                return { data: null, error: { message: "boom" } };
              }
              return {
                data: mockState.pages[pageIndex] ?? [],
                error: null,
              };
            },
          }),
        }),
      }),
    }),
  },
}));

function makeRow(id: string, name: string) {
  return {
    id,
    name,
    suburb: null,
    address: null,
    postcode: null,
    latitude: null,
    longitude: null,
    published: false,
    created_by: null,
    created_at: "",
  };
}

describe("isMajorChainStore", () => {
  it.each([
    ["Woolworths", true],
    ["Woolworths Metro", true],
    ["Coles", true],
    ["Coles Local", true],
    ["ALDI", true],
    ["Aldi Delacombe", true],
    ["IGA", true],
    ["Supa IGA", true],
    ["Ritchies IGA", true],
    ["IGA X-press", true],
    ["Foodworks", true],
    ["Foodworks Foster", true],
    ["KKJ Grocery", false],
    ["Cheaper Buy Miles", false],
    ["Ritchies", false],
    ["Masala Pantry", false],
    // "iga" inside another word must not match.
    ["Alligator Brand Pasta", false],
  ])("%s -> %s", (name, expected) => {
    expect(isMajorChainStore(name)).toBe(expected);
  });
});

describe("fetchMajorChainStores", () => {
  beforeEach(() => {
    mockState.pages = [];
    mockState.errorOnPage = 0;
    mockState.rangeCalls = [];
  });

  it("pages past the 1,000-row cap and keeps majors from every page", async () => {
    const page1 = Array.from({ length: 999 }, (_, i) =>
      makeRow(`coles-${i}`, "Coles"),
    );
    page1.push(makeRow("kkj-1", "KKJ Grocery"));
    const page2 = [
      makeRow("woolies-rowville", "Woolworths"),
      makeRow("aldi-1", "Aldi"),
      makeRow("cheaper-1", "Cheaper Buy Miles"),
    ];
    mockState.pages = [page1, page2];

    const stores = await fetchMajorChainStores();

    expect(mockState.rangeCalls).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
    // 999 Coles + Woolworths + Aldi; KKJ and Cheaper Buy Miles dropped.
    expect(stores).toHaveLength(1001);
    expect(stores.map((s) => s.id)).toContain("woolies-rowville");
    expect(stores.map((s) => s.id)).not.toContain("kkj-1");
    expect(stores.map((s) => s.id)).not.toContain("cheaper-1");
  });

  it("stops after a single short page", async () => {
    mockState.pages = [[makeRow("c1", "Coles"), makeRow("w1", "Woolworths")]];
    const stores = await fetchMajorChainStores();
    expect(mockState.rangeCalls).toEqual([[0, 999]]);
    expect(stores).toHaveLength(2);
  });

  it("throws when a page errors", async () => {
    mockState.pages = [Array.from({ length: 1000 }, (_, i) => makeRow(`c${i}`, "Coles"))];
    mockState.errorOnPage = 2;
    await expect(fetchMajorChainStores()).rejects.toThrow("boom");
  });
});
