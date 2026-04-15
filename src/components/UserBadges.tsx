import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Award, ShieldCheck, Info } from "lucide-react";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";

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
    <div className="flex flex-col items-center gap-2">
      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        Badges
      </span>
      <div className="flex gap-6">
        {badges.map((badge) => {
          const unlocked = badge.current >= badge.threshold;
          return (
            <div key={badge.id} className="flex items-start gap-1">
              {/* Badge icon */}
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
              <Popover>
                <PopoverTrigger asChild>
                  <button className="mt-1 rounded-full p-0.5 text-muted-foreground/50 hover:text-muted-foreground transition-colors">
                    <Info className="h-3.5 w-3.5" />
                  </button>
                </PopoverTrigger>
                <PopoverContent side="bottom" className="max-w-[220px] text-center p-3">
                  {unlocked ? (
                    <p className="text-xs font-medium">{badge.description} ✅</p>
                  ) : (
                    <>
                      <p className="text-xs font-medium">{badge.unlockedHint}</p>
                      <p className="text-[10px] text-muted-foreground mt-1">
                        {badge.id === "founding-architect"
                          ? "Create a store → Map aisles → Publish"
                          : "Search a published store → Tap \"This Map is Accurate\""}
                      </p>
                    </>
                  )}
                </PopoverContent>
              </Popover>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default UserBadges;
