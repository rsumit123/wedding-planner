import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  Globe,
  Home,
  Images,
  ListChecks,
  LogOut,
  Menu,
  NotebookPen,
  UsersRound,
  Wallet,
} from "lucide-react";
import { Budget } from "./planner/Budget";
import { Events } from "./planner/Events";
import { Gallery } from "./planner/Gallery";
import { Notes } from "./planner/Notes";
import { Guests } from "./planner/Guests";
import { Tasks } from "./planner/Tasks";
import { Today } from "./planner/Today";
import { ToastProvider } from "./planner/ui";
import "./planner/planner.css";
import couplePhoto from "./assets/sumit-puja-wedding.jpg";
import {
  api,
  type ApiEvent,
  type ApiTask,
} from "./api";
import { InviteSite } from "./invite/InviteSite";
import { daysUntil, fullDate, weddingEvent, weddingStart } from "./invite/dates";
import { navigate, useRoute } from "./router";

const nav = [
  "Today",
  "Tasks",
  "Events",
  "Guests & RSVPs",
  "Budget & vendors",
  "Gallery",
  "Notes",
  "Public invite",
];

function Login({
  onSignedIn,
  error,
  setError,
}: {
  onSignedIn: () => Promise<void>;
  error: string;
  setError: (value: string) => void;
}) {
  const [username, setUsername] = useState("sumit-puja");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.login(username, password);
      await onSignedIn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="organiser-login">
      <section className="login-card">
        <div className="login-copy">
          <p className="eyebrow">Family organiser access</p>
          <h1>
            Sumit <em>&amp;</em> Puja
          </h1>
          <p>Sign in to keep every wedding detail together.</p>
        </div>
        <img src={couplePhoto} alt="Sumit and Puja in their wedding outfits" />
        <form onSubmit={submit}>
          <label>
            Username
            <input
              aria-label="Username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>
          <label>
            Password
            <input
              aria-label="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              type="password"
            />
          </label>
          <button disabled={busy} type="submit">
            {busy ? "Signing in…" : "Sign in to planner"}
          </button>
          {error && <p role="alert">{error}</p>}
        </form>
      </section>
    </main>
  );
}

