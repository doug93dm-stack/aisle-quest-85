import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

// Family tab member list: names/emails saved on family_members rows,
// "(you)" on the signed-in member, graceful fallback for rows created
// before names were saved (display_name/email still NULL).

const state = vi.hoisted(() => ({
  members: [] as any[],
}));

vi.mock("@/hooks/useFamily", () => ({
  useFamily: () => ({
    familyId: "family-1",
    family: { id: "family-1", invite_code: "abcd1234" },
    members: state.members,
    membershipLoading: false,
    createFamily: vi.fn(),
    joinFamily: vi.fn(),
    leaveFamily: vi.fn(),
  }),
}));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "user-doug" } }),
}));

import FamilySettings from "@/components/FamilySettings";

const member = (over: Record<string, unknown>) => ({
  id: "row-1",
  family_id: "family-1",
  user_id: "user-x",
  joined_at: "2026-11-01T00:00:00Z",
  display_name: null,
  email: null,
  ...over,
});

describe("FamilySettings member list", () => {
  it("shows names, marks you, and falls back for nameless rows", () => {
    state.members = [
      member({
        id: "row-2",
        user_id: "user-wife",
        display_name: "Jane Morskate",
        email: "jane@example.com",
        joined_at: "2026-11-02T00:00:00Z",
      }),
      member({
        id: "row-1",
        user_id: "user-doug",
        display_name: "Doug Morskate",
        email: "doug@example.com",
      }),
      member({ id: "row-3", user_id: "user-old", joined_at: "2026-10-01T00:00:00Z" }),
    ];
    render(<FamilySettings onBack={() => {}} />);

    expect(screen.getByText("Family Members (3)")).toBeInTheDocument();
    expect(screen.getByText(/Doug Morskate/)).toBeInTheDocument();
    expect(screen.getByText(/\(you\)/)).toBeInTheDocument();
    expect(screen.getByText("doug@example.com")).toBeInTheDocument();
    expect(screen.getByText("Jane Morskate")).toBeInTheDocument();
    expect(screen.getByText("jane@example.com")).toBeInTheDocument();
    // Row from before names were saved: generic label + joined date.
    expect(screen.getByText("Family member")).toBeInTheDocument();
    expect(screen.getByText(/Joined/)).toBeInTheDocument();
  });

  it("falls back to email when there is no display name", () => {
    state.members = [
      member({ user_id: "user-doug", email: "doug@example.com" }),
    ];
    render(<FamilySettings onBack={() => {}} />);
    expect(screen.getByText(/doug@example\.com/)).toBeInTheDocument();
  });
});
