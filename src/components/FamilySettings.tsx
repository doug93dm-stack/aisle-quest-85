import { useState } from "react";
import { useFamily } from "@/hooks/useFamily";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Users, Copy, LogIn, Plus, LogOut, ArrowLeft } from "lucide-react";
import { toast } from "sonner";

interface FamilySettingsProps {
  onBack: () => void;
}

const FamilySettings = ({ onBack }: FamilySettingsProps) => {
  const { user } = useAuth();
  const { familyId, family, members, membershipLoading, createFamily, joinFamily, leaveFamily } = useFamily();
  const [inviteCode, setInviteCode] = useState("");
  const [joining, setJoining] = useState(false);

  const handleCopyCode = () => {
    if (family?.invite_code) {
      navigator.clipboard.writeText(family.invite_code);
      toast.success("Invite code copied!");
    }
  };

  const handleJoin = async () => {
    if (!inviteCode.trim()) return;
    setJoining(true);
    await joinFamily(inviteCode);
    setInviteCode("");
    setJoining(false);
  };

  if (membershipLoading) {
    return <div className="text-center text-muted-foreground py-8">Loading...</div>;
  }

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors" aria-label="Back to list">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to list
      </button>
      <h2 className="sr-only">Family sharing settings</h2>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            Family Sharing
          </CardTitle>
          <CardDescription>
            Share your shopping list with family members in real-time.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {familyId && family ? (
            <>
              {/* Invite Code */}
              <div className="rounded-lg border bg-secondary/50 p-4">
                <p className="text-xs font-medium text-muted-foreground mb-1">Your Invite Code</p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 rounded bg-background px-3 py-2 text-lg font-mono font-bold tracking-widest text-foreground">
                    {family.invite_code}
                  </code>
                  <Button variant="outline" size="icon" onClick={handleCopyCode} aria-label="Copy invite code">
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground mt-2">
                  Share this code with family members so they can join your list.
                </p>
              </div>

              {/* Members list */}
              <div className="rounded-lg border p-3">
                <p className="text-sm font-medium text-foreground">
                  Family Members ({members.length})
                </p>
                <ul className="mt-2 space-y-2">
                  {[...members]
                    .sort((a, b) => {
                      // You first, then oldest member first.
                      if (a.user_id === user?.id) return -1;
                      if (b.user_id === user?.id) return 1;
                      return a.joined_at.localeCompare(b.joined_at);
                    })
                    .map((member) => {
                      const isYou = member.user_id === user?.id;
                      const label =
                        member.display_name || member.email || "Family member";
                      const detail = member.display_name
                        ? member.email
                        : member.email
                          ? null
                          : `Joined ${new Date(member.joined_at).toLocaleDateString("en-AU")}`;
                      return (
                        <li key={member.id} className="flex items-center gap-3">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                            {label.charAt(0).toUpperCase()}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-sm text-foreground">
                              {label}
                              {isYou && (
                                <span className="text-muted-foreground"> (you)</span>
                              )}
                            </span>
                            {detail && (
                              <span className="block truncate text-xs text-muted-foreground">
                                {detail}
                              </span>
                            )}
                          </span>
                        </li>
                      );
                    })}
                </ul>
              </div>

              {/* Leave */}
              <Button variant="outline" className="w-full text-destructive hover:text-destructive" onClick={leaveFamily}>
                <LogOut className="h-4 w-4 mr-2" /> Leave Family
              </Button>
            </>
          ) : (
            <>
              {/* Create Family */}
              <Button className="w-full" onClick={createFamily}>
                <Plus className="h-4 w-4 mr-2" /> Create a Family
              </Button>

              <div className="flex items-center gap-3">
                <div className="flex-1 bg-border h-px" />
                <span className="text-xs text-muted-foreground">OR</span>
                <div className="flex-1 bg-border h-px" />
              </div>

              {/* Join Family */}
              <div>
                <p className="text-sm font-medium text-foreground mb-2">Join an existing family</p>
                <div className="flex gap-2">
                  <Input
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    placeholder="Enter invite code"
                    className="flex-1 font-mono"
                  />
                  <Button onClick={handleJoin} disabled={joining || !inviteCode.trim()}>
                    <LogIn className="h-4 w-4 mr-2" /> Join
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default FamilySettings;
