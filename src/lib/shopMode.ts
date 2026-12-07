/**
 * Pure helpers for Shop mode (no React, no DOM).
 *
 * ShopItem mirrors the grocery-list item shape used across the app:
 * `aisle` is the aisle number, `0` is the produce zone, and `null`
 * means the aisle is unknown.
 */

export interface ShopItem {
  id: string;
  name: string;
  aisle: number | null;
  checked: boolean;
}

export function getShopProgress(items: ShopItem[]): {
  picked: number;
  total: number;
  percent: number;
} {
  const total = items.length;
  const picked = items.filter((item) => item.checked).length;
  const percent = total ? Math.round((picked / total) * 100) : 0;
  return { picked, total, percent };
}

export interface AisleGroup {
  aisle: number | null;
  label: string;
  items: ShopItem[];
}

function aisleLabel(aisle: number | null): string {
  if (aisle === null) return "Unknown aisle";
  if (aisle === 0) return "Produce";
  return `Aisle ${aisle}`;
}

export function groupUncheckedByAisle(items: ShopItem[]): AisleGroup[] {
  const byAisle = new Map<number | null, ShopItem[]>();
  for (const item of items) {
    if (item.checked) continue;
    const group = byAisle.get(item.aisle);
    if (group) {
      group.push(item);
    } else {
      byAisle.set(item.aisle, [item]);
    }
  }
  // Numeric aisles ascending, aisle 0 (produce) first, null (unknown) last.
  const aisles = [...byAisle.keys()].sort((a, b) => {
    if (a === null) return 1;
    if (b === null) return -1;
    return a - b;
  });
  return aisles.map((aisle) => ({
    aisle,
    label: aisleLabel(aisle),
    items: byAisle.get(aisle) ?? [],
  }));
}

export function getNextAislePrompt(
  groups: AisleGroup[],
): { aisle: number | null; label: string; sampleItems: string[] } | null {
  const first = groups[0];
  if (!first) return null;
  return {
    aisle: first.aisle,
    label: first.label,
    sampleItems: first.items.slice(0, 3).map((item) => item.name),
  };
}

/**
 * Vibrate the device if the Vibration API is available.
 * Returns false and does nothing when `navigator.vibrate` is unavailable,
 * and false if the call throws. Never throws.
 */
export function tryVibrate(pattern: number | number[]): boolean {
  try {
    if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
      return false;
    }
    navigator.vibrate(pattern);
    return true;
  } catch {
    return false;
  }
}
