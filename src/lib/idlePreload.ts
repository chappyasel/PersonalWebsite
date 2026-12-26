type IdleHost = {
  readyState: DocumentReadyState;
  addLoadListener: (listener: () => void) => void;
  removeLoadListener: (listener: () => void) => void;
  requestIdleCallback?: (
    callback: IdleRequestCallback,
    options?: IdleRequestOptions,
  ) => number;
  cancelIdleCallback?: (id: number) => void;
  setTimeout: (callback: () => void, delay: number) => number;
  clearTimeout: (id: number) => void;
};

function browserIdleHost(): IdleHost {
  return {
    readyState: document.readyState,
    addLoadListener: (listener) =>
      window.addEventListener("load", listener, { once: true }),
    removeLoadListener: (listener) =>
      window.removeEventListener("load", listener),
    requestIdleCallback:
      "requestIdleCallback" in window
        ? window.requestIdleCallback.bind(window)
        : undefined,
    cancelIdleCallback:
      "cancelIdleCallback" in window
        ? window.cancelIdleCallback.bind(window)
        : undefined,
    setTimeout: (callback, delay) => window.setTimeout(callback, delay),
    clearTimeout: (id) => window.clearTimeout(id),
  };
}

/** Runs `preload` once the page has loaded and gone idle. Returns a cancel. */
export function scheduleIdlePreload(
  preload: () => void,
  host = browserIdleHost(),
) {
  let idleId: number | undefined;
  let timeoutId: number | undefined;

  const schedule = () => {
    if (host.requestIdleCallback) {
      idleId = host.requestIdleCallback(() => preload(), { timeout: 3_000 });
    } else {
      timeoutId = host.setTimeout(preload, 2_000);
    }
  };

  if (host.readyState === "complete") schedule();
  else host.addLoadListener(schedule);

  return () => {
    host.removeLoadListener(schedule);
    if (idleId !== undefined) host.cancelIdleCallback?.(idleId);
    if (timeoutId !== undefined) host.clearTimeout(timeoutId);
  };
}
