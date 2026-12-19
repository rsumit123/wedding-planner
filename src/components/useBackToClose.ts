import { useCallback, useEffect, useRef } from "react";

/**
 * Lets the phone's Back button close overlays (sheets, photo viewer), including
 * stacked ones (a receipt opened from inside a vendor sheet). Each open overlay
 * owns one history entry tagged with its depth; Back closes everything above the
 * depth we land on. StrictMode remounts reuse the existing entry.
 */
type Entry = { depth: number; close: () => void };
const stack: Entry[] = [];
let listening = false;

function onPop() {
  const depth = (window.history.state?.overlayDepth as number | undefined) ?? 0;
  for (const entry of [...stack].reverse()) if (entry.depth > depth) entry.close();
}

export function useBackToClose(onClose: () => void) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const depthRef = useRef(0);

  useEffect(() => {
    if (!listening) { window.addEventListener("popstate", onPop); listening = true; }
    const depth = stack.length + 1;
    depthRef.current = depth;
    if (window.history.state?.overlayDepth !== depth) window.history.pushState({ ...window.history.state, overlayDepth: depth }, "");
    const entry: Entry = { depth, close: () => closeRef.current() };
    stack.push(entry);
    return () => { const i = stack.indexOf(entry); if (i >= 0) stack.splice(i, 1); };
  }, []);

  /** Close deliberately (✕, Escape, after saving): pops our history entry, which triggers onClose. */
  return useCallback(() => {
    if (window.history.state?.overlayDepth === depthRef.current) window.history.back();
    else closeRef.current();
  }, []);
}
