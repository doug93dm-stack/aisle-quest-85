import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor, fireEvent, act } from "@testing-library/react";
import type { RenderHookResult } from "@testing-library/react";
import { useWakeLock } from "@/hooks/useWakeLock";

function setVisibilityState(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    value: state,
    configurable: true,
  });
}

function installWakeLockMock() {
  const release = vi.fn().mockResolvedValue(undefined);
  const sentinel = {
    release,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  const request = vi.fn().mockResolvedValue(sentinel);
  Object.defineProperty(navigator, "wakeLock", {
    value: { request },
    configurable: true,
  });
  return { request, release, sentinel };
}

describe("useWakeLock", () => {
  let wakeLock: ReturnType<typeof installWakeLockMock>;

  beforeEach(() => {
    wakeLock = installWakeLockMock();
  });

  afterEach(() => {
    delete (navigator as unknown as Record<string, unknown>).wakeLock;
    // Restore jsdom's default visibility state.
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
    vi.restoreAllMocks();
  });

  it("requests the lock when active and reports supported + held", async () => {
    const { result } = renderHook(() => useWakeLock(true));

    expect(result.current.supported).toBe(true);
    await waitFor(() => expect(wakeLock.request).toHaveBeenCalledWith("screen"));
    await waitFor(() => expect(result.current.held).toBe(true));
  });

  it("does not request the lock when inactive", () => {
    const { result } = renderHook(() => useWakeLock(false));

    expect(result.current.supported).toBe(true);
    expect(result.current.held).toBe(false);
    expect(wakeLock.request).not.toHaveBeenCalled();
  });

  it("releases the lock on unmount", async () => {
    const { result, unmount } = renderHook(() => useWakeLock(true));
    await waitFor(() => expect(result.current.held).toBe(true));

    unmount();

    expect(wakeLock.release).toHaveBeenCalledTimes(1);
  });

  it("releases the lock when active flips to false", async () => {
    const { result, rerender } = renderHook(
      ({ active }: { active: boolean }) => useWakeLock(active),
      { initialProps: { active: true } },
    );
    await waitFor(() => expect(result.current.held).toBe(true));

    rerender({ active: false });

    await waitFor(() => expect(result.current.held).toBe(false));
    expect(wakeLock.release).toHaveBeenCalledTimes(1);
  });

  it("re-requests the lock on visibilitychange after the tab becomes visible again", async () => {
    const { result } = renderHook(() => useWakeLock(true));
    await waitFor(() => expect(result.current.held).toBe(true));

    // Simulate the OS releasing the lock while the tab is hidden.
    const releaseListener = wakeLock.sentinel.addEventListener.mock.calls.find(
      ([type]) => type === "release",
    )?.[1] as (() => void) | undefined;
    expect(releaseListener).toBeDefined();

    setVisibilityState("hidden");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    // Still hidden: no re-request.
    expect(wakeLock.request).toHaveBeenCalledTimes(1);

    act(() => {
      releaseListener!();
    });
    await waitFor(() => expect(result.current.held).toBe(false));

    setVisibilityState("visible");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    await waitFor(() => expect(wakeLock.request).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.held).toBe(true));
  });

  it("returns supported=false and never calls request when navigator.wakeLock is undefined", () => {
    delete (navigator as unknown as Record<string, unknown>).wakeLock;

    const { result } = renderHook(() => useWakeLock(true));

    expect(result.current.supported).toBe(false);
    expect(result.current.held).toBe(false);
    expect(wakeLock.request).not.toHaveBeenCalled();
  });

  it("never throws when request() rejects, and retries on the next pointerdown", async () => {
    wakeLock.request.mockRejectedValueOnce(
      new DOMException("Wake lock request denied", "NotAllowedError"),
    );
    // Subsequent requests succeed so the retry can be observed.
    wakeLock.request.mockResolvedValueOnce(wakeLock.sentinel);

    let hook: RenderHookResult<{ supported: boolean; held: boolean }, unknown>;
    expect(() => {
      hook = renderHook(() => useWakeLock(true));
    }).not.toThrow();

    await waitFor(() => expect(wakeLock.request).toHaveBeenCalledTimes(1));
    expect(hook!.result.current.supported).toBe(true);
    expect(hook!.result.current.held).toBe(false);

    // The next user interaction retries the request.
    fireEvent(document, new Event("pointerdown"));
    await waitFor(() => expect(wakeLock.request).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(hook!.result.current.held).toBe(true));
  });
});
