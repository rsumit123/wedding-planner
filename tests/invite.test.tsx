import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, vi } from 'vitest';
import App from '../src/App';
import { api, NotFoundError, type RsvpInvite } from '../src/api';
import { parseRoute } from '../src/router';
import { RsvpForm } from '../src/invite/RsvpForm';
import { daysUntil, weddingStart } from '../src/invite/dates';

const ev = (id: number, slug: string, name: string, date: string, time_note = '') =>
  ({ id, slug, name, date, time_note, venue: '', side: 'both' as const, attachments: [] });
const tilak = ev(1, 'tilak', 'Lagan & Tilak', '2027-02-22');
const wedding = ev(3, 'wedding', 'Wedding ceremony', '2027-02-27', 'After 8:00 PM');
const invite = (): RsvpInvite => ({
  guest_name: 'Satyam',
  note: '',
  events: [{ ...tilak, status: 'pending', guests_count: 0 }, { ...wedding, status: 'pending', guests_count: 0 }],
});

beforeEach(() => {
  window.history.replaceState({}, '', '/');
  vi.spyOn(api, 'publicEvents').mockResolvedValue([tilak, wedding]);
  vi.spyOn(api, 'publicGallery').mockResolvedValue([]);
  vi.spyOn(api, 'me').mockRejectedValue(new Error('no'));
});
afterEach(() => vi.restoreAllMocks());

it('parses invite, planner and public paths', () => {
  expect(parseRoute('/i/3f9a0c1d2e')).toEqual({ kind: 'invite', token: '3f9a0c1d2e' });
  expect(parseRoute('/planner/')).toEqual({ kind: 'planner' });
  expect(parseRoute('/')).toEqual({ kind: 'public' });
  expect(parseRoute('/i/../../x')).toEqual({ kind: 'public' });
});

it('reads the wedding start time from the event note', () => {
  const start = weddingStart(wedding)!;
  expect([start.getFullYear(), start.getMonth(), start.getDate(), start.getHours()]).toEqual([2027, 1, 27, 20]);
  expect(daysUntil(start, new Date('2027-02-26T20:00:00').getTime())).toBe(1);
});

it('greets an invited guest by name and shows only their celebrations with an RSVP', async () => {
  window.history.replaceState({}, '', '/i/abc123token');
  vi.spyOn(api, 'rsvp').mockResolvedValue({ ...invite(), events: [{ ...wedding, status: 'pending', guests_count: 0 }] });
  render(<App />);
  expect(await screen.findByText('Dear Satyam,')).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Will you join us?' })).toBeVisible();
  expect(screen.getByText('Your celebrations')).toBeVisible();
  expect(screen.queryByText('Lagan & Tilak')).not.toBeInTheDocument();
  expect(api.rsvp).toHaveBeenCalledWith('abc123token');
});

it('explains an invalid invite link but still shows the public invitation', async () => {
  window.history.replaceState({}, '', '/i/deadbeef00');
  vi.spyOn(api, 'rsvp').mockRejectedValue(new NotFoundError('Not found'));
  render(<App />);
  expect(await screen.findByText(/invite link isn’t valid/i)).toBeVisible();
  expect(screen.getByText(/with the blessings of our families/i)).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Will you join us?' })).not.toBeInTheDocument();
});

it('sends per-event answers with headcounts and then thanks the guest', async () => {
  const user = userEvent.setup();
  const submit = vi.spyOn(api, 'submitRsvp').mockResolvedValue({ ok: true });
  const saved = vi.fn();
  render(<RsvpForm token="tok123456" invite={invite()} onSaved={saved} />);
  const [attendTilak, , attendWedding] = screen.getAllByRole('radio');
  await user.click(attendTilak);
  await user.click(screen.getByRole('button', { name: 'More guests for Lagan & Tilak' }));
  await user.click(screen.getByRole('button', { name: 'More guests for Lagan & Tilak' }));
  await user.click(attendWedding);
  await user.click(screen.getAllByRole('radio', { name: 'Can’t make it' })[1]);
  await user.type(screen.getByRole('textbox'), 'Blessings!');
  await user.click(screen.getByRole('button', { name: /send/i }));
  expect(submit).toHaveBeenCalledWith('tok123456', { 1: 'accepted', 3: 'declined' }, { 1: 3, 3: 0 }, 'Blessings!');
  expect(await screen.findByText(/can’t wait to see you/i)).toBeVisible();
  expect(screen.getByText(/3 guests/)).toBeVisible();
  expect(saved).toHaveBeenCalled();
});

it('asks for at least one answer and keeps answers when sending fails', async () => {
  const user = userEvent.setup();
  vi.spyOn(api, 'submitRsvp').mockRejectedValue(new Error('offline'));
  render(<RsvpForm token="tok123456" invite={invite()} />);
  await user.click(screen.getByRole('button', { name: /send/i }));
  expect(screen.getByRole('alert')).toHaveTextContent(/at least one/i);
  await user.click(screen.getAllByRole('radio', { name: 'Joyfully attending' })[0]);
  await user.click(screen.getByRole('button', { name: /send/i }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/couldn’t send/i);
  expect(screen.getAllByRole('radio', { name: 'Joyfully attending' })[0]).toHaveAttribute('aria-checked', 'true');
});
