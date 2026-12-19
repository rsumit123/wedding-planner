import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Camera, ImagePlus, X } from "lucide-react";
import { api, type Attachment } from "../api";
import { PhotoViewer, type ViewerPhoto } from "../components/PhotoViewer";
import { useBackToClose } from "../components/useBackToClose";
import { prepareImage } from "./image";

/* ---------------- Sheet: bottom sheet on phones, centred panel on desktop ---------------- */
export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const close = useBackToClose(onClose);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".pv")) close(); };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; };
  }, [close]);
  return (
    <div className="p-sheet-backdrop" onClick={close}>
      <div ref={panel} className="p-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="p-sheet-grab" aria-hidden="true" />
        <header className="p-sheet-head">
          <h2>{title}</h2>
          <button type="button" className="p-icon-btn" onClick={close} aria-label="Close"><X size={20} /></button>
        </header>
        <SheetCloseContext.Provider value={close}>
          <div className="p-sheet-body">{children}</div>
          {footer && <footer className="p-sheet-foot">{footer}</footer>}
        </SheetCloseContext.Provider>
      </div>
    </div>
  );
}
/** Hands a sheet's own close() (which also pops its history entry) to children like a Save handler. */
export const SheetCloseContext = createContext<() => void>(() => undefined);
export const useSheetClose = () => useContext(SheetCloseContext);

/* ---------------- Toasts with Undo ---------------- */
type Toast = { id: number; message: string; undo?: () => void };
type ToastApi = {
  show: (message: string) => void;
  /** Hide now, commit after 5 s unless the user taps Undo. */
  undoable: (opts: { message: string; hide: () => void; restore: () => void; commit: () => Promise<unknown> }) => void;
};
const ToastContext = createContext<ToastApi>({ show: () => undefined, undoable: ({ commit }) => { void commit(); } });
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const show = useCallback((message: string) => {
    const id = nextId.current++;
    setToasts((t) => [...t, { id, message }]);
    window.setTimeout(() => dismiss(id), 3000);
  }, [dismiss]);
  const undoable = useCallback<ToastApi["undoable"]>(({ message, hide, restore, commit }) => {
    const id = nextId.current++;
    let undone = false;
    hide();
    const timer = window.setTimeout(async () => {
      dismiss(id);
      if (undone) return;
      try { await commit(); } catch { restore(); show("Couldn’t delete — please try again."); }
    }, 5000);
    setToasts((t) => [...t, { id, message, undo: () => { undone = true; window.clearTimeout(timer); dismiss(id); restore(); } }]);
  }, [dismiss, show]);
  return (
    <ToastContext.Provider value={{ show, undoable }}>
      {children}
      <div className="p-toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="p-toast" role="status">
            <span>{t.message}</span>
            {t.undo && <button type="button" onClick={t.undo}>Undo</button>}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/* ---------------- Segmented control ---------------- */
export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="p-field">
      <span className="p-label" id={`seg-${label}`}>{label}</span>
      <div className="p-segmented" role="radiogroup" aria-labelledby={`seg-${label}`}>
        {options.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? "on" : ""} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------------- Photos: thumbnails + viewer + camera/library upload queue ---------------- */
type Upload = { key: number; name: string; percent: number; error?: string; file: File };

export function PhotoStrip({ attachments, owner, ownerId, title, caption, onChanged, addLabel = "Add receipt" }: {
  attachments: Attachment[]; owner: "vendors" | "events"; ownerId: number | null; title: string; caption?: string;
  onChanged: () => Promise<void> | void; addLabel?: string;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const nextKey = useRef(1);
  const toast = useToast();
  const photos: ViewerPhoto[] = attachments.map((a) => ({
    id: a.id, filename: a.filename,
    src: api.attachmentUrl(`${a.url}?size=view`), original: api.attachmentUrl(a.url), placeholder: api.attachmentUrl(`${a.url}?size=thumb`),
  }));

  const send = async (item: Upload) => {
    if (!ownerId) return;
    const update = (patch: Partial<Upload>) => setUploads((u) => u.map((x) => (x.key === item.key ? { ...x, ...patch } : x)));
    try {
      update({ percent: 0, error: undefined });
      const ready = await prepareImage(item.file);
      await api.uploadAttachmentWithProgress(owner, ownerId, ready, (percent) => update({ percent }));
      setUploads((u) => u.filter((x) => x.key !== item.key));
      await onChanged();
    } catch (e) {
      update({ error: (e as Error).message });
    }
  };
  const pick = async (files: FileList | null) => {
    const list = Array.from(files ?? []).map((file) => ({ key: nextKey.current++, name: file.name, percent: 0, file }));
    if (!list.length) return;
    setUploads((u) => [...u, ...list]);
    for (const item of list) await send(item); // one at a time: kinder to phone data
  };

  return (
    <div className="p-photos">
      <div className="p-photo-grid" aria-label={`${title} photos`}>
        {photos.map((photo, index) => (
          <button key={photo.id} type="button" className="p-thumb" onClick={() => setOpen(index)} aria-label={`View ${photo.filename}`}>
            <img src={photo.placeholder} alt={photo.filename} loading="lazy" />
          </button>
        ))}
        {uploads.map((u) => (
          <div key={u.key} className={u.error ? "p-thumb p-uploading is-error" : "p-thumb p-uploading"} role="status" aria-label={u.error ? `${u.name} failed` : `Uploading ${u.name}`}>
            {u.error ? (
              <button type="button" onClick={() => send(u)} title={u.error}>Retry</button>
            ) : (
              <span className="p-ring" style={{ "--p": `${u.percent}%` } as React.CSSProperties}>{u.percent}%</span>
            )}
          </div>
        ))}
        {ownerId && (
          <>
            <label className="p-thumb p-add">
              <Camera size={20} aria-hidden="true" /><span>Take photo</span>
              <input type="file" accept="image/*" capture="environment" onChange={(e) => { void pick(e.target.files); e.currentTarget.value = ""; }} aria-label={`${addLabel}: take photo`} />
            </label>
            <label className="p-thumb p-add">
              <ImagePlus size={20} aria-hidden="true" /><span>{addLabel}</span>
              <input type="file" accept="image/*" multiple onChange={(e) => { void pick(e.target.files); e.currentTarget.value = ""; }} aria-label={`${addLabel}: choose photos`} />
            </label>
          </>
        )}
      </div>
      {uploads.some((u) => u.error) && <p className="p-error" role="alert">{uploads.find((u) => u.error)?.error} Tap Retry to try again.</p>}
      {open !== null && (
        <PhotoViewer
          photos={photos} startIndex={open} title={title} caption={caption} onClose={() => setOpen(null)}
          onDelete={async (photo) => { await api.deleteAttachment(photo.id); await onChanged(); toast.show("Photo deleted"); }}
        />
      )}
    </div>
  );
}
