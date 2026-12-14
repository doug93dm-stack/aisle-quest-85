import { useState, useEffect } from "react";
import { RefreshCw } from "lucide-react";

const SwUpdateBanner = () => {
  const [showBanner, setShowBanner] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const cleanupFns: Array<() => void> = [];

    const onControllerChange = () => {
      window.location.reload();
    };

    const checkWaiting = (reg: ServiceWorkerRegistration) => {
      if (reg.waiting) {
        setWaitingWorker(reg.waiting);
        setShowBanner(true);
      }
    };

    navigator.serviceWorker.ready.then((reg) => {
      checkWaiting(reg);

      // Browsers only check for a new service worker on navigation,
      // and an installed PWA can sit open for days — poll hourly and
      // whenever the app comes back to the foreground so updates
      // actually land instead of serving a stale bundle.
      const checkForUpdate = () => {
        reg.update().catch(() => {});
      };
      checkForUpdate();
      const interval = window.setInterval(checkForUpdate, 60 * 60 * 1000);
      const onVisible = () => {
        if (document.visibilityState === "visible") checkForUpdate();
      };
      document.addEventListener("visibilitychange", onVisible);
      cleanupFns.push(() => {
        window.clearInterval(interval);
        document.removeEventListener("visibilitychange", onVisible);
      });

      reg.addEventListener("updatefound", () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener("statechange", () => {
          if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
            setWaitingWorker(newWorker);
            setShowBanner(true);
          }
        });
      });
    });

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      cleanupFns.forEach((fn) => fn());
    };
  }, []);

  const handleUpdate = () => {
    if (waitingWorker) {
      waitingWorker.postMessage({ type: "SKIP_WAITING" });
    }
    // Fallback in case controllerchange doesn't fire fast enough
    setTimeout(() => (window.location as any).reload(true), 1200);
  };

  if (!showBanner) return null;

  return (
    <div className="fixed top-0 left-0 right-0 z-[100] flex items-center justify-center bg-primary px-4 py-2 text-primary-foreground text-sm animate-in slide-in-from-top-2 duration-300">
      <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
      <span className="font-medium">A fresh update is ready!</span>
      <button
        onClick={handleUpdate}
        className="ml-2 underline underline-offset-2 font-semibold hover:opacity-80 transition-opacity"
      >
        Tap to refresh
      </button>
    </div>
  );
};

export default SwUpdateBanner;
