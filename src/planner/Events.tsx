import { useState } from "react";
import { Image as ImageIcon, MapPin, Plus } from "lucide-react";
import { api, type ApiEvent } from "../api";
import { daysFromToday, sideLabel, sortedEvents } from "./format";
import { PhotoStrip, Segmented, Sheet, useSheetClose, useToast } from "./ui";

type Side = "bride" | "groom" | "both";

export function Events({ events, reload }: { events: ApiEvent[]; reload: () => Promise<void> }) {
  const [openId, setOpenId] = useState<number | "new" | null>(null);
  const open = typeof openId === "number" ? events.find((e) => e.id === openId) ?? null : null;
  return (
    <section className="p-screen">
      <div className="p-list-head">
        <h2>Functions <span>{events.length}</span></h2>
        <button type="button" className="p-add-btn" onClick={() => setOpenId("new")}><Plus size={18} /> Function</button>
      </div>
      <div className="p-list">
        {sortedEvents(events).map((ev) => {
          const d = new Date(`${ev.date}T00:00:00`);
          const inDays = daysFromToday(ev.date);
          return (
            <button key={ev.id} type="button" className="p-row p-event" onClick={() => setOpenId(ev.id)} aria-label={`Open ${ev.name}`}>
              <span className="p-date-block"><b>{d.getDate()}</b><small>{d.toLocaleDateString("en-IN", { month: "short" })}</small></span>
              <span className="p-row-main as-div">
                <span className="p-row-title">{ev.name}</span>
                <span className="p-row-meta">{d.toLocaleDateString("en-IN", { weekday: "long" })}{ev.time_note ? ` · ${ev.time_note}` : ""}</span>
                <span className="p-row-meta">{ev.venue ? <><MapPin size={13} aria-hidden="true" /> {ev.venue}</> : "Venue to be added"} · {sideLabel(ev.side)}</span>
              </span>
              <span className="p-row-side">
                {ev.attachments.length > 0 && <span className="p-badge"><ImageIcon size={14} aria-hidden="true" />{ev.attachments.length}</span>}
                <small className="p-muted">{inDays > 0 ? `in ${inDays} d` : inDays === 0 ? "today" : "done"}</small>
              </span>
            </button>
          );
        })}
        {!events.length && <p className="p-empty">No functions yet.</p>}
      </div>
      {openId !== null && (
        <Sheet title={open ? open.name : "New function"} onClose={() => setOpenId(null)}>
          <EventSheet key={open?.id ?? "new"} event={open} reload={reload} onCreated={(id) => setOpenId(id)} />
        </Sheet>
      )}
    </section>
  );
}

function EventSheet({ event, reload, onCreated }: { event: ApiEvent | null; reload: () => Promise<void>; onCreated: (id: number) => void }) {
  const close = useSheetClose();
  const toast = useToast();
  const [name, setName] = useState(event?.name ?? "");
  const [date, setDate] = useState(event?.date ?? "");
  const [time, setTime] = useState(event?.time_note ?? "");
  const [venue, setVenue] = useState(event?.venue ?? "");
  const [side, setSide] = useState<Side>(event?.side ?? "both");
  const [error, setError] = useState("");
  const dirty = !event || name !== event.name || date !== event.date || time !== event.time_note || venue !== event.venue || side !== event.side;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !date) { setError("Name and date are needed."); return; }
    try {
      if (event) { await api.updateEvent(event.id, name.trim(), date, time.trim(), venue.trim(), side); await reload(); toast.show("Function saved"); close(); }
      else { const created = await api.addEvent(name.trim(), date, time.trim(), venue.trim(), side); await reload(); toast.show(`${created.name} added`); onCreated(created.id); }
    } catch (err) { setError((err as Error).message); }
  };
  const remove = async () => {
    if (!event || !window.confirm(`Delete ${event.name}? It will also be removed from every guest’s invitation and its photos will be deleted.`)) return;
    try { await api.deleteEvent(event.id); await reload(); toast.show(`${event.name} deleted`); close(); } catch (err) { setError((err as Error).message); }
  };
  return (
    <div className="p-stack">
      <form className="p-form" onSubmit={save}>
        <label className="p-field"><span className="p-label">Function name</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Sangeet, Haldi…" /></label>
        <label className="p-field"><span className="p-label">Date</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="p-field"><span className="p-label">Time <em>optional</em></span><input value={time} onChange={(e) => setTime(e.target.value)} placeholder="After 8:00 PM" /></label>
        <label className="p-field"><span className="p-label">Venue <em>optional</em></span><input value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="Hall, home, address…" /></label>
        <Segmented label="Hosted by" value={side} options={[{ value: "bride", label: "Bride" }, { value: "groom", label: "Groom" }, { value: "both", label: "Both" }]} onChange={setSide} />
        {error && <p className="p-error" role="alert">{error}</p>}
        {dirty && <button type="submit" className="p-primary">{event ? "Save changes" : "Add function"}</button>}
      </form>
      {event && (
        <>
          <section className="p-section">
            <h3>Venue photos</h3>
            <PhotoStrip attachments={event.attachments} owner="events" ownerId={event.id} title={event.name} caption={event.venue || undefined} onChanged={reload} addLabel="Add photo" />
          </section>
          <button type="button" className="p-danger-link" onClick={remove}>Delete function</button>
        </>
      )}
    </div>
  );
}
