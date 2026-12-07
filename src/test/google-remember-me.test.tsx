import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      signInWithPassword: vi.fn(),
      signUp: vi.fn(),
      onAuthStateChange: vi.fn(),
      getSession: vi.fn(),
    },
  },
}));

vi.mock("@/integrations/lovable/index", () => ({
  lovable: { auth: { signInWithOAuth: vi.fn() } },
}));

import { lovable } from "@/integrations/lovable/index";
import Auth from "@/pages/Auth";

// jsdom has no ResizeObserver; the Radix Checkbox on the Auth page needs
// one at mount. Stub it locally (setup.ts is shared, so not edited here).
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as any;
}

const signInWithOAuthMock = vi.mocked(lovable.auth.signInWithOAuth);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  signInWithOAuthMock.mockResolvedValue({ redirected: true } as any);
});

describe("Google sign-in remember-me flag (P0-4)", () => {
  it("sets auth_remember_me to true so a stale false cannot bounce the user out", async () => {
    // Simulate the leftover flag from an earlier email sign-in with
    // "Remember me" unchecked.
    localStorage.setItem("auth_remember_me", "false");

    render(
      <MemoryRouter>
        <Auth />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: /Continue with Google/i }));

    await waitFor(() =>
      expect(localStorage.getItem("auth_remember_me")).toBe("true")
    );
    expect(signInWithOAuthMock).toHaveBeenCalledWith("google", {
      redirect_uri: window.location.origin,
    });
  });
});
