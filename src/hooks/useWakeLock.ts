import { useCallback, useEffect, useRef, useState } from "react";

/** Minimal shape of a WakeLockSentinel — enough to release it and watch for release. */
interface WakeLockSentinelLike {
  release: () => Promise<void>;
  addEventListener?: (type: "release", listener: () => void) => void;
  removeEventListener?: (type: "release", listener: () => void) => void;
}

/**
 * Keep the screen awake while `active` is true.
 *
 * Wake locks must be requested from a user gesture and the request can fail
 * (e.g. NotAllowedError), so a failure never throws and never blocks: the
 * hook reports `held: false` and retries on the next user interaction
 * (pointerdown) and when the tab becomes visible again. The OS releases
 * wake locks when the tab is hidden, so the lock is re-requested on
 * `visibilitychange` while still active and not held.
 */
export function useWakeLock(active: boolean): {
  supported: boolean;
  held: boolean;
} {
  const [supported] = useState<boolean>(() => {
    try {
      return typeof navigator !== "undefined" && "wakeLock" in navigator;
    } catch {
      return false;
    }
  });
  const [held, setHeld] = useState(false);

  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const heldRef = useRef(held);
  heldRef.current = held;
  const requestInFlightRef = useRef(false);
  const requestLockRef = useRef<() => Promise<void>>(async () => {});

  const releaseLock = useCallback(async () => {
    const sentinel = sentinelRef.current;
    sentinelRef.current = null;
    if (sentinel) {
      try {
        await sentinel.release();
      } catch {
        // Releasing a stale sentinel is not an error worth surfacing.
      }
    }
    setHeld(false);
    heldRef.current = false;
  }, []);

  const requestLock = useCallback(async (): Promise<void> => {
    if (!supported) return;
    if (!activeRef.current) return;
    if (sentinelRef.current || requestInFlightRef.current) return;
    if (typeof navigator === "undefined" || !navigator.wakeLock) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      return;
    }

    requestInFlightRef.current = true;
    try {
      const sentinel = (await navigator.wakeLock.request(
        "screen",
      )) as unknown as WakeLockSentinelLike;
      // `active` may have flipped while the request was in flight.
      if (!activeRef.current) {
        try {
          await sentinel.release();
        } catch {
          // Ignore — we are shutting down anyway.
        }
        return;
      }
      sentinelRef.current = sentinel;
      setHeld(true);
      heldRef.current = true;
      // The OS can release the sentinel (e.g. when the tab is hidden);
      // clear the held state so the visibilitychange handler re-requests.
      sentinel.addEventListener?.("release", () => {
        if (sentinelRef.current === sentinel) {
          sentinelRef.current = null;
          setHeld(false);
          heldRef.current = false;
        }
      });
    } catch {
      setHeld(false);
      heldRef.current = false;
      // Wake locks must come from a user gesture, so retry on the next
      // interaction instead of failing loudly.
      if (typeof document !== "undefined") {
        document.addEventListener(
          "pointerdown",
          () => {
            void requestLockRef.current();
          },
          { once: true },
        );
      }
    } finally {
      requestInFlightRef.current = false;
    }
  }, [supported]);

  useEffect(() => {
    requestLockRef.current = requestLock;
  }, [requestLock]);

  // Request on activation; release on deactivation and on unmount.
  useEffect(() => {
    if (!active) {
      void releaseLock();
      return;
    }
    void requestLock();
    return () => {
      void releaseLock();
    };
  }, [active, requestLock, releaseLock]);

  // The OS releases wake locks when the tab is hidden; re-request when
  // the tab becomes visible again while still active and not held.
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVisibilityChange = () => {
      if (
        document.visibilityState === "visible" &&
        activeRef.current &&
        !heldRef.current
      ) {
        void requestLockRef.current();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  return { supported, held };
}
