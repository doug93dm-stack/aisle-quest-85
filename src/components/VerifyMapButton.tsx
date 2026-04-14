import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

interface VerifyMapButtonProps {
  storeId: string;
}

const VerifyMapButton = ({ storeId }: VerifyMapButtonProps) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);

  const { data: alreadyVerified } = useQuery({
    queryKey: ["store-verification", storeId, user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("store_verifications")
        .select("id")
        .eq("store_id", storeId)
        .eq("user_id", user!.id)
        .maybeSingle();
      if (error) throw error;
      return !!data;
    },
    enabled: !!user,
  });

  const { data: verifyCount = 0 } = useQuery({
    queryKey: ["store-verify-count", storeId],
    queryFn: async () => {
      const { count, error } = await supabase
        .from("store_verifications")
        .select("*", { count: "exact", head: true })
        .eq("store_id", storeId);
      if (error) throw error;
      return count ?? 0;
    },
  });

  if (!user) return null;

  const handleVerify = async () => {
    setSaving(true);
    const { error } = await supabase.from("store_verifications").insert({
      user_id: user.id,
      store_id: storeId,
    });
    setSaving(false);

    if (error) {
      if (error.code === "23505") toast.info("You've already verified this map");
      else toast.error("Couldn't verify — you may own this store");
      return;
    }

    await queryClient.invalidateQueries({ queryKey: ["store-verification", storeId, user.id] });
    await queryClient.invalidateQueries({ queryKey: ["store-verify-count", storeId] });
    await queryClient.invalidateQueries({ queryKey: ["badge-verification-count", user.id] });
    toast.success("Thanks! You confirmed this map is accurate.");
  };

  if (alreadyVerified) {
    return (
      <div className="flex items-center gap-1.5 rounded-full bg-green-500/10 px-3 py-1.5 text-xs font-medium text-green-600 dark:text-green-400">
        <ShieldCheck className="h-3.5 w-3.5" />
        Verified by you{verifyCount > 1 ? ` & ${verifyCount - 1} other${verifyCount - 1 !== 1 ? "s" : ""}` : ""}
      </div>
    );
  }

  return (
    <Button
      variant="outline"
      size="sm"
      className="gap-1.5 text-xs"
      onClick={handleVerify}
      disabled={saving}
    >
      <ShieldCheck className="h-3.5 w-3.5" />
      {saving ? "Verifying..." : "This Map is Accurate"}
      {verifyCount > 0 && (
        <span className="ml-1 rounded-full bg-green-500/15 px-1.5 py-0.5 text-[10px] font-bold text-green-600 dark:text-green-400">
          {verifyCount}
        </span>
      )}
    </Button>
  );
};

export default VerifyMapButton;
