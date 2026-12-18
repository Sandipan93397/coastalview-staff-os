/**
 * Starts a polling timer that skips ticks while the browser tab/app is hidden
 * and triggers an immediate catch-up fetch when the user returns to the tab.
 */
export function startVisibilityPoll(
  task: () => unknown,
  intervalMs: number,
  options?: { runImmediately?: boolean }
): () => void {
  const runIfVisible = () => {
    if (typeof document !== "undefined" && document.hidden) return;
    void task();
  };

  if (options?.runImmediately !== false) {
    runIfVisible();
  }

  const timer = setInterval(runIfVisible, intervalMs);
  const handleVisibilityChange = () => {
    if (typeof document !== "undefined" && !document.hidden) {
      void task();
    }
  };
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }

  return () => {
    clearInterval(timer);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }
  };
}