export default function App() {
  const route = useRoute();
  const [page, setPage] = useState("Today");
  const [entryView, setEntryView] = useState<"public" | "login" | "planner">(
    "public",
  );
  const [authChecked, setAuthChecked] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [noteToOpen, setNoteToOpen] = useState<number | null>(null);
  const [tasks, setTasks] = useState<ApiTask[]>([]);
  const [events, setEvents] = useState<ApiEvent[]>([]);
  const [signedIn, setSignedIn] = useState(false);
  const [error, setError] = useState("");
  const wedding = useMemo(() => weddingEvent(events), [events]);
  const days = daysUntil(weddingStart(wedding));
  const load = async () => {
    const [remoteTasks, remoteEvents] = await Promise.all([
      api.tasks(),
      api.events(),
    ]);
    setTasks(remoteTasks);
    setEvents(remoteEvents);
  };
  useEffect(() => {
    api
      .me()
      .then(() => setSignedIn(true))
      .catch(() => undefined)
      .finally(() => setAuthChecked(true));
  }, []);
  useEffect(() => {
    if (route.kind !== "planner") return;
    if (signedIn && entryView === "public") {
      setEntryView("planner");
      setPage("Today");
      load().catch((e) => setError((e as Error).message));
    } else if (!signedIn && authChecked) setEntryView("login");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.kind, signedIn, authChecked]);
  const openPlanner = async () => {
    navigate("/planner");
    if (!signedIn) {
      setEntryView("login");
      return;
    }
    setEntryView("planner");
    setPage("Today");
    setError("");
    try {
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const goTo = (target: string) => {
    setPage(target);
    setMoreOpen(false);
    window.scrollTo(0, 0);
  };
  const logout = async () => {
    setMoreOpen(false);
    try {
      await api.logout();
    } catch {
      /* the cookie may already be gone */
    }
    setSignedIn(false);
    setEntryView("login");
  };
  const reloadTasks = async () => setTasks(await api.tasks());
  const reloadEvents = async () => setEvents(await api.events());
  if (route.kind !== "planner")
    return (
      <InviteSite
        token={route.kind === "invite" ? route.token : undefined}
        onPlannerLogin={openPlanner}
      />
    );
  if (page === "Public invite")
    return <InviteSite onPlannerLogin={() => setPage("Today")} />;
  if (!signedIn && !authChecked && entryView !== "login")
    return <div className="planner-loading" aria-busy="true" />;
  if (entryView === "login" || !signedIn)
    return (
      <Login
        onSignedIn={async () => {
          setSignedIn(true);
          await load();
          setEntryView("planner");
          setPage("Today");
        }}
        error={error}
        setError={setError}
      />
    );
  return (
    <ToastProvider>
    <div className="app-shell">
      <aside className="sidebar">
        <div className="side-brand">
          <span className="mini-rangoli">✦</span>
          <span>SUMIT &amp; PUJA</span>
        </div>
        <nav>
          {nav.map((item) => (
            <button
              key={item}
              className={page === item ? "nav-item active" : "nav-item"}
              onClick={() => setPage(item)}
            >
              {item === "Today" && <span className="nav-dot" />}
              {item}
            </button>
          ))}
        </nav>
        <div className="side-footer">
          <span>Wedding week</span>
          <strong>{weekRange(events)}</strong>
        </div>
      </aside>
      <main className="workspace">
        <header className="planner-top">
          <span className="planner-mono" aria-hidden="true">
            S <i>&amp;</i> P
          </span>
          <h1>{page}</h1>
          {days !== null && (
            <span className="days-chip" title={wedding ? fullDate(wedding.date) : undefined}>
              {days} {days === 1 ? "day" : "days"}
            </span>
          )}
        </header>
        {error && <p className="p-error p-screen-error" role="alert">{error}</p>}
        {page === "Today" ? (
          <Today tasks={tasks} events={events} reloadTasks={reloadTasks} go={goTo} openNote={(id) => { setNoteToOpen(id); goTo("Notes"); }} />
        ) : page === "Tasks" ? (
          <Tasks tasks={tasks} events={events} reload={reloadTasks} />
        ) : page === "Events" ? (
          <Events events={events} reload={reloadEvents} />
        ) : page === "Guests & RSVPs" ? (
          <Guests events={events} />
        ) : page === "Gallery" ? (
          <Gallery events={events} />
        ) : page === "Notes" ? (
          <Notes key={noteToOpen ?? "list"} openId={noteToOpen} />
        ) : (
          <Budget />
        )}
      </main>
      <nav className="tabbar" aria-label="Planner sections">
        {TABS.map(({ page: target, label, Icon }) => (
          <button
            key={target}
            type="button"
            className={page === target && !moreOpen ? "on" : ""}
            aria-current={page === target ? "page" : undefined}
            onClick={() => goTo(target)}
          >
            <Icon size={22} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
        <button
          type="button"
          className={moreOpen || MORE_PAGES.includes(page) ? "on" : ""}
          aria-expanded={moreOpen}
          aria-haspopup="menu"
          onClick={() => setMoreOpen((open) => !open)}
        >
          <Menu size={22} aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>
      {moreOpen && (
        <div className="more-backdrop" onClick={() => setMoreOpen(false)}>
          <div className="more-sheet" role="menu" aria-label="More sections" onClick={(e) => e.stopPropagation()}>
            <button type="button" role="menuitem" onClick={() => goTo("Events")}>
              <CalendarDays size={20} aria-hidden="true" /> Events &amp; venues
            </button>
            <button type="button" role="menuitem" onClick={() => { setNoteToOpen(null); goTo("Notes"); }}>
              <NotebookPen size={20} aria-hidden="true" /> Notes &amp; family info
            </button>
            <button type="button" role="menuitem" onClick={() => goTo("Gallery")}>
              <Images size={20} aria-hidden="true" /> Photo gallery
            </button>
            <button type="button" role="menuitem" onClick={() => goTo("Public invite")}>
              <Globe size={20} aria-hidden="true" /> Public invite
            </button>
            <button type="button" role="menuitem" className="danger" onClick={logout}>
              <LogOut size={20} aria-hidden="true" /> Log out
            </button>
          </div>
        </div>
      )}
    </div>
    </ToastProvider>
  );
}

const TABS = [
  { page: "Today", label: "Today", Icon: Home },
  { page: "Tasks", label: "Tasks", Icon: ListChecks },
  { page: "Guests & RSVPs", label: "Guests", Icon: UsersRound },
  { page: "Budget & vendors", label: "Budget", Icon: Wallet },
];
const MORE_PAGES = ["Events", "Gallery", "Notes"];

function weekRange(events: ApiEvent[]) {
  if (!events.length) return "Dates to follow";
  const dates = events.map((e) => e.date).sort();
  const fmt = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  return dates[0] === dates[dates.length - 1] ? fmt(dates[0]) : `${fmt(dates[0])} — ${fmt(dates[dates.length - 1])}`;
}
