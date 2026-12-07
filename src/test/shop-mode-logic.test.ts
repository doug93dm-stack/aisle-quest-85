import { describe, it, expect, vi, afterEach } from "vitest";
import {
  getShopProgress,
  groupUncheckedByAisle,
  getNextAislePrompt,
  tryVibrate,
  type ShopItem,
} from "@/lib/shopMode";

const item = (
  overrides: Partial<ShopItem> & { id: string; name: string },
): ShopItem => ({
  aisle: null,
  checked: false,
  ...overrides,
});

describe("getShopProgress", () => {
  it("returns 0/0/0% for an empty list", () => {
    expect(getShopProgress([])).toEqual({ picked: 0, total: 0, percent: 0 });
  });

  it("counts checked items as picked", () => {
    const items = [
      item({ id: "1", name: "Milk", checked: true }),
      item({ id: "2", name: "Bread" }),
      item({ id: "3", name: "Eggs", checked: true }),
    ];
    expect(getShopProgress(items)).toEqual({ picked: 2, total: 3, percent: 67 });
  });

  it("returns 0% when nothing is picked", () => {
    const items = [item({ id: "1", name: "Milk" }), item({ id: "2", name: "Bread" })];
    expect(getShopProgress(items)).toEqual({ picked: 0, total: 2, percent: 0 });
  });

  it("returns 100% when everything is picked", () => {
    const items = [
      item({ id: "1", name: "Milk", checked: true }),
      item({ id: "2", name: "Bread", checked: true }),
    ];
    expect(getShopProgress(items)).toEqual({ picked: 2, total: 2, percent: 100 });
  });

  it("rounds the percent to the nearest whole number", () => {
    const items = [
      item({ id: "1", name: "Milk", checked: true }),
      item({ id: "2", name: "Bread" }),
      item({ id: "3", name: "Eggs" }),
    ];
    // 1/3 = 33.33...% -> 33%
    expect(getShopProgress(items).percent).toBe(33);
  });
});

describe("groupUncheckedByAisle", () => {
  it("returns an empty array for an empty list", () => {
    expect(groupUncheckedByAisle([])).toEqual([]);
  });

  it("includes only unchecked items", () => {
    const items = [
      item({ id: "1", name: "Milk", aisle: 1, checked: true }),
      item({ id: "2", name: "Bread", aisle: 1 }),
      item({ id: "3", name: "Eggs", aisle: 2, checked: true }),
    ];
    const groups = groupUncheckedByAisle(items);
    expect(groups).toHaveLength(1);
    expect(groups[0].items.map((i) => i.name)).toEqual(["Bread"]);
  });

  it("orders aisles ascending with aisle 0 first and null last", () => {
    const items = [
      item({ id: "1", name: "Mystery", aisle: null }),
      item({ id: "2", name: "Pasta", aisle: 3 }),
      item({ id: "3", name: "Apples", aisle: 0 }),
      item({ id: "4", name: "Milk", aisle: 1 }),
      item({ id: "5", name: "Rice", aisle: 2 }),
      item({ id: "6", name: "Bananas", aisle: 0 }),
    ];
    const groups = groupUncheckedByAisle(items);
    expect(groups.map((g) => g.aisle)).toEqual([0, 1, 2, 3, null]);
    expect(groups[0].items.map((i) => i.name)).toEqual(["Apples", "Bananas"]);
  });

  it("uses the correct labels", () => {
    const items = [
      item({ id: "1", name: "Apples", aisle: 0 }),
      item({ id: "2", name: "Milk", aisle: 1 }),
      item({ id: "3", name: "Mystery", aisle: null }),
    ];
    const groups = groupUncheckedByAisle(items);
    expect(groups.map((g) => g.label)).toEqual([
      "Produce",
      "Aisle 1",
      "Unknown aisle",
    ]);
  });

  it("groups items sharing an aisle together, preserving order", () => {
    const items = [
      item({ id: "1", name: "Milk", aisle: 2 }),
      item({ id: "2", name: "Cheese", aisle: 2 }),
      item({ id: "3", name: "Yoghurt", aisle: 2 }),
    ];
    const groups = groupUncheckedByAisle(items);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toEqual({
      aisle: 2,
      label: "Aisle 2",
      items,
    });
  });
});

describe("getNextAislePrompt", () => {
  it("returns null for an empty group list", () => {
    expect(getNextAislePrompt([])).toBeNull();
  });

  it("returns the first group with up to 3 sample names", () => {
    const groups = groupUncheckedByAisle([
      item({ id: "1", name: "Apples", aisle: 0 }),
      item({ id: "2", name: "Bananas", aisle: 0 }),
      item({ id: "3", name: "Carrots", aisle: 0 }),
      item({ id: "4", name: "Lettuce", aisle: 0 }),
      item({ id: "5", name: "Milk", aisle: 1 }),
    ]);
    expect(getNextAislePrompt(groups)).toEqual({
      aisle: 0,
      label: "Produce",
      sampleItems: ["Apples", "Bananas", "Carrots"],
    });
  });

  it("returns fewer than 3 sample names when the group is smaller", () => {
    const groups = groupUncheckedByAisle([
      item({ id: "1", name: "Milk", aisle: 1 }),
      item({ id: "2", name: "Cheese", aisle: 1 }),
    ]);
    expect(getNextAislePrompt(groups)).toEqual({
      aisle: 1,
      label: "Aisle 1",
      sampleItems: ["Milk", "Cheese"],
    });
  });
});

describe("tryVibrate", () => {
  afterEach(() => {
    // Restore jsdom's default (no Vibration API).
    delete (navigator as unknown as Record<string, unknown>).vibrate;
    vi.restoreAllMocks();
  });

  it("returns false and does nothing when navigator.vibrate is unavailable", () => {
    expect(tryVibrate(200)).toBe(false);
    expect(tryVibrate([100, 50, 100])).toBe(false);
  });

  it("calls navigator.vibrate with the pattern and returns true", () => {
    const vibrate = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, "vibrate", {
      value: vibrate,
      configurable: true,
    });
    expect(tryVibrate([100, 50, 100])).toBe(true);
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledWith([100, 50, 100]);
  });

  it("accepts a single-number pattern", () => {
    const vibrate = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, "vibrate", {
      value: vibrate,
      configurable: true,
    });
    expect(tryVibrate(200)).toBe(true);
    expect(vibrate).toHaveBeenCalledWith(200);
  });

  it("returns false when navigator.vibrate throws", () => {
    const vibrate = vi.fn().mockImplementation(() => {
      throw new Error("vibration failed");
    });
    Object.defineProperty(navigator, "vibrate", {
      value: vibrate,
      configurable: true,
    });
    expect(() => tryVibrate(200)).not.toThrow();
    expect(tryVibrate(200)).toBe(false);
  });
});
