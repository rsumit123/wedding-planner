import { useEffect, useState } from "react";
import { ImagePlus } from "lucide-react";
import { api, type ApiEvent, type GalleryPhoto } from "../api";
import { PhotoViewer, type ViewerPhoto } from "../components/PhotoViewer";
import { sortedEvents } from "./format";
import { useToast } from "./ui";

export function Gallery({ events }: { events: ApiEvent[] }) {
  const ordered = sortedEvents(events);
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [eventId, setEventId] = useState<number>(0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [viewing, setViewing] = useState<number | null>(null);
  const [error, setError] = useState("");
  const toast = useToast();
  const load = async () => { try { setPhotos(await api.gallery()); } catch (e) { setError((e as Error).message); } };
  useEffect(() => { void load(); }, []);
  useEffect(() => { if (!eventId && ordered[0]) setEventId(ordered[0].id); }, [ordered, eventId]);

  const current = ordered.find((e) => e.id === eventId);
  const album = photos.filter((p) => p.event_id === eventId);
  const viewerPhotos: ViewerPhoto[] = album.map((p) => ({ id: p.id, src: p.url, filename: p.filename }));

  const upload = async (files: FileList | null) => {
    const selected = Array.from(files ?? []);
    if (!eventId || !selected.length) return;
    const invalid = selected.find((file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 25 * 1024 * 1024);
    if (invalid) { setError("Use JPG, PNG or WebP photos under 25 MB."); return; }
    setBusy(true); setError(""); setProgress(Object.fromEntries(selected.map((file) => [file.name, 0])));
    try {
      const prepared = await api.prepareGalleryUploads(eventId, selected);
      const byName = new Map(selected.map((file) => [file.name, file]));
      await Promise.all(prepared.uploads.map(async (item) => {
        const file = byName.get(item.filename);
        if (!file) throw new Error(`Could not find ${item.filename} to upload.`);
        await api.uploadGalleryFile(item, file, (percent) => setProgress((cur) => ({ ...cur, [file.name]: percent })));
      }));
      await api.confirmGalleryUploads(eventId, prepared.uploads);
      setProgress({}); await load(); toast.show(`${selected.length} photo${selected.length === 1 ? "" : "s"} published`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <section className="p-screen">
      <p className="p-hint">Photos here appear on the public invite for guests to view and download.</p>
      <div className="p-chips" role="tablist" aria-label="Choose a function">
        {ordered.map((ev) => (
          <button key={ev.id} type="button" role="tab" aria-selected={eventId === ev.id} className={eventId === ev.id ? "on" : ""} onClick={() => setEventId(ev.id)}>
            {ev.name} <span>{photos.filter((p) => p.event_id === ev.id).length}</span>
          </button>
        ))}
      </div>
      <label className={busy ? "p-upload-wide is-busy" : "p-upload-wide"}>
        <ImagePlus size={20} aria-hidden="true" />
        <span>{busy ? "Uploading photos…" : `Add photos to ${current?.name ?? "this function"}`}</span>
        <input aria-label="Choose photos to publish" type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy || !eventId}
          onChange={(e) => { void upload(e.target.files); e.currentTarget.value = ""; }} />
      </label>
      {busy && (
        <div className="p-progress-list" aria-live="polite">
          {Object.entries(progress).map(([name, value]) => <span key={name}><small>{name}</small><i><b style={{ width: `${value}%` }} /></i><em>{value}%</em></span>)}
        </div>
      )}
      {error && <p className="p-error" role="alert">{error}</p>}
      <div className="p-photo-grid wide">
        {album.map((photo, index) => (
          <button key={photo.id} type="button" className="p-thumb" onClick={() => setViewing(index)} aria-label={`View ${photo.filename}`}>
            <img src={photo.url} alt={photo.filename} loading="lazy" />
          </button>
        ))}
      </div>
      {!album.length && !busy && <p className="p-empty">No photos for {current?.name ?? "this function"} yet.</p>}
      {viewing !== null && (
        <PhotoViewer photos={viewerPhotos} startIndex={viewing} title={current?.name ?? "Gallery"} caption="Public gallery" onClose={() => setViewing(null)}
          onDelete={async (photo) => { await api.deleteGalleryPhoto(photo.id); await load(); toast.show("Photo removed from gallery"); }} />
      )}
    </section>
  );
}
