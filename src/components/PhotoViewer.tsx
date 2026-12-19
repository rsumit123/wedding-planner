import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Share2, Trash2, X } from "lucide-react";

/** `src` is what the viewer shows (a phone-sized preview), `original` the full file, `placeholder` a small thumb shown while loading. */
export type ViewerPhoto = { id: number; src: string; filename: string; original?: string; placeholder?: string };

type Props = {
  photos: ViewerPhoto[];
  startIndex: number;
  title?: string;
  caption?: string;
  onClose: () => void;
  /** Called after the user confirms; the parent removes it and refreshes `photos`. */
  onDelete?: (photo: ViewerPhoto) => Promise<void> | void;
};

const ZOOM = 2.5;

/**
 * Full-screen photo/receipt viewer. Phase-1 "simple zoom": double-tap (or the
 * zoom button) toggles 1× / 2.5× at the tapped spot, then drag to pan with
 * native scrolling. "Open original" hands off to the browser for pinch-zoom.
 */
export function PhotoViewer({ photos, startIndex, title, caption, onClose, onDelete }: Props) {
  const [index, setIndex] = useState(() => Math.min(Math.max(0, startIndex), Math.max(0, photos.length - 1)));
  const [zoomed, setZoomed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState<Record<number, boolean>>({});
  const stage = useRef<HTMLDivElement>(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null);
  const lastToggle = useRef(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const photo = photos[index];

  // The phone's Back button closes the viewer: hold one history entry while open.
  // Only a deliberate close pops it (StrictMode remounts must not touch history).
  useEffect(() => {
    if (!window.history.state?.photoViewer) window.history.pushState({ photoViewer: true }, "");
    const onPop = () => { if (!window.history.state?.photoViewer) onCloseRef.current(); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const close = useCallback(() => {
    if (window.history.state?.photoViewer) window.history.back(); // popstate -> onClose
    else onCloseRef.current();
  }, []);

  const go = useCallback((delta: number) => {
    if (photos.length < 2) return;
    setZoomed(false);
    setIndex((i) => (i + delta + photos.length) % photos.length);
  }, [photos.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; };
  }, [close, go]);

  // If the list shrinks (after a delete), keep the index valid; close when empty.
  useEffect(() => {
    if (!photos.length) close();
    else if (index > photos.length - 1) setIndex(photos.length - 1);
  }, [photos.length, index, close]);

  const toggleZoom = (clientX?: number, clientY?: number) => {
    // Touch browsers may fire both our double-tap and a native dblclick; take the first.
    if (Date.now() - lastToggle.current < 400) return;
    lastToggle.current = Date.now();
    const el = stage.current;
    if (!el) { setZoomed((z) => !z); return; }
    if (zoomed) { setZoomed(false); return; }
    const rect = el.getBoundingClientRect();
    const fx = clientX === undefined ? 0.5 : (clientX - rect.left) / rect.width;
    const fy = clientY === undefined ? 0.5 : (clientY - rect.top) / rect.height;
    setZoomed(true);
    requestAnimationFrame(() => {
      el.scrollLeft = fx * el.scrollWidth - rect.width / 2;
      el.scrollTop = fy * el.scrollHeight - rect.height / 2;
    });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const start = swipe.current; swipe.current = null;
    const dx = start ? e.clientX - start.x : 0; const dy = start ? e.clientY - start.y : 0;
    if (!zoomed && start && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) { go(dx < 0 ? 1 : -1); return; }
    if (!zoomed && start && dy > 110 && Math.abs(dy) > Math.abs(dx) * 1.4) { close(); return; }
    if (e.pointerType === "mouse" || Math.abs(dx) > 10 || Math.abs(dy) > 10) { lastTap.current = null; return; }
    const now = Date.now(); const prev = lastTap.current;
    if (prev && now - prev.t < 320 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 30) {
      lastTap.current = null; toggleZoom(e.clientX, e.clientY);
    } else lastTap.current = { t: now, x: e.clientX, y: e.clientY };
  };

  const share = async () => {
    if (!photo) return;
    try {
      const blob = await fetch(photo.original ?? photo.src, { credentials: "include" }).then((r) => { if (!r.ok) throw new Error(); return r.blob(); });
      const file = new File([blob], photo.filename, { type: blob.type || "image/jpeg" });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.share && nav.canShare?.({ files: [file] })) { await nav.share({ files: [file], title: title ?? photo.filename }); return; }
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement("a"), { href: url, download: photo.filename });
      document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      if ((err as DOMException)?.name !== "AbortError") window.open(photo.original ?? photo.src, "_blank", "noopener");
    }
  };

  const remove = async () => {
    if (!photo || !onDelete) return;
    if (!window.confirm(`Delete ${photo.filename}? This can't be undone.`)) return;
    setBusy(true);
    try { await onDelete(photo); setZoomed(false); } finally { setBusy(false); }
  };

  if (!photo) return null;
  return (
    <div className="pv" role="dialog" aria-modal="true" aria-label={title ? `${title} photos` : "Photo viewer"}>
      <header className="pv-bar">
        <button type="button" className="pv-icon" onClick={close} aria-label="Close photo"><X size={22} /></button>
        <div className="pv-title">
          <strong>{title ?? photo.filename}</strong>
          <small>{[caption, photos.length > 1 ? `${index + 1} / ${photos.length}` : ""].filter(Boolean).join(" · ")}</small>
        </div>
        <button type="button" className="pv-icon" onClick={share} aria-label="Share or download photo"><Share2 size={20} /></button>
        <a className="pv-icon" href={photo.original ?? photo.src} target="_blank" rel="noreferrer" aria-label="Open original photo"><ExternalLink size={20} /></a>
        {onDelete && (
          <button type="button" className="pv-icon pv-danger" onClick={remove} disabled={busy} aria-label="Delete photo"><Trash2 size={20} /></button>
        )}
      </header>
      <div
        ref={stage}
        className={zoomed ? "pv-stage is-zoomed" : "pv-stage"}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { swipe.current = null; }}
        onDoubleClick={(e) => toggleZoom(e.clientX, e.clientY)}
      >
        {!loaded[photo.id] && photo.placeholder && <img className="pv-placeholder" src={photo.placeholder} alt="" aria-hidden="true" />}
        {!loaded[photo.id] && <span className="pv-loading" role="status">Loading…</span>}
        <img
          key={photo.id}
          src={photo.src}
          alt={photo.filename}
          draggable={false}
          className={loaded[photo.id] ? undefined : "pv-pending"}
          onLoad={() => setLoaded((l) => ({ ...l, [photo.id]: true }))}
          onError={() => setLoaded((l) => ({ ...l, [photo.id]: true }))}
          style={zoomed ? { width: `${ZOOM * 100}%` } : undefined}
        />
      </div>
      <footer className="pv-foot">
        {photos.length > 1 ? (
          <>
            <button type="button" className="pv-icon" onClick={() => go(-1)} aria-label="Previous photo"><ChevronLeft size={24} /></button>
            <span>{zoomed ? "Drag to look around · double-tap to zoom out" : "Double-tap to zoom · swipe for next"}</span>
            <button type="button" className="pv-icon" onClick={() => go(1)} aria-label="Next photo"><ChevronRight size={24} /></button>
          </>
        ) : (
          <span>{zoomed ? "Drag to look around · double-tap to zoom out" : "Double-tap to zoom in"}</span>
        )}
      </footer>
    </div>
  );
}
