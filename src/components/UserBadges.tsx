import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Award, ShieldCheck, Info } from "lucide-react";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";

interface BadgeDefinition {
  id: string;
  label: string;
  description: string;
  unlockedHint: string;
  icon: React.ReactNode;
  threshold: number;
  current: number;
}

const UserBadges = () => {
  const { user } = useAuth();

  const { data: publishedCount = 0 } = useQuery({
    queryKey: ["badge-published-count", user?.id],
    queryFn: async () => {
      const { count, error } = await supabase
        .from("stores")
        .select("*", { count: "exact", head: true })
        .eq("created_by", user!.id)
        .eq("published", true);
      if (error) throw error;
      return count ?? 0;
    },
    enabled: !!user,
  });

  const { data: verificationCount = 0 } = useQuery({
    queryKey: ["badge-verification-count", user?.id],
    queryFn: async () => {
      const { count, error } = await supabase
        .from("store_verifications")
        .select("*", { count: "exact", head: true })
        .eq("user_id", user!.id);
      if (error) throw error;
      return count ?? 0;
    },
    enabled: !!user,
  });

  const badges: BadgeDefinition[] = [
    {
      id: "founding-architect",
      label: "Founding Architect",
      description: "Published 3 public store layouts",
      unlockedHint: `Publish ${Math.max(0, 3 - publishedCount)} more store${3 - publishedCount !== 1 ? "s" : ""} to unlock`,
      icon: <Award className="h-5 w-5" />,
      threshold: 3,
      current: publishedCount,
    },
    {
      id: "community-auditor",
      label: "Community Auditor",
      description: "Verified 10 different store maps",
      unlockedHint: `Verify ${Math.max(0, 10 - verificationCount)} more map${10 - verificationCount !== 1 ? "s" : ""} to unlock`,
      icon: <ShieldCheck className="h-5 w-5" />,
      threshold: 10,
      current: verificationCount,
    },
  ];

  if (!user) return null;

  return (
    <div className="flex flex-col items-center gap-3">
      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        Badges
      </span>
      <div className="flex gap-4">
        {badges.map((badge) => {
          const unlocked = badge.current >= badge.threshold;
          return (
            <Tooltip key={badge.id}>
              <TooltipTrigger asChild>
                <div className="flex flex-col items-center gap-1">
                  <div
                    className={`flex h-12 w-12 items-center justify-center rounded-full border-2 transition-all ${
                      unlocked
                        ? "border-yellow-400 bg-yellow-400/20 text-yellow-500 shadow-[0_0_12px_hsl(45,100%,50%,0.3)]"
                        : "border-muted bg-muted/30 text-muted-foreground/40"
                    }`}
                  >
                    {badge.icon}
                  </div>
                  <span
                    className={`text-[10px] font-semibold ${
                      unlocked ? "text-yellow-600 dark:text-yellow-400" : "text-muted-foreground/50"
                    }`}
                  >
                    {badge.label}
                  </span>
                </div>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="max-w-[200px] text-center">
                {unlocked ? (
                  <p className="text-xs font-medium">{badge.description} ✅</p>
                ) : (
                  <p className="text-xs">{badge.unlockedHint}</p>
                )}
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>

      {/* How-to prompts for locked badges */}
      <div className="flex flex-col gap-1.5 w-full max-w-xs">
        {publishedCount < 3 && (
          <div className="rounded-lg border border-dashed border-muted-foreground/20 bg-muted/20 px-3 py-2 text-center">
            <p className="text-[11px] font-medium text-muted-foreground">
              🏗️ Earn <span className="text-yellow-600 dark:text-yellow-400 font-bold">Founding Architect</span>
            </p>
            <p className="text-[10px] text-muted-foreground/70 mt-0.5">
              Create a store → Map the aisles → Hit "Publish" to share it. Do this 3 times!
            </p>
          </div>
        )}
        {verificationCount < 10 && (
          <div className="rounded-lg border border-dashed border-muted-foreground/20 bg-muted/20 px-3 py-2 text-center">
            <p className="text-[11px] font-medium text-muted-foreground">
              🛡️ Earn <span className="text-yellow-600 dark:text-yellow-400 font-bold">Community Auditor</span>
            </p>
            <p className="text-[10px] text-muted-foreground/70 mt-0.5">
              Search for a published store → Open its map → Tap "This Map is Accurate" to verify. Verify 10 maps!
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default UserBadges;
