import { useEffect, useMemo, useState } from "react";
import { Check, Copy, MessageCircle, Minus, Plus, Search } from "lucide-react";
import { api, type ApiEvent, type ApiGuest, type RsvpStatus, type RsvpSummaryRow } from "../api";
import { inviteUrl } from "../router";
import { shortDate, sortedEvents } from "./format";
import { Segmented, Sheet, useSheetClose, useToast } from "./ui";

type Side = "bride" | "groom";
type Filter = "all" | "bride" | "groom" | "coming" | "waiting";
const PAGE = 30;
const MAX_PARTY = 20;

const answers = (g: ApiGuest) => Object.values(g.rsvps ?? {});
const isComing = (g: ApiGuest) => answers(g).some((r) => r.status === "accepted");
const isWaiting = (g: ApiGuest) => answers(g).length > 0 && answers(g).every((r) => r.status === "pending");

export function rsvpLabel(g: ApiGuest) {
  const rows = answers(g);
  if (!rows.length) return "Not invited yet";
  const yes = rows.filter((r) => r.status === "accepted");
  const no = rows.filter((r) => r.status === "declined").length;
  if (!yes.length && !no) return "Awaiting RSVP";
  const people = Math.max(0, ...yes.map((r) => r.guests_count));
  return [yes.length ? `Coming to ${yes.length} (${people} ${people === 1 ? "person" : "people"})` : "", no ? `declined ${no}` : ""].filter(Boolean).join(", ");
}

