import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import ShopMode from "@/components/ShopMode";
import type { ShopItem } from "@/lib/shopMode";

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------
//
// Only the useWakeLock hook is mocked, following shop-mode.test.tsx: the
// real hook would no-op in jsdom anyway (no Wake Lock API). The
// @/lib/shopMode helpers are tested for real.

const wakeLockMock = vi.hoisted(() =>
  vi.fn(() => ({ supported: true, held: true }))
);

vi.mock("@/hooks/useWakeLock", () => ({ useWakeLock: wakeLockMock }));

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const itemsTwoPicked: ShopItem[] = [
  { id: "1", name: "Milk", aisle: 5, checked: false },
  { id: "2", name: "Cheese", aisle: 5, checked: false },
  { id: "3", name: "Bananas", aisle: 0, checked: false },
  { id: "4", name: "Bread", aisle: 2, checked: true },
  { id: "6", name: "Eggs", aisle: 5, checked: true },
];

const allPickedItems: ShopItem[] = [
  { id: "1", name: "Milk", aisle: 5, checked: true },
  { id: "2", name: "Bread", aisle: 2, checked: true },
];

// Stand-in for the real StoreMap: ShopMode only renders the node it is
// handed, so a plain element is enough to prove the wiring.
const fakeMap = <div data-testid="fake-map">Fake store map</div>;

function renderShopMode(
  items: ShopItem[] = itemsTwoPicked,
  props: Partial<{
    storeName: string;
    map: ReactNode;
    onToggle: (id: string) => void;
    onClearChecked: () => void;
    onExit: () => void;
  }> = {}
) {
  const handlers = {
    onToggle: vi.fn(),
    onClearChecked: vi.fn(),
    onExit: vi.fn(),
    ...props,
  };
  const utils = render(
    <ShopMode
      items={items}
      storeName={props.storeName}
      map={props.map}
      onToggle={handlers.onToggle}
      onClearChecked={handlers.onClearChecked}
      onExit={handlers.onExit}
    />
  );
  return { ...utils, ...handlers };
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("ShopMode store map", () => {
  it("renders the provided map, expanded by default", () => {
    renderShopMode(itemsTwoPicked, { map: fakeMap });

    expect(screen.getByTestId("fake-map")).toBeVisible();
    expect(screen.getByText("Fake store map")).toBeInTheDocument();
    // The hint is only for the no-map case.
    expect(
      screen.queryByText("Pick a store to see its map")
    ).toBeNull();
    // Expanded by default: the toggle reads "Hide map".
    const toggle = screen.getByRole("button", { name: /Hide map/ });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
  });

  it("collapses the map via 'Hide map' and expands it again via 'Show map'", () => {
    renderShopMode(itemsTwoPicked, { map: fakeMap });

    // Radix Collapsible unmounts its content while closed, matching the
    // picked-items section behaviour asserted in shop-mode.test.tsx.
    const toggle = screen.getByRole("button", { name: /Hide map/ });
    fireEvent.click(toggle);
    expect(screen.queryByTestId("fake-map")).toBeNull();
    expect(
      screen.getByRole("button", { name: /Show map/ })
    ).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(screen.getByRole("button", { name: /Show map/ }));
    expect(screen.getByTestId("fake-map")).toBeVisible();
    expect(
      screen.getByRole("button", { name: /Hide map/ })
    ).toHaveAttribute("aria-expanded", "true");
  });

  it("shows the hint and no map section when the map prop is omitted", () => {
    renderShopMode(itemsTwoPicked);

    expect(
      screen.getByText("Pick a store to see its map")
    ).toBeInTheDocument();
    expect(screen.queryByText("Store map")).toBeNull();
    expect(screen.queryByRole("button", { name: /Hide map|Show map/ })).toBeNull();
    // The rest of shop mode still renders normally.
    expect(screen.getByText("2 of 5 picked")).toBeInTheDocument();
    expect(screen.getByTestId("next-aisle-banner")).toBeInTheDocument();
    expect(screen.getByTestId("remaining-items")).toBeInTheDocument();
  });

  it("shows the hint and no map section when the map prop is explicitly null", () => {
    renderShopMode(itemsTwoPicked, { map: null });

    expect(
      screen.getByText("Pick a store to see its map")
    ).toBeInTheDocument();
    expect(screen.queryByText("Store map")).toBeNull();
    expect(screen.queryByTestId("fake-map")).toBeNull();
  });

  it("places the map section after the next-aisle banner and before the remaining items", () => {
    renderShopMode(itemsTwoPicked, { map: fakeMap });

    const banner = screen.getByTestId("next-aisle-banner");
    const mapHeader = screen.getByText("Store map");
    const remaining = screen.getByTestId("remaining-items");
    expect(
      banner.compareDocumentPosition(mapHeader) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      mapHeader.compareDocumentPosition(remaining) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    // The map node itself sits between the header and the list too.
    const mapNode = screen.getByTestId("fake-map");
    expect(
      mapHeader.compareDocumentPosition(mapNode) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      mapNode.compareDocumentPosition(remaining) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    // The banner and remaining-items text is intact.
    expect(within(banner).getByText(/Next: Produce/)).toBeInTheDocument();
    expect(within(remaining).getByText("Milk")).toBeInTheDocument();
  });

  it("still shows the map when everything is picked", () => {
    renderShopMode(allPickedItems, { map: fakeMap });

    expect(screen.getByText("All picked!")).toBeInTheDocument();
    expect(screen.queryByTestId("next-aisle-banner")).toBeNull();
    expect(screen.getByTestId("fake-map")).toBeVisible();
    expect(
      screen.getByRole("button", { name: /Hide map/ })
    ).toBeInTheDocument();
  });
});
