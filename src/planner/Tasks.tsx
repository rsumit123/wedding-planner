import { useMemo, useState } from "react";
import { Check, Plus } from "lucide-react";
import { api, type ApiEvent, type ApiTask } from "../api";
import { daysFromToday, shortDate, sortedEvents } from "./format";
import { Sheet, useSheetClose, useToast } from "./ui";

type Filter = "open" | "done" | "all";

export function Tasks({ tasks, events, reload }: { tasks: ApiTask[]; events: ApiEvent[]; reload: () => Promise<void> }) {
  const [draft, setDraft] = useState("");
  const [filter, setFilter] = useState<Filter>("open");
  const [hidden, setHidden] = useState<number[]>([]);
  const [busyIds, setBusyIds] = useState<number[]>([]);
  const [openId, setOpenId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const toast = useToast();

  const visible = useMemo(() => tasks.filter((t) => !hidden.includes(t.id)), [tasks, hidden]);
  const counts = { open: visible.filter((t) => t.status === "open").length, done: visible.filter((t) => t.status === "done").length, all: visible.length };
  const shown = visible
    .filter((t) => filter === "all" || t.status === filter)
    .sort((a, b) => (a.status === b.status ? (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") : a.status === "open" ? -1 : 1));

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    try { await api.addTask(draft.trim()); setDraft(""); await reload(); } catch (err) { setError((err as Error).message); }
  };
  const toggle = async (t: ApiTask) => {
    setBusyIds((b) => [...b, t.id]);
    try { await api.updateTask(t.id, t.status === "done" ? "open" : "done"); await reload(); if (t.status === "open") toast.show("Done ✓"); }
    catch (err) { setError((err as Error).message); }
    finally { setBusyIds((b) => b.filter((id) => id !== t.id)); }
  };
  const remove = (t: ApiTask) => toast.undoable({
    message: "Task deleted",
    hide: () => setHidden((h) => [...h, t.id]),
    restore: () => setHidden((h) => h.filter((id) => id !== t.id)),
    commit: async () => { await api.deleteTask(t.id); await reload(); },
  });
  const open = tasks.find((t) => t.id === openId) ?? null;

  return (
    <section className="p-screen">
      <form className="p-quick-add" onSubmit={add}>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add something to remember…" aria-label="New task" />
        <button type="submit" className="p-primary" aria-label="Add task"><Plus size={20} /></button>
      </form>
      <div className="p-chips" role="tablist" aria-label="Show tasks">
        {(["open", "done", "all"] as Filter[]).map((f) => (
          <button key={f} type="button" role="tab" aria-selected={filter === f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>
            {f === "open" ? "To do" : f === "done" ? "Done" : "All"} <span>{counts[f]}</span>
          </button>
        ))}
      </div>
      {error && <p className="p-error" role="alert">{error}</p>}
      <div className="p-list">
        {shown.map((t) => {
          const event = events.find((e) => e.id === t.event_id);
          const late = t.status === "open" && t.due_date && daysFromToday(t.due_date) < 0;
          const meta = [t.assignee_name, t.due_date ? `${late ? "Overdue · " : "Due "}${shortDate(t.due_date)}` : "", event?.name].filter(Boolean).join(" · ");
          return (
            <article key={t.id} className={t.status === "done" ? "p-row p-task is-done" : "p-row p-task"}>
              <button type="button" className={t.status === "done" ? "p-check on" : "p-check"} onClick={() => toggle(t)} disabled={busyIds.includes(t.id)}
                role="checkbox" aria-checked={t.status === "done"} aria-label={t.title}>
                {t.status === "done" && <Check size={16} />}
              </button>
              <button type="button" className="p-row-main" onClick={() => setOpenId(t.id)} aria-label={`Edit task ${t.title}`}>
                <span className="p-row-title">{t.title}</span>
                {meta && <span className={late ? "p-row-meta late" : "p-row-meta"}>{meta}</span>}
              </button>
            </article>
          );
        })}
        {!shown.length && <p className="p-empty">{filter === "open" ? "Nothing pending — lovely." : "No tasks here yet."}</p>}
      </div>
      {open && (
        <Sheet title="Edit task" onClose={() => setOpenId(null)}>
          <TaskSheet task={open} events={events} reload={reload} onDelete={() => remove(open)} />
        </Sheet>
      )}
    </section>
  );
}

function TaskSheet({ task, events, reload, onDelete }: { task: ApiTask; events: ApiEvent[]; reload: () => Promise<void>; onDelete: () => void }) {
  const close = useSheetClose();
  const toast = useToast();
  const [title, setTitle] = useState(task.title);
  const [assignee, setAssignee] = useState(task.assignee_name ?? "");
  const [due, setDue] = useState(task.due_date ?? "");
  const [eventId, setEventId] = useState<number | "">(task.event_id ?? "");
  const [error, setError] = useState("");
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { setError("The task needs a title."); return; }
    try {
      await api.editTask(task.id, { title: title.trim(), assignee_name: assignee.trim() || null, due_date: due || null, event_id: eventId === "" ? null : eventId });
      await reload(); toast.show("Task saved"); close();
    } catch (err) { setError((err as Error).message); }
  };
  return (
    <form className="p-form" onSubmit={save}>
      <label className="p-field"><span className="p-label">Task</span><input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="p-field"><span className="p-label">Who’s doing it <em>optional</em></span><input value={assignee} onChange={(e) => setAssignee(e.target.value)} placeholder="e.g. Puja, Papa, Mama ji" /></label>
      <label className="p-field"><span className="p-label">Due date <em>optional</em></span><input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
      <label className="p-field"><span className="p-label">For which function <em>optional</em></span>
        <select value={eventId} onChange={(e) => setEventId(e.target.value ? Number(e.target.value) : "")}>
          <option value="">Not linked</option>
          {sortedEvents(events).map((ev) => <option key={ev.id} value={ev.id}>{ev.name}</option>)}
        </select>
      </label>
      {error && <p className="p-error" role="alert">{error}</p>}
      <button type="submit" className="p-primary">Save task</button>
      <button type="button" className="p-danger-link" onClick={() => { onDelete(); close(); }}>Delete task</button>
    </form>
  );
}
