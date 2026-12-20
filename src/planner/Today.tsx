import { useEffect, useState } from "react";
import { Check, ChevronRight, IndianRupee, Pin, UsersRound } from "lucide-react";
import couplePhoto from "../assets/sumit-puja-wedding.jpg";
import { api, type Activity, type ApiEvent, type ApiGuest, type ApiTask, type ApiVendor, type BudgetSummary, type Note, type RsvpSummaryRow } from "../api";
import { NOTE_LABEL } from "./Notes";
import { daysUntil, weddingEvent, weddingStart } from "../invite/dates";
import { ago, dayDate, daysFromToday, money, shortDate, sortedEvents } from "./format";
import { useToast } from "./ui";

type Props = { tasks: ApiTask[]; events: ApiEvent[]; reloadTasks: () => Promise<void>; go: (page: string) => void; openNote?: (id: number) => void };

export function Today({ tasks, events, reloadTasks, go, openNote }: Props) {
  const [vendors, setVendors] = useState<ApiVendor[]>([]);
  const [budget, setBudget] = useState<BudgetSummary | null>(null);
  const [rsvp, setRsvp] = useState<RsvpSummaryRow[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [guests, setGuests] = useState<ApiGuest[]>([]);
  const [pinned, setPinned] = useState<Note[]>([]);
  const toast = useToast();
  useEffect(() => {
    api.vendors().then(setVendors).catch(() => undefined);
    api.budgetSummary().then(setBudget).catch(() => undefined);
    api.rsvpSummary().then(setRsvp).catch(() => undefined);
    api.guests().then(setGuests).catch(() => undefined);
    api.notes().then((n) => setPinned(n.filter((x) => x.pinned).slice(0, 4))).catch(() => undefined);
    api.activity().then((a) => setActivity(a.slice(0, 6))).catch(() => undefined);
  }, []);

  const wedding = weddingEvent(events);
  const days = daysUntil(weddingStart(wedding));
  const next = sortedEvents(events).find((e) => daysFromToday(e.date) >= 0);
  const open = tasks.filter((t) => t.status === "open");
  const urgent = open
    .filter((t) => t.due_date && daysFromToday(t.due_date) <= 7)
    .sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? ""));
  const focus = [...urgent, ...open.filter((t) => !urgent.includes(t))].slice(0, 5);
  const owing = vendors.filter((v) => v.amount > v.paid_amount).sort((a, b) => (b.amount - b.paid_amount) - (a.amount - a.paid_amount)).slice(0, 3);
  const waiting = guests.filter((g) => { const r = Object.values(g.rsvps ?? {}); return r.length > 0 && r.every((x) => x.status === "pending"); }).length;
  const coming = rsvp.find((r) => r.event_id === wedding?.id)?.headcount ?? 0;

  const tick = async (t: ApiTask) => {
    try { await api.updateTask(t.id, "done"); await reloadTasks(); toast.show(`Done: ${t.title}`); } catch (e) { toast.show((e as Error).message); }
  };

  return (
    <section className="p-screen">
      <div className="p-card p-hero">
        <img src={couplePhoto} alt="" className="p-avatar" />
        <div>
          <strong className="p-big">{days ?? "—"} <span>days to go</span></strong>
          <small>{wedding ? `Wedding · ${dayDate(wedding.date)}${wedding.time_note ? ` · ${wedding.time_note}` : ""}` : "Add the wedding date in Events"}</small>
          {next && next.id !== wedding?.id && <small className="p-next">Next: {next.name} · {shortDate(next.date)} ({daysFromToday(next.date) === 0 ? "today" : `in ${daysFromToday(next.date)} days`})</small>}
        </div>
      </div>

      <div className="p-money-strip">
        <button type="button" onClick={() => go("Budget & vendors")} aria-label="Open budget and vendors">
          <span>Paid</span><b>{budget ? money(budget.paid_total) : "—"}</b>
        </button>
        <button type="button" onClick={() => go("Budget & vendors")} aria-label="Open budget: amount still due">
          <span>Still due</span><b className="due">{budget ? money(budget.due_total) : "—"}</b>
        </button>
        <button type="button" onClick={() => go("Guests & RSVPs")} aria-label="Open guests and RSVPs">
          <span>Coming</span><b>{coming}</b>
        </button>
      </div>

      <div className="p-list-head"><h2>Needs attention</h2></div>
      <div className="p-list">
        {focus.map((t) => {
          const late = t.due_date && daysFromToday(t.due_date) < 0;
          return (
            <article key={t.id} className="p-row p-task">
              <button type="button" className="p-check" onClick={() => tick(t)} role="checkbox" aria-checked={false} aria-label={`Mark done: ${t.title}`} />
              <button type="button" className="p-row-main" onClick={() => go("Tasks")}>
                <span className="p-row-title">{t.title}</span>
                {(t.due_date || t.assignee_name) && (
                  <span className={late ? "p-row-meta late" : "p-row-meta"}>{[t.due_date ? `${late ? "Overdue" : "Due"} ${shortDate(t.due_date)}` : "", t.assignee_name].filter(Boolean).join(" · ")}</span>
                )}
              </button>
            </article>
          );
        })}
        {owing.map((v) => (
          <button key={`v${v.id}`} type="button" className="p-row p-attn" onClick={() => go("Budget & vendors")}>
            <span className="p-attn-icon"><IndianRupee size={18} aria-hidden="true" /></span>
            <span className="p-row-main as-div"><span className="p-row-title">{v.name}</span><span className="p-row-meta due">{money(v.amount - v.paid_amount)} still to pay</span></span>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        ))}
        {waiting > 0 && (
          <button type="button" className="p-row p-attn" onClick={() => go("Guests & RSVPs")}>
            <span className="p-attn-icon"><UsersRound size={18} aria-hidden="true" /></span>
            <span className="p-row-main as-div"><span className="p-row-title">{waiting} {waiting === 1 ? "guest hasn’t" : "guests haven’t"} replied</span><span className="p-row-meta">Send a WhatsApp nudge from Guests</span></span>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        )}
        {!focus.length && !owing.length && !waiting && <p className="p-empty"><Check size={16} /> All caught up.</p>}
      </div>

      {pinned.length > 0 && (
        <>
          <div className="p-list-head"><h2>Pinned notes</h2><button type="button" className="p-link" onClick={() => go("Notes")}>All notes</button></div>
          <div className="p-pinned">
            {pinned.map((n) => (
              <button key={n.id} type="button" className="p-pinned-card" onClick={() => (openNote ? openNote(n.id) : go("Notes"))} aria-label={`Open note ${n.title}`}>
                <span className="p-row-title"><Pin size={13} className="p-pin" aria-hidden="true" />{n.title}</span>
                <span className="p-pinned-body">{n.body.trim() || NOTE_LABEL[n.category]}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {activity.length > 0 && (
        <>
          <div className="p-list-head"><h2>Recent changes</h2></div>
          <ul className="p-activity">
            {activity.map((a, i) => <li key={i}><span>{a.action}</span><small>{a.actor === "sumit-puja" ? "Planner" : a.actor} · {ago(a.created_at)}</small></li>)}
          </ul>
        </>
      )}
    </section>
  );
}
