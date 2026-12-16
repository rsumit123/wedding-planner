import { useState } from 'react';
import { api, type RsvpInvite, type RsvpStatus } from '../api';
import { longDate } from './dates';

type Answer = { status: RsvpStatus; count: number };
const MAX_PARTY = 20;

export function RsvpForm({ token, invite, onSaved }: { token: string; invite: RsvpInvite; onSaved?: () => void }) {
  const [answers, setAnswers] = useState<Record<number, Answer>>(() =>
    Object.fromEntries(invite.events.map((e) => [e.id, { status: e.status, count: Math.max(1, e.guests_count || 1) }])),
  );
  const [note, setNote] = useState(invite.note ?? '');
  const [state, setState] = useState<'editing' | 'saving' | 'saved'>(
    invite.events.length > 0 && invite.events.every((e) => e.status !== 'pending') ? 'saved' : 'editing',
  );
  const [error, setError] = useState('');
  const set = (id: number, patch: Partial<Answer>) => setAnswers((a) => ({ ...a, [id]: { ...a[id], ...patch } }));
  const answered = Object.values(answers).filter((a) => a.status !== 'pending').length;
  const attendingTotal = invite.events.reduce((n, e) => Math.max(n, answers[e.id].status === 'accepted' ? answers[e.id].count : 0), 0);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!answered) { setError('Please choose an answer for at least one celebration.'); return; }
    setError(''); setState('saving');
    const statuses: Record<number, RsvpStatus> = {}; const counts: Record<number, number> = {};
    for (const e of invite.events) {
      const a = answers[e.id];
      if (a.status === 'pending') continue;
      statuses[e.id] = a.status;
      counts[e.id] = a.status === 'accepted' ? a.count : 0;
    }
    try {
      await api.submitRsvp(token, statuses, counts, note.trim());
      setState('saved'); onSaved?.();
    } catch {
      setState('editing'); setError('We couldn’t send your reply. Please check your connection and try again — your answers are still here.');
    }
  };

  if (state === 'saved') {
    const going = invite.events.filter((e) => answers[e.id].status === 'accepted');
    return (
      <div className="rsvp-thanks" role="status">
        <p className="rsvp-thanks-mark" aria-hidden="true">✦</p>
        <h3>{going.length ? 'Thank you — we can’t wait to see you!' : 'Thank you for letting us know.'}</h3>
        {going.length > 0 ? (
          <ul>
            {going.map((e) => <li key={e.id}><strong>{e.name}</strong> · {longDate(e.date)} · {answers[e.id].count} {answers[e.id].count === 1 ? 'guest' : 'guests'}</li>)}
          </ul>
        ) : <p>You’ll be missed. Our blessings and love are with you.</p>}
        <button type="button" className="rsvp-secondary" onClick={() => setState('editing')}>Change my answers</button>
      </div>
    );
  }

  return (
    <form className="rsvp-form" onSubmit={submit} noValidate>
      {invite.events.map((e) => {
        const a = answers[e.id];
        return (
          <fieldset key={e.id} className={`rsvp-event is-${a.status}`}>
            <legend>
              <strong>{e.name}</strong>
              <small>{longDate(e.date)}{e.time_note ? ` · ${e.time_note}` : ''}{e.venue ? ` · ${e.venue}` : ''}</small>
            </legend>
            <div className="rsvp-choice" role="radiogroup" aria-label={`Will you attend ${e.name}?`}>
              <button type="button" role="radio" aria-checked={a.status === 'accepted'} className={a.status === 'accepted' ? 'on' : ''} onClick={() => set(e.id, { status: 'accepted' })}>Joyfully attending</button>
              <button type="button" role="radio" aria-checked={a.status === 'declined'} className={a.status === 'declined' ? 'on' : ''} onClick={() => set(e.id, { status: 'declined' })}>Can’t make it</button>
            </div>
            {a.status === 'accepted' && (
              <div className="rsvp-count">
                <span id={`count-${e.id}`}>How many of you?</span>
                <div className="stepper" aria-labelledby={`count-${e.id}`}>
                  <button type="button" aria-label={`Fewer guests for ${e.name}`} disabled={a.count <= 1} onClick={() => set(e.id, { count: a.count - 1 })}>−</button>
                  <output aria-live="polite" aria-label={`Guests for ${e.name}`}>{a.count}</output>
                  <button type="button" aria-label={`More guests for ${e.name}`} disabled={a.count >= MAX_PARTY} onClick={() => set(e.id, { count: a.count + 1 })}>+</button>
                </div>
              </div>
            )}
          </fieldset>
        );
      })}
      <label className="rsvp-note">
        A note for Sumit &amp; Puja <span>(optional)</span>
        <textarea value={note} maxLength={1000} rows={3} onChange={(e) => setNote(e.target.value)} placeholder="Blessings, travel plans, anything we should know…" />
      </label>
      {error && <p className="rsvp-error" role="alert">{error}</p>}
      <button type="submit" className="rsvp-submit" disabled={state === 'saving'}>
        {state === 'saving' ? 'Sending…' : attendingTotal ? `Send RSVP` : 'Send my reply'}
      </button>
    </form>
  );
}
