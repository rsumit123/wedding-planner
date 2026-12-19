import type { ApiEvent } from "../api";

export const money = (value: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);

const at = (date: string) => new Date(`${date}T00:00:00`);
export const shortDate = (date: string) => at(date).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
export const dayDate = (date: string) => at(date).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** Whole days from today to `date` (negative = past). */
export const daysFromToday = (date: string) => Math.round((at(date).getTime() - at(todayISO()).getTime()) / 86400000);

export const sideLabel = (side: "bride" | "groom" | "both") =>
  side === "bride" ? "Bride’s side" : side === "groom" ? "Groom’s side" : "Both families";

export function ago(iso: string, now = Date.now()) {
  const t = new Date(iso.endsWith("Z") || iso.includes("+") ? iso : `${iso}Z`).getTime(); // API stores UTC
  const mins = Math.max(0, Math.round((now - t) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

export const sortedEvents = (events: ApiEvent[]) => [...events].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
