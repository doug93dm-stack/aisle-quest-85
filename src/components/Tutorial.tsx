import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ShoppingCart, Search, Map, Users, Sparkles, ListPlus, Award } from "lucide-react";

const STORAGE_KEY = "shopmap_tutorial_seen_v1";

const steps = [
  {
    icon: Sparkles,
    title: "Welcome to ShopMap",
    body: "A quick 60-second tour of how to shop smarter. You can replay this any time from the help button in the header.",
  },
  {
    icon: Search,
    title: "1. Pick your store",
    body: "Search for your local supermarket or use 'Use my current location' to find the 5 closest stores. Can't find yours? Add it in seconds.",
  },
  {
    icon: ListPlus,
    title: "2. Build your list",
    body: "Type items one at a time, or use the bulk-import button to paste an entire list. We'll auto-assign each item to the right aisle.",
  },
  {
    icon: ShoppingCart,
    title: "3. Shop in aisle order",
    body: "Your list is automatically sorted by aisle number so you walk the store once — no backtracking.",
  },
  {
    icon: Map,
    title: "4. See the store map",
    body: "Switch to the Map tab to view a 2D layout of the store. Aisles with items light up so you know exactly where to go.",
  },
  {
    icon: Users,
    title: "5. Share with family",
    body: "Open the Family tab to create a household. Share the invite code with your partner and your lists sync in real time.",
  },
  {
    icon: Award,
    title: "6. Earn badges",
    body: "Map a store, verify layouts, and help the community. You'll unlock badges shown at the top of the app.",
  },
];

interface TutorialProps {
  open: boolean;
  onClose: () => void;
}

const Tutorial = ({ open, onClose }: TutorialProps) => {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (open) setStep(0);
  }, [open]);

  const finish = () => {
    localStorage.setItem(STORAGE_KEY, "1");
    onClose();
  };

  const current = steps[step];
  const Icon = current.icon;
  const isLast = step === steps.length - 1;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && finish()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-primary/10">
            <Icon className="h-7 w-7 text-primary" />
          </div>
          <DialogTitle className="text-center">{current.title}</DialogTitle>
          <DialogDescription className="text-center pt-2">{current.body}</DialogDescription>
        </DialogHeader>

        <div className="flex justify-center gap-1.5 py-2">
          {steps.map((_, i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full transition-all ${
                i === step ? "w-6 bg-primary" : "w-1.5 bg-muted"
              }`}
            />
          ))}
        </div>

        <DialogFooter className="flex-row justify-between sm:justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={finish}>
            Skip
          </Button>
          <div className="flex gap-2">
            {step > 0 && (
              <Button variant="outline" size="sm" onClick={() => setStep(step - 1)}>
                Back
              </Button>
            )}
            <Button size="sm" onClick={() => (isLast ? finish() : setStep(step + 1))}>
              {isLast ? "Get started" : "Next"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export const useTutorial = () => {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!localStorage.getItem(STORAGE_KEY)) {
      const t = setTimeout(() => setOpen(true), 600);
      return () => clearTimeout(t);
    }
  }, []);
  return { open, setOpen };
};

export default Tutorial;