export function whatsappHref(g: Pick<ApiGuest, "name" | "token" | "phone">) {
  const text = `Namaste ${g.name}! 🙏\nWith the blessings of our families, Sumit & Puja warmly invite you to celebrate their wedding.\n\nOpen your invitation and RSVP here:\n${inviteUrl(g.token ?? "")}`;
  const number = (g.phone ?? "").replace(/[^\d]/g, "");
  const to = number.length === 10 ? `91${number}` : number;
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

export function Guests({ events }: { events: ApiEvent[] }) {
  const [guests, setGuests] = useState<ApiGuest[]>([]);
  const [rsvp, setRsvp] = useState<RsvpSummaryRow[]>([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [eventFilter, setEventFilter] = useState<number | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [hidden, setHidden] = useState<number[]>([]);
  const [openId, setOpenId] = useState<number | "new" | null>(null);
  const [error, setError] = useState("");
  const toast = useToast();
  const load = async () => {
    try {
      const g = await api.guests(); setGuests(g); setError("");
      api.rsvpSummary().then(setRsvp).catch(() => setRsvp([]));
    } catch (e) { setError((e as Error).message); }
  };
  useEffect(() => { void load(); }, []);

  const visible = guests.filter((g) => !hidden.includes(g.id));
  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase();
    return visible.filter((g) =>
      (!q || g.name.toLocaleLowerCase().includes(q)) &&
      (filter === "all" || (filter === "bride" && g.side === "bride") || (filter === "groom" && g.side === "groom") ||
        (filter === "coming" && isComing(g)) || (filter === "waiting" && isWaiting(g))) &&
      (eventFilter === null || g.event_ids.includes(eventFilter)));
  }, [visible, search, filter, eventFilter]);
  const shown = filtered.slice(0, limit);
  const count = (f: Filter) => visible.filter((g) => f === "all" || (f === "bride" ? g.side === "bride" : f === "groom" ? g.side === "groom" : f === "coming" ? isComing(g) : isWaiting(g))).length;
  const open = typeof openId === "number" ? guests.find((g) => g.id === openId) ?? null : null;

  const remove = (g: ApiGuest) => toast.undoable({
    message: `${g.name} removed`,
    hide: () => setHidden((h) => [...h, g.id]),
    restore: () => setHidden((h) => h.filter((id) => id !== g.id)),
    commit: async () => { await api.deleteGuest(g.id); await load(); },
  });

  return (
    <section className="p-screen">
      <div className="p-sticky-tools">
        <label className="p-search">
          <Search size={18} aria-hidden="true" />
          <input type="search" value={search} onChange={(e) => { setSearch(e.target.value); setLimit(PAGE); }} placeholder="Search guests" aria-label="Search guests" />
        </label>
        <div className="p-chips" role="tablist" aria-label="Filter guests">
          {(["all", "coming", "waiting", "bride", "groom"] as Filter[]).map((f) => (
            <button key={f} type="button" role="tab" aria-selected={filter === f} className={filter === f ? "on" : ""} onClick={() => { setFilter(f); setLimit(PAGE); }}>
              {f === "all" ? "All" : f === "coming" ? "Coming" : f === "waiting" ? "Waiting" : f === "bride" ? "Bride’s side" : "Groom’s side"} <span>{count(f)}</span>
            </button>
          ))}
        </div>
      </div>

      {rsvp.length > 0 && (
        <div className="p-strip" aria-label="RSVPs by function">
          {rsvp.map((row) => (
            <button key={row.event_id} type="button" className={eventFilter === row.event_id ? "p-strip-card on" : "p-strip-card"}
              onClick={() => setEventFilter((cur) => (cur === row.event_id ? null : row.event_id))} aria-pressed={eventFilter === row.event_id}>
              <span>{row.name} · {shortDate(row.date)}</span>
              <b>{row.headcount} coming</b>
              <small>{row.accepted} yes · {row.declined} no · {row.pending} waiting</small>
            </button>
          ))}
        </div>
      )}

      <div className="p-list-head">
        <h2>{eventFilter ? `Invited to ${events.find((e) => e.id === eventFilter)?.name ?? "function"}` : "Guests"} <span>{filtered.length}</span></h2>
        <button type="button" className="p-add-btn" onClick={() => setOpenId("new")}><Plus size={18} /> Guest</button>
      </div>
      {error && <p className="p-error" role="alert">{error}</p>}
      <div className="p-list">
        {shown.map((g) => (
          <article key={g.id} className="p-row p-guest">
            <button type="button" className="p-row-main" onClick={() => setOpenId(g.id)} aria-label={`Open ${g.name}`}>
              <span className="p-row-title"><i className={`p-dot ${g.side}`} aria-hidden="true" />{g.name}</span>
              <span className={isComing(g) ? "p-row-meta ok" : "p-row-meta"}>{rsvpLabel(g)}</span>
              {g.note && <span className="p-row-note">“{g.note}”</span>}
            </button>
            {g.token && (
              <a className="p-icon-btn p-wa" href={whatsappHref(g)} target="_blank" rel="noreferrer" aria-label={`Share invite with ${g.name} on WhatsApp`}>
                <MessageCircle size={20} />
              </a>
            )}
          </article>
        ))}
        {!shown.length && <p className="p-empty">{visible.length ? "No guests match." : "No guests yet — tap “+ Guest”."}</p>}
      </div>
      {filtered.length > shown.length && (
        <button type="button" className="p-secondary p-more" onClick={() => setLimit((l) => l + PAGE)}>Show {Math.min(PAGE, filtered.length - shown.length)} more</button>
      )}

      {openId !== null && (
        <Sheet title={open ? open.name : "New guest"} onClose={() => setOpenId(null)}>
          <GuestSheet key={open?.id ?? "new"} guest={open} events={events} reload={load}
            onCreated={(id) => setOpenId(id)} onDelete={open ? () => remove(open) : undefined} />
        </Sheet>
      )}
    </section>
  );
}

function GuestSheet({ guest, events, reload, onCreated, onDelete }: {
  guest: ApiGuest | null; events: ApiEvent[]; reload: () => Promise<void>; onCreated: (id: number) => void; onDelete?: () => void;
}) {
  const close = useSheetClose();
  const toast = useToast();
  const ordered = sortedEvents(events);
  const [name, setName] = useState(guest?.name ?? "");
  const [side, setSide] = useState<Side>(guest?.side ?? "bride");
  const [phone, setPhone] = useState(guest?.phone ?? "");
  const [note, setNote] = useState(guest?.note ?? "");
  const [allEvents, setAllEvents] = useState(guest ? guest.all_events : true);
  const [selected, setSelected] = useState<number[]>(guest?.event_ids ?? []);
  const initialRsvp = () => Object.fromEntries(Object.entries(guest?.rsvps ?? {}).map(([id, r]) => [Number(id), { status: r.status, count: Math.max(1, r.guests_count || 1) }]));
  const [answers, setAnswers] = useState<Record<number, { status: RsvpStatus; count: number }>>(initialRsvp);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const invitedIds = allEvents ? ordered.map((e) => e.id) : selected;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError("Add a name."); return; }
    if (!invitedIds.length) { setError("Choose at least one function."); return; }
    setBusy(true); setError("");
    try {
      if (!guest) {
        const created = await api.addGuest(name.trim(), side, phone.trim() || null, note.trim());
        await api.inviteGuest(created.id, allEvents, selected);
        await reload(); toast.show(`${created.name} added — share the invite below`); onCreated(created.id);
        return;
      }
      await api.editGuest(guest.id, { name: name.trim(), side, all_events: allEvents, event_ids: selected, phone: phone.trim(), note: note.trim() });
      const changed = Object.entries(answers).filter(([id, a]) => {
        const before = guest.rsvps?.[id];
        return invitedIds.includes(Number(id)) && (!before || before.status !== a.status || (a.status === "accepted" && before.guests_count !== a.count));
      });
      if (changed.length) {
        await api.setGuestRsvp(guest.id, Object.fromEntries(changed.map(([id, a]) => [id, a.status])), Object.fromEntries(changed.map(([id, a]) => [id, a.status === "accepted" ? a.count : 0])));
      }
      await reload(); toast.show("Guest saved"); close();
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  const copy = async () => {
    if (!guest?.token) return;
    try { await navigator.clipboard.writeText(inviteUrl(guest.token)); } catch { window.prompt("Copy this invite link", inviteUrl(guest.token)); }
    setCopied(true); window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <form className="p-form" onSubmit={save}>
      {guest?.token && (
        <div className="p-invite-box">
          <span className="p-label">Personal invite link</span>
          <code>{inviteUrl(guest.token).replace("https://", "")}</code>
          <div className="p-inline-actions">
            <a className="p-primary p-wa-btn" href={whatsappHref({ ...guest, phone })} target="_blank" rel="noreferrer"><MessageCircle size={18} /> Send on WhatsApp</a>
            <button type="button" className="p-secondary" onClick={copy} aria-label={`Copy invite link for ${guest.name}`}>{copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copied" : "Copy"}</button>
          </div>
        </div>
      )}
      <label className="p-field"><span className="p-label">Guest or family name</span><input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" /></label>
      <Segmented label="Family side" value={side} options={[{ value: "bride", label: "Bride’s side" }, { value: "groom", label: "Groom’s side" }]} onChange={setSide} />
      <label className="p-field"><span className="p-label">WhatsApp / phone <em>optional</em></span><input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" placeholder="98765 43210" /></label>

      <fieldset className="p-fieldset">
        <legend className="p-label">Invited to</legend>
        <label className="p-toggle"><input type="checkbox" checked={allEvents} onChange={(e) => setAllEvents(e.target.checked)} /> All functions</label>
        {!allEvents && ordered.map((ev) => (
          <label key={ev.id} className="p-toggle">
            <input type="checkbox" checked={selected.includes(ev.id)} onChange={() => setSelected((s) => (s.includes(ev.id) ? s.filter((x) => x !== ev.id) : [...s, ev.id]))} />
            {ev.name} <small>{shortDate(ev.date)}</small>
          </label>
        ))}
      </fieldset>

      {guest && invitedIds.some((id) => answers[id]) && (
        <fieldset className="p-fieldset">
          <legend className="p-label">RSVP <em>record a reply they gave you by phone</em></legend>
          {ordered.filter((ev) => invitedIds.includes(ev.id) && answers[ev.id]).map((ev) => {
            const a = answers[ev.id];
            const set = (patch: Partial<typeof a>) => setAnswers((all) => ({ ...all, [ev.id]: { ...a, ...patch } }));
            return (
              <div key={ev.id} className="p-rsvp-row">
                <span>{ev.name}</span>
                <div className="p-segmented small" role="radiogroup" aria-label={`RSVP for ${ev.name}`}>
                  {(["accepted", "declined", "pending"] as RsvpStatus[]).map((st) => (
                    <button key={st} type="button" role="radio" aria-checked={a.status === st} className={a.status === st ? "on" : ""} onClick={() => set({ status: st })}>
                      {st === "accepted" ? "Coming" : st === "declined" ? "No" : "Waiting"}
                    </button>
                  ))}
                </div>
                {a.status === "accepted" && (
                  <div className="p-stepper" aria-label={`People coming to ${ev.name}`}>
                    <button type="button" onClick={() => set({ count: Math.max(1, a.count - 1) })} aria-label={`Fewer people for ${ev.name}`}><Minus size={16} /></button>
                    <output>{a.count}</output>
                    <button type="button" onClick={() => set({ count: Math.min(MAX_PARTY, a.count + 1) })} aria-label={`More people for ${ev.name}`}><Plus size={16} /></button>
                  </div>
                )}
              </div>
            );
          })}
        </fieldset>
      )}

      <label className="p-field"><span className="p-label">Note <em>optional</em></span><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Diet, travel, who’s coming…" /></label>
      {error && <p className="p-error" role="alert">{error}</p>}
      <button type="submit" className="p-primary" disabled={busy}>{busy ? "Saving…" : guest ? "Save guest" : "Add guest & create invite"}</button>
      {onDelete && <button type="button" className="p-danger-link" onClick={() => { onDelete(); close(); }}>Remove guest</button>}
    </form>
  );
}
