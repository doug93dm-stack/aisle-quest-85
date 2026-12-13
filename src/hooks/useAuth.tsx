import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Session, User } from "@supabase/supabase-js";

interface AuthContextType {
  session: Session | null;
  user: User | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  loading: true,
  signOut: async () => {},
});

/**
 * Whether a restored session on a fresh tab should be signed out because
 * "Remember me" was unchecked. `rememberMe` is the stored
 * `auth_remember_me` flag (true unless it is exactly "false"), and
 * `sessionMarker` is true when this tab already had an active session
 * (sessionStorage survives same-tab navigation, but not a fresh tab).
 */
export function shouldForceSignOut({
  hasSession,
  rememberMe,
  sessionMarker,
}: {
  hasSession: boolean;
  rememberMe: boolean;
  sessionMarker: boolean;
}): boolean {
  return hasSession && !rememberMe && !sessionMarker;
}

/**
 * Name/email saved on a user's family_members row so the Family tab can
 * show who the members are. Google sign-in provides full_name; email is
 * the fallback label. Either may be null for other sign-in methods.
 */
export interface MemberIdentity {
  display_name: string | null;
  email: string | null;
}

export function memberIdentity(user: User | null | undefined): MemberIdentity {
  const meta = user?.user_metadata ?? {};
  const name =
    (typeof meta.full_name === "string" && meta.full_name.trim()) ||
    (typeof meta.name === "string" && meta.name.trim()) ||
    null;
  return { display_name: name, email: user?.email ?? null };
}

// In-flight ensure-family calls, keyed by user id. Guards against
// double-invocation (onAuthStateChange + getSession both fire on sign-in,
// and React StrictMode can double-run effects): concurrent callers for the
// same user share one promise, so at most one family is created per user
// per tab. Entries are removed once settled so a later sign-in can retry
// after a transient failure.
const ensureFamilyPromises = new Map<string, Promise<void>>();

/**
 * Ensure the user belongs to a family, creating a personal one (and joining
 * it) when they have none. This is safe to call from the client:
 * - `families` INSERT is allowed by RLS when `created_by = auth.uid()`,
 *   and `invite_code` is generated server-side by its
 *   `substr(md5(random()::text), 1, 8)` UNIQUE default.
 * - `family_members` INSERT is allowed by RLS when `user_id = auth.uid()`.
 * - A user with no membership reads zero rows from `family_members`
 *   (the SELECT policy matches nothing), so the check returns null.
 *
 * Idempotent: the membership check runs first, concurrent calls for the
 * same user are deduped via `ensureFamilyPromises`, an invite-code
 * collision (23505 on the families insert) is retried, and a
 * family_members 23505 (already a member) is treated as success. If the
 * user ends up a member of another family mid-flight, that is also
 * success. Never throws: sign-in must not fail because family setup did.
 */
export function ensureFamilyForUser(userId: string, identity?: MemberIdentity): Promise<void> {
  const existing = ensureFamilyPromises.get(userId);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const { data: membership, error: lookupError } = await supabase
        .from("family_members")
        .select("family_id")
        .eq("user_id", userId)
        .maybeSingle();
      // maybeSingle errors (PGRST116) when more than one row matches, which
      // still means the user already has a family.
      if (membership || (lookupError && lookupError.code === "PGRST116")) return;
      if (lookupError) {
        console.warn("Failed to check family membership", lookupError);
        return;
      }

      // Create the family. Retry a few times: the DB-generated invite code
      // is unique, so a collision surfaces as a 23505 error.
      let familyId: string | null = null;
      for (let attempt = 0; attempt < 3 && !familyId; attempt++) {
        const { data: newFamily, error: createError } = await supabase
          .from("families")
          .insert({ created_by: userId })
          .select("id")
          .single();
        if (!createError && newFamily) {
          familyId = newFamily.id;
        } else if (createError?.code === "23505") {
          continue;
        } else {
          console.warn("Failed to create family", createError);
          return;
        }
      }
      if (!familyId) return;

      const { error: joinError } = await supabase
        .from("family_members")
        .insert({ family_id: familyId, user_id: userId, ...(identity ?? {}) });
      if (joinError) {
        if (joinError.code === "23505") return; // already a member
        // Another tab may have created/joined a family for this user while
        // we were working; re-check before giving up.
        const { data: rechecked } = await supabase
          .from("family_members")
          .select("family_id")
          .eq("user_id", userId)
          .maybeSingle();
        if (rechecked) return;
        console.warn("Failed to join family", joinError);
      }
    } catch (err) {
      console.warn("Failed to ensure family exists", err);
    }
  })();

  ensureFamilyPromises.set(userId, promise);
  const cleanup = () => {
    if (ensureFamilyPromises.get(userId) === promise) ensureFamilyPromises.delete(userId);
  };
  promise.then(cleanup, cleanup);
  return promise;
}

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      setLoading(false);
      if ((_event === "SIGNED_IN" || _event === "INITIAL_SESSION") && session?.user) {
        // Fire-and-forget: family setup must not block sign-in.
        void ensureFamilyForUser(session.user.id, memberIdentity(session.user));
      }
    });

    supabase.auth.getSession().then(({ data: { session } }) => {
      // If "remember me" was unchecked and this is a fresh browser session, sign out.
      const remember = localStorage.getItem("auth_remember_me") !== "false";
      const sessionMarker = sessionStorage.getItem("auth_session_active");
      if (
        shouldForceSignOut({
          hasSession: !!session,
          rememberMe: remember,
          sessionMarker: !!sessionMarker,
        })
      ) {
        supabase.auth.signOut();
        setSession(null);
        setLoading(false);
        return;
      }
      sessionStorage.setItem("auth_session_active", "1");
      setSession(session);
      setLoading(false);
      if (session?.user) {
        void ensureFamilyForUser(session.user.id, memberIdentity(session.user));
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{ session, user: session?.user ?? null, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
