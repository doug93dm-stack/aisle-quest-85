import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import BulkImport from "@/components/BulkImport";
import { toast } from "sonner";

// ---------------------------------------------------------------------------
// Mocks: only the edge-function call BulkImport uses, plus toast.
// ---------------------------------------------------------------------------

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const invokeMock = vi.hoisted(() => vi.fn());

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: invokeMock } },
}));

beforeEach(() => {
  vi.clearAllMocks();
  invokeMock.mockReset();
});

const renderImport = (onImport: any) => {
  render(
    <BulkImport
      storeId="s1"
      storeName="Woolies"
      aisleMap={[]}
      existingItems={[]}
      onImport={onImport}
    />
  );
  fireEvent.click(screen.getByRole("button", { name: /Paste List/i }));
  fireEvent.change(screen.getByPlaceholderText(/milk/i), {
    target: { value: "milk\nbread" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sort & Add All" }));
};

// ---------------------------------------------------------------------------
// P0-5: bulk import error handling — dialog stays open on insert failure,
// success toast + close only when the insert actually succeeded.
// ---------------------------------------------------------------------------

describe("BulkImport error handling", () => {
  it("keeps the dialog open and skips the success toast when the insert fails", async () => {
    invokeMock.mockResolvedValue({
      data: {
        sorted_items: [
          { name: "milk", aisle: 1 },
          { name: "bread", aisle: 2 },
        ],
      },
      error: null,
    });
    const onImport = vi.fn(async () => false);
    renderImport(onImport);

    await waitFor(() => expect(onImport).toHaveBeenCalled());
    await waitFor(() => expect(invokeMock).toHaveBeenCalled());
    expect(toast.success).not.toHaveBeenCalled();
    // Dialog still open: pasted text and title are still present.
    expect(screen.getByPlaceholderText(/milk/i)).toBeInTheDocument();
    expect(screen.getByText("Bulk Import")).toBeInTheDocument();
  });

  it("closes the dialog and toasts success when the insert succeeds", async () => {
    invokeMock.mockResolvedValue({
      data: { sorted_items: [{ name: "milk", aisle: 1 }] },
      error: null,
    });
    const onImport = vi.fn(async () => true);
    renderImport(onImport);

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Added 1 items to your list!")
    );
    await waitFor(() =>
      expect(screen.queryByPlaceholderText(/milk/i)).not.toBeInTheDocument()
    );
  });
});
