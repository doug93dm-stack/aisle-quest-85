import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import ShopMode from "@/components/ShopMode";
import type { ShopItem } from "@/lib/shopMode";

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------
//
// Only the useWakeLock hook is mocked: it is the seam under test (asserting
// it is called with `true`), and the real hook would no-op in jsdom anyway
// (no Wake Lock API). The @/lib/shopMode helpers are tested for real — the
// sibling worker's module is present, so no mock is needed there.

const wakeLockMock = vi.hoisted(() =>
  vi.fn(() => ({ supported: true, held: true }))
);

vi.mock("@/hooks/useWakeLock", () => ({ useWakeLock: wakeLockMock }));

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const fiveItems: ShopItem[] = [
  { id: "1", name: "Milk", aisle: 5, checked: false },
  { id: "2", name: "Cheese", aisle: 5, checked: false },
  { id: "3", name: "Bananas", aisle: 0, checked: false },
  { id: "4", name: "Bread", aisle: 2, checked: true },
  { id: "5", name: "Butter", aisle: null, checked: false },
];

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

function renderShopMode(
  items: ShopItem[] = itemsTwoPicked,
  props: Partial<{
    storeName: string;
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
      onToggle={handlers.onToggle}
      onClearChecked={handlers.onClearChecked}
      onExit={handlers.onExit}
    />
  );
  return { ...utils, ...handlers };
}

let vibrateMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  vibrateMock = vi.fn(() => true);
  Object.defineProperty(window.navigator, "vibrate", {
    value: vibrateMock,
    configurable: true,
    writable: true,
  });
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("ShopMode", () => {
  it("calls useWakeLock(true) while mounted", () => {
    renderShopMode();
    expect(wakeLockMock).toHaveBeenCalledWith(true);
  });

  it("shows live progress text and progress bar", () => {
    renderShopMode();
    expect(screen.getByText("2 of 5 picked")).toBeInTheDocument();
    const bar = screen.getByRole("progressbar");
    // NOTE: the repo's shadcn Progress consumes `value` for the indicator
    // transform and does not forward it to the Radix root, so there is no
    // aria-valuenow; assert the indicator's fill instead (40% => -60%).
    const indicator = bar.firstElementChild as HTMLElement;
    expect(indicator.style.transform).toBe("translateX(-60%)");
  });

  it("shows the store name when provided", () => {
    renderShopMode(itemsTwoPicked, { storeName: "Woolworths Rowville" });
    expect(screen.getByText(/Woolworths Rowville/)).toBeInTheDocument();
  });

  it("shows the next-aisle banner with the first group's label and samples", () => {
    renderShopMode();
    const banner = screen.getByTestId("next-aisle-banner");
    expect(within(banner).getByText(/Next: Produce/)).toBeInTheDocument();
    expect(within(banner).getByText(/Bananas/)).toBeInTheDocument();
  });

  it("orders remaining aisle groups ascending, produce first, unknown last", () => {
    // Items: Bananas (aisle 0), Milk + Cheese (aisle 5), Butter (unknown).
    renderShopMode(fiveItems);
    const remaining = screen.getByTestId("remaining-items");
    const produce = within(remaining).getByText("Produce");
    const aisle5 = within(remaining).getByText("Aisle 5");
    const unknown = within(remaining).getByText("Unknown aisle");
    expect(
      produce.compareDocumentPosition(aisle5) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      aisle5.compareDocumentPosition(unknown) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    // Items follow the same order in the document.
    const bananas = within(remaining).getByText("Bananas");
    const milk = within(remaining).getByText("Milk");
    const butter = within(remaining).getByText("Butter");
    expect(
      bananas.compareDocumentPosition(milk) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      milk.compareDocumentPosition(butter) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("tapping a whole row calls onToggle and vibrates when checking", () => {
    const { onToggle } = renderShopMode();
    // Clicking the item name hits the whole-row button (the row's
    // aria-label "Mark Milk as picked" is its accessible name).
    fireEvent.click(screen.getByText("Milk"));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenCalledWith("1");
    expect(vibrateMock).toHaveBeenCalledTimes(1);
    expect(vibrateMock).toHaveBeenCalledWith(10);
  });

  it("does not vibrate when unchecking a picked item", () => {
    const { onToggle } = renderShopMode();
    fireEvent.click(
      screen.getByRole("button", { name: /Picked \(2\)/i })
    );
    fireEvent.click(screen.getByText("Bread"));
    expect(onToggle).toHaveBeenCalledWith("4");
    expect(vibrateMock).not.toHaveBeenCalled();
  });

  it("keeps the picked section collapsed by default and expands it", () => {
    renderShopMode();
    // Checked items are not in the DOM until the section is expanded.
    expect(screen.queryByText("Bread")).toBeNull();
    const trigger = screen.getByRole("button", { name: /Picked \(2\)/i });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Bread")).toBeVisible();
    expect(screen.getByText("Eggs")).toBeVisible();
  });

  it("shows an 'All picked!' state when everything is checked", () => {
    renderShopMode(allPickedItems);
    expect(screen.getByText("All picked!")).toBeInTheDocument();
    expect(screen.queryByTestId("next-aisle-banner")).toBeNull();
    expect(screen.getByText("2 of 2 picked")).toBeInTheDocument();
  });

  it("finish dialog: 'Clear picked items' clears and exits", () => {
    const { onToggle, onClearChecked, onExit } = renderShopMode();
    fireEvent.click(screen.getByRole("button", { name: "Finish shopping" }));
    expect(
      screen.getByText(/You picked 2 of 5 items/)
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Clear picked items" })
    );
    expect(onClearChecked).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("finish dialog: 'Keep list & exit' exits without clearing", () => {
    const { onClearChecked, onExit } = renderShopMode();
    fireEvent.click(screen.getByRole("button", { name: "Finish shopping" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep list & exit" }));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onClearChecked).not.toHaveBeenCalled();
  });

  it("finish dialog: Cancel stays in shop mode", () => {
    const { onClearChecked, onExit } = renderShopMode();
    fireEvent.click(screen.getByRole("button", { name: "Finish shopping" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onExit).not.toHaveBeenCalled();
    expect(onClearChecked).not.toHaveBeenCalled();
    expect(screen.getByText("2 of 5 picked")).toBeInTheDocument();
  });

  it("'Back to list' calls onExit without clearing anything", () => {
    const { onClearChecked, onExit } = renderShopMode();
    fireEvent.click(screen.getByRole("button", { name: "Back to list" }));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onClearChecked).not.toHaveBeenCalled();
  });

  it("empty list shows a friendly empty state with a 'Back to list' button", () => {
    const { onClearChecked, onExit } = renderShopMode([]);
    expect(screen.getByText("Your list is empty")).toBeInTheDocument();
    expect(screen.queryByText(/picked/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to list" }));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onClearChecked).not.toHaveBeenCalled();
  });
});
