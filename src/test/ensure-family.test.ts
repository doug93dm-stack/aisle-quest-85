import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock state is hoisted so the factory can close over it.
const state = vi.hoisted(() => ({
  // Result returned by the family_members membership lookup when the queue is empty.
  membershipResult: { data: null as any, error: null as any },
  // Queued membership results, consumed in order (for re-check scenarios).
  membershipResults: [] as any[],
  // Queued results for the families insert, consumed in order.
  familyInsertResults: [] as any[],
  // Result returned by the family_members join insert.
  joinResult: { data: null as any, error: null as any },
  counts: {
    membershipSelects: 0,
    familyInserts: 0,
    memberInserts: 0,
    familyInsertPayloads: [] as any[],
    memberInsertPayloads: [] as any[],
  },
}));

vi.mock("@/integrations/supabase/client", () => {
  const supabase = {
    from: (_table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => {
            state.counts.membershipSelects++;
            const queued = state.membershipResults.shift();
            return Promise.resolve(queued ?? state.membershipResult);
          },
        }),
      }),
      insert: (values: any) => {
        if (_table === "families") {
          state.counts.familyInserts++;
          state.counts.familyInsertPayloads.push(values);
          const result =
            state.familyInsertResults.shift() ?? { data: { id: "family-1" }, error: null };
          return { select: () => ({ single: () => Promise.resolve(result) }) };
        }
        state.counts.memberInserts++;
        state.counts.memberInsertPayloads.push(values);
        return Promise.resolve(state.joinResult);
      },
    }),
    auth: { onAuthStateChange: vi.fn(), getSession: vi.fn() },
  };
  return { supabase };
});

import { ensureFamilyForUser, shouldForceSignOut } from "@/hooks/useAuth";

beforeEach(() => {
  state.membershipResult = { data: null, error: null };
  state.membershipResults = [];
  state.familyInsertResults = [];
  state.joinResult = { data: null, error: null };
  state.counts = {
    membershipSelects: 0,
    familyInserts: 0,
    memberInserts: 0,
    familyInsertPayloads: [],
    memberInsertPayloads: [],
  };
});

describe("shouldForceSignOut", () => {
  it("forces sign-out only for a session on a fresh tab when remember-me was off", () => {
    expect(
      shouldForceSignOut({ hasSession: true, rememberMe: false, sessionMarker: false })
    ).toBe(true);
  });

  it("does not sign out when remember-me was on", () => {
    expect(
      shouldForceSignOut({ hasSession: true, rememberMe: true, sessionMarker: false })
    ).toBe(false);
  });

  it("does not sign out when this tab already had an active session", () => {
    expect(
      shouldForceSignOut({ hasSession: true, rememberMe: false, sessionMarker: true })
    ).toBe(false);
  });

  it("does not sign out when there is no session", () => {
    expect(
      shouldForceSignOut({ hasSession: false, rememberMe: false, sessionMarker: false })
    ).toBe(false);
  });
});

describe("ensureFamilyForUser", () => {
  it("creates and joins a family when the user has none", async () => {
    await ensureFamilyForUser("user-create");

    expect(state.counts.membershipSelects).toBe(1);
    expect(state.counts.familyInserts).toBe(1);
    expect(state.counts.familyInsertPayloads[0]).toEqual({ created_by: "user-create" });
    expect(state.counts.memberInserts).toBe(1);
    expect(state.counts.memberInsertPayloads[0]).toEqual({
      family_id: "family-1",
      user_id: "user-create",
    });
  });

  it("saves the member's name and email when identity is provided", async () => {
    await ensureFamilyForUser("user-named", {
      display_name: "Doug Morskate",
      email: "doug@example.com",
    });

    expect(state.counts.memberInsertPayloads[0]).toEqual({
      family_id: "family-1",
      user_id: "user-named",
      display_name: "Doug Morskate",
      email: "doug@example.com",
    });
  });

  it("does nothing when the user already has a family", async () => {
    state.membershipResult = { data: { family_id: "family-9" }, error: null };

    await ensureFamilyForUser("user-existing");

    expect(state.counts.familyInserts).toBe(0);
    expect(state.counts.memberInserts).toBe(0);
  });

  it("treats a maybeSingle multi-row error as already having a family", async () => {
    state.membershipResult = { data: null, error: { code: "PGRST116" } };

    await ensureFamilyForUser("user-multi");

    expect(state.counts.familyInserts).toBe(0);
    expect(state.counts.memberInserts).toBe(0);
  });

  it("is idempotent under concurrent double-invocation", async () => {
    await Promise.all([
      ensureFamilyForUser("user-double"),
      ensureFamilyForUser("user-double"),
    ]);

    expect(state.counts.familyInserts).toBe(1);
    expect(state.counts.memberInserts).toBe(1);
  });

  it("retries the family insert when the generated invite code collides", async () => {
    state.familyInsertResults = [
      { data: null, error: { code: "23505", message: "duplicate invite_code" } },
      { data: { id: "family-2" }, error: null },
    ];

    await ensureFamilyForUser("user-collision");

    expect(state.counts.familyInserts).toBe(2);
    expect(state.counts.memberInserts).toBe(1);
    expect(state.counts.memberInsertPayloads[0].family_id).toBe("family-2");
  });

  it("never throws and does not join when family creation fails", async () => {
    state.familyInsertResults = [{ data: null, error: { code: "42501", message: "denied" } }];

    await expect(ensureFamilyForUser("user-create-fail")).resolves.toBeUndefined();
    expect(state.counts.memberInserts).toBe(0);
  });

  it("treats an already-a-member join error as success", async () => {
    state.joinResult = { data: null, error: { code: "23505", message: "already member" } };

    await expect(ensureFamilyForUser("user-join-dup")).resolves.toBeUndefined();
    // No re-check lookup is needed for the duplicate-member case.
    expect(state.counts.membershipSelects).toBe(1);
  });

  it("accepts a membership found on re-check after a join error", async () => {
    state.joinResult = { data: null, error: { code: "42501", message: "denied" } };
    state.membershipResults = [
      { data: null, error: null },
      { data: { family_id: "family-other" }, error: null },
    ];

    await expect(ensureFamilyForUser("user-join-recheck")).resolves.toBeUndefined();
    expect(state.counts.membershipSelects).toBe(2);
  });
});
