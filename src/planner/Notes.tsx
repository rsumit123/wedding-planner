import { useEffect, useMemo, useState } from "react";
import { Pin, Plus, Search } from "lucide-react";
import { api, type Note, type NoteCategory } from "../api";
import { ago } from "./format";
import { Segmented, Sheet, useSheetClose, useToast } from "./ui";

export const NOTE_LABEL: Record<NoteCategory, string> = { family: "Family info", ideas: "Ideas", shopping: "To buy", other: "Other" };
const CATS: NoteCategory[] = ["family", "ideas", "shopping", "other"];
export const whoEdited = (n: Note) => (n.updated_by === "sumit-puja" ? "Planner" : n.updated_by || "Someone");
const firstLine = (body: string) => body.trim().split("\n").find((l) => l.trim())?.trim() ?? "";

export function Notes({ openId: initialOpen = null }: { openId?: number | null }) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState<NoteCategory | "all">("all");
  const [hidden, setHidden] = useState<number[]>([]);
  const [openId, setOpenId] = useState<number | "new" | null>(initialOpen);
  const [error, setError] = useState("");
  const toast = useToast();
  const load = async () => { try { setNotes(await api.notes()); setError(""); } catch (e) { setError((e as Error).message); } };
  useEffect(() => { void load(); }, []);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notes.filter((n) => !hidden.includes(n.id) && (cat === "all" || n.category === cat) && (!q || n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q)));
  }, [notes, hidden, cat, search]);
  const open = typeof openId === "number" ? notes.find((n) => n.id === openId) ?? null : null;
  const remove = (n: Note) => toast.undoable({
    message: `“${n.title}” deleted`,
    hide: () => setHidden((h) => [...h, n.id]),
    restore: () => setHidden((h) => h.filter((id) => id !== n.id)),
    commit: async () => { await api.deleteNote(n.id); await load(); },
  });

  return (
    <section className="p-screen">
      <div className="p-sticky-tools">
        <label className="p-search">
          <Search size={18} aria-hidden="true" />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search notes" aria-label="Search notes" />
        </label>
        <div className="p-chips" role="tablist" aria-label="Note type">
          {(["all", ...CATS] as const).map((c) => (
            <button key={c} type="button" role="tab" aria-selected={cat === c} className={cat === c ? "on" : ""} onClick={() => setCat(c)}>
              {c === "all" ? "All" : NOTE_LABEL[c]} <span>{notes.filter((n) => !hidden.includes(n.id) && (c === "all" || n.category === c)).length}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="p-list-head">
        <h2>Notes <span>{shown.length}</span></h2>
        <button type="button" className="p-add-btn" onClick={() => setOpenId("new")}><Plus size={18} /> Note</button>
      </div>
      {error && <p className="p-error" role="alert">{error}</p>}
      <div className="p-list">
        {shown.map((n) => (
          <button key={n.id} type="button" className="p-row p-note" onClick={() => setOpenId(n.id)} aria-label={`Open note ${n.title}`}>
            <span className="p-row-main as-div">
              <span className="p-row-title">{n.pinned && <Pin size={14} className="p-pin" aria-label="Pinned" />}{n.title}</span>
              {firstLine(n.body) && <span className="p-note-preview">{firstLine(n.body)}</span>}
              <span className="p-row-meta">{NOTE_LABEL[n.category]} · {whoEdited(n)} · {ago(n.updated_at)}</span>
            </span>
          </button>
        ))}
        {!shown.length && <p className="p-empty">{notes.length ? "No notes match." : "No notes yet — family details, ideas, things to buy… tap “+ Note”."}</p>}
      </div>
      {openId !== null && (
        <Sheet title={open ? "Edit note" : "New note"} onClose={() => setOpenId(null)}>
          <NoteSheet key={open?.id ?? "new"} note={open} defaultCategory={cat === "all" ? "other" : cat} reload={load} onDelete={open ? () => remove(open) : undefined} />
        </Sheet>
      )}
    </section>
  );
}

function NoteSheet({ note, defaultCategory, reload, onDelete }: { note: Note | null; defaultCategory: NoteCategory; reload: () => Promise<void>; onDelete?: () => void }) {
  const close = useSheetClose();
  const toast = useToast();
  const [title, setTitle] = useState(note?.title ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const [category, setCategory] = useState<NoteCategory>(note?.category ?? defaultCategory);
  const [pinned, setPinned] = useState(note?.pinned ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { setError("Give the note a title."); return; }
    setBusy(true); setError("");
    try {
      if (note) await api.updateNote(note.id, { title: title.trim(), body, category, pinned });
      else await api.addNote({ title: title.trim(), body, category, pinned });
      await reload(); toast.show(note ? "Note saved" : "Note added"); close();
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  return (
    <form className="p-form" onSubmit={save}>
      <label className="p-field"><span className="p-label">Title</span><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Mama ji’s address, Sherwani sizes" /></label>
      <Segmented label="Type" value={category} options={CATS.map((c) => ({ value: c, label: c === "family" ? "Family" : NOTE_LABEL[c] }))} onChange={setCategory} />
      <label className="p-field"><span className="p-label">Note</span>
        <textarea className="p-note-body" value={body} onChange={(e) => setBody(e.target.value)} rows={12} placeholder="Write anything — one item per line works well for lists." />
      </label>
      <label className="p-toggle"><input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} /> Pin to Today</label>
      {note && <p className="p-hint">Last edited by {whoEdited(note)} · {ago(note.updated_at)}</p>}
      {error && <p className="p-error" role="alert">{error}</p>}
      <button type="submit" className="p-primary" disabled={busy}>{busy ? "Saving…" : note ? "Save note" : "Add note"}</button>
      {onDelete && <button type="button" className="p-danger-link" onClick={() => { onDelete(); close(); }}>Delete note</button>}
    </form>
  );
}
