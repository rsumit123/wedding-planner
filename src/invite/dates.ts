import type { ApiEvent } from '../api';

const at = (date: string) => new Date(`${date}T00:00:00`);

export const longDate = (date: string) =>
  at(date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'long' });

export const fullDate = (date: string) =>
  at(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

export const dayParts = (date: string) => {
  const d = at(date);
  return { day: d.getDate(), month: d.toLocaleDateString('en-IN', { month: 'short' }), weekday: d.toLocaleDateString('en-IN', { weekday: 'long' }) };
};

export const weddingEvent = (events: ApiEvent[]) =>
  events.find((e) => e.slug === 'wedding') ?? [...events].sort((a, b) => b.date.localeCompare(a.date))[0];

/** Parses "After 8:00 PM" style notes into an hour/minute; falls back to evening. */
export function weddingStart(event: ApiEvent | undefined): Date | null {
  if (!event) return null;
  const m = /(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i.exec(event.time_note ?? '');
  let hour = 18, minute = 0;
  if (m) { hour = (Number(m[1]) % 12) + (m[3].toUpperCase() === 'PM' ? 12 : 0); minute = Number(m[2] ?? 0); }
  const d = at(event.date); d.setHours(hour, minute, 0, 0);
  return d;
}

export const daysUntil = (when: Date | null, now = Date.now()) =>
  when ? Math.max(0, Math.ceil((when.getTime() - now) / 86400000)) : null;
