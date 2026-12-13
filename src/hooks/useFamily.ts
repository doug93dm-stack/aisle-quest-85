import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, ensureFamilyForUser, memberIdentity } from "@/hooks/useAuth";
import { toast } from "sonner";

export const useFamily = () => {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const { data: membership, isLoading: membershipLoading } = useQuery({
    queryKey: ["family-membership", user?.id],
    queryFn: async () => {
      if (!user) return null;
      const { data, error } = await supabase
        .from("family_members")
        .select("*, families(*)")
        .eq("user_id", user.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!user,
  });

  const familyId = membership?.family_id ?? null;
  const family = membership?.families ?? null;

  // Self-heal: if the signed-in user has no family, ensure one exists.
  // The sign-in flow (useAuth) already triggers this, but the membership
  // query can win the race and render before it finishes; this covers that
  // gap and refetches the membership once setup completes. Attempted once
  // per user per mount (tracked in a ref) so a failed setup cannot loop:
  // the user can still create a family manually from FamilySettings.
  const ensureAttemptedRef = useRef(new Set<string>());
  useEffect(() => {
    if (!user || membershipLoading || membership !== null) return;
    if (ensureAttemptedRef.current.has(user.id)) return;
    ensureAttemptedRef.current.add(user.id);
    void ensureFamilyForUser(user.id, memberIdentity(user)).then(() => {
      void queryClient.invalidateQueries({ queryKey: ["family-membership"] });
    });
  }, [user, membership, membershipLoading, queryClient]);

  // Backfill: membership rows created before names were saved have no
  // display_name/email. Fill in our own row from the signed-in account
  // so the Family tab can show who we are. Runs once per user per mount;
  // other members' rows fill in when they next open the app.
  const backfillAttemptedRef = useRef(new Set<string>());
  useEffect(() => {
    if (!user || !membership) return;
    if (membership.display_name && membership.email) return;
    if (backfillAttemptedRef.current.has(user.id)) return;
    const identity = memberIdentity(user);
    if (!identity.display_name && !identity.email) return;
    backfillAttemptedRef.current.add(user.id);
    void supabase
      .from("family_members")
      .update({
        display_name: membership.display_name ?? identity.display_name,
        email: membership.email ?? identity.email,
      })
      .eq("user_id", user.id)
      .eq("family_id", membership.family_id)
      .then(({ error }) => {
        if (error) {
          console.warn("Failed to save member name", error);
          return;
        }
        void queryClient.invalidateQueries({ queryKey: ["family-membership"] });
        void queryClient.invalidateQueries({ queryKey: ["family-members"] });
      });
  }, [user, membership, queryClient]);

  const { data: members } = useQuery({
    queryKey: ["family-members", familyId],
    queryFn: async () => {
      if (!familyId) return [];
      const { data, error } = await supabase
        .from("family_members")
        .select("*")
        .eq("family_id", familyId);
      if (error) throw error;
      return data;
    },
    enabled: !!familyId,
  });

  const createFamily = async () => {
    if (!user) return;
    const { data: newFamily, error: createError } = await supabase
      .from("families")
      .insert({ created_by: user.id })
      .select()
      .single();
    if (createError || !newFamily) {
      toast.error("Failed to create family");
      return;
    }
    const { error: joinError } = await supabase
      .from("family_members")
      .insert({ family_id: newFamily.id, user_id: user.id, ...memberIdentity(user) });
    if (joinError) {
      toast.error("Failed to join family");
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["family-membership"] });
    toast.success("Family created!");
  };

  const joinFamily = async (inviteCode: string) => {
    if (!user) return;
    // Look up family by invite code - we need to search without RLS restriction
    // Since the user isn't a member yet, we use a direct match approach
    const { data: foundFamily, error: lookupError } = await supabase
      .from("families")
      .select("id")
      .eq("invite_code", inviteCode.trim().toLowerCase())
      .maybeSingle();
    if (lookupError || !foundFamily) {
      toast.error("Invalid invite code");
      return;
    }
    const { error: joinError } = await supabase
      .from("family_members")
      .insert({ family_id: foundFamily.id, user_id: user.id, ...memberIdentity(user) });
    if (joinError) {
      if (joinError.code === "23505") {
        toast.error("You're already in this family");
      } else {
        toast.error("Failed to join family");
      }
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["family-membership"] });
    toast.success("Joined family successfully!");
  };

  const leaveFamily = async () => {
    if (!user || !familyId) return;
    const { error } = await supabase
      .from("family_members")
      .delete()
      .eq("user_id", user.id)
      .eq("family_id", familyId);
    if (error) {
      toast.error("Failed to leave family");
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["family-membership"] });
    toast.success("Left family");
  };

  return {
    familyId,
    family,
    members: members ?? [],
    membershipLoading,
    createFamily,
    joinFamily,
    leaveFamily,
  };
};
