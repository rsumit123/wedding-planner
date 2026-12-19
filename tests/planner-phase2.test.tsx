import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, vi } from 'vitest';
import App from '../src/App';
import { api, type ApiGuest, type ApiTask, type ApiVendor } from '../src/api';
import { ToastProvider, useToast } from '../src/planner/ui';
import { todayISO } from '../src/planner/format';

const ev = (id: number, slug: string, name: string, date: string, time_note = '') =>
  ({ id, slug, name, date, time_note, venue: '', side: 'both' as const, attachments: [] });
const tilak = ev(1, 'tilak', 'Lagan & Tilak', '2027-02-22');
const wedding = ev(3, 'wedding', 'Wedding ceremony', '2027-02-27', 'After 8:00 PM');
const band = (over: Partial<ApiVendor> = {}): ApiVendor => ({
  id: 44, name: 'Shiv shankar band', category: 'Band', phone: '+91 99341 26059', side: 'groom', amount: 35000, paid_amount: 10000,
  payments: [{ id: 5, vendor_id: 44, amount: 10000, paid_on: null, note: 'Paid earlier' }],
  attachments: [{ id: 91, filename: 'band-receipt.jpg', mime_type: 'image/jpeg', url: '/attachments/91' }], ...over,
});
const tent: ApiVendor = { id: 45, name: 'Tent house', category: 'Decor', phone: '', side: 'both', amount: 50000, paid_amount: 50000, payments: [], attachments: [] };

function plannerAt(page: 'Today' | 'Tasks' | 'Guests' | 'Budget', data: { tasks?: ApiTask[]; guests?: ApiGuest[]; vendors?: ApiVendor[] } = {}) {
  window.history.replaceState({}, '', '/planner');
  vi.spyOn(api, 'me').mockResolvedValue({ username: 'sumit-puja' });
  vi.spyOn(api, 'tasks').mockResolvedValue(data.tasks ?? []);
  vi.spyOn(api, 'events').mockResolvedValue([tilak, wedding]);
  vi.spyOn(api, 'vendors').mockResolvedValue(data.vendors ?? []);
  vi.spyOn(api, 'budgetSummary').mockResolvedValue({ planned_total: 85000, paid_total: 60000, due_total: 25000 });
  vi.spyOn(api, 'rsvpSummary').mockResolvedValue([{ event_id: 3, name: 'Wedding ceremony', date: '2027-02-27', accepted: 1, declined: 0, pending: 2, headcount: 4 }]);
  vi.spyOn(api, 'activity').mockResolvedValue([{ actor: 'sumit-puja', action: 'Added vendor: Tent house', created_at: new Date().toISOString() }]);
  vi.spyOn(api, 'guests').mockResolvedValue(data.guests ?? []);
  render(<App />);
  return async () => {
    const tabs = await screen.findByRole('navigation', { name: 'Planner sections' });
    if (page !== 'Today') await userEvent.click(within(tabs).getByRole('button', { name: page }));
  };
}

beforeEach(() => window.history.replaceState({}, '', '/'));
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

/* ---------------- Today ---------------- */
it('Today shows the countdown and what needs attention, and ticks tasks off in place', async () => {
  const user = userEvent.setup();
  const tasks: ApiTask[] = [
    { id: 1, title: 'Book photographer', assignee_name: 'Puja', due_date: '2020-01-01', event_id: null, status: 'open' },
    { id: 2, title: 'Already done', assignee_name: null, due_date: null, event_id: null, status: 'done' },
  ];
  const guests: ApiGuest[] = [
    { id: 1, name: 'A', side: 'bride', phone: null, note: '', all_events: true, event_ids: [3], rsvps: { 3: { status: 'pending', guests_count: 0 } } },
    { id: 2, name: 'B', side: 'groom', phone: null, note: '', all_events: true, event_ids: [3], rsvps: { 3: { status: 'accepted', guests_count: 4 } } },
  ];
  const done = vi.spyOn(api, 'updateTask').mockResolvedValue({ ...tasks[0], status: 'done' });
  await plannerAt('Today', { tasks, guests, vendors: [band(), tent] })();
  expect(await screen.findByText('days to go')).toBeVisible();
  expect(screen.getByText(/Wedding · Sat, 27 Feb · After 8:00 PM/)).toBeVisible();
  expect(screen.getByText(/Overdue 1 Jan · Puja/)).toBeVisible();
  expect(screen.queryByText('Already done')).not.toBeInTheDocument();
  expect(await screen.findByText('₹25,000 still to pay')).toBeVisible();
  expect(screen.queryByText('Tent house')).not.toBeInTheDocument(); // fully paid
  expect(await screen.findByText('1 guest hasn’t replied')).toBeVisible();
  expect(screen.getByText('Added vendor: Tent house')).toBeVisible();
  await user.click(screen.getByRole('checkbox', { name: 'Mark done: Book photographer' }));
  expect(done).toHaveBeenCalledWith(1, 'done');
});

/* ---------------- Budget ---------------- */
it('Budget lists bookings by amount due with a call link and receipt count', async () => {
  await plannerAt('Budget', { vendors: [tent, band()] })();
  const rows = await screen.findAllByRole('button', { name: /^Open / });
  expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual(['Open Shiv shankar band', 'Open Tent house']);
  expect(screen.getByText('₹25,000 due')).toBeVisible();
  expect(screen.getByText('Fully paid')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Call Shiv shankar band (+91 99341 26059)' })).toHaveAttribute('href', 'tel:+919934126059');
  expect(screen.getByText('₹25,000')).toBeVisible(); // still to pay summary
});

it('records a payment without a date, and marks a vendor fully paid with today’s date', async () => {
  const user = userEvent.setup();
  const add = vi.spyOn(api, 'addPayment').mockResolvedValue(band());
  await plannerAt('Budget', { vendors: [band()] })();
  await user.click(await screen.findByRole('button', { name: 'Open Shiv shankar band' }));
  const sheet = screen.getByRole('dialog', { name: 'Shiv shankar band' });
  expect(within(sheet).getByText('No date · Paid earlier')).toBeVisible();
  await user.click(within(sheet).getByRole('button', { name: /add payment/i }));
  const form = within(sheet).getByRole('form', { name: 'New payment' });
  await user.type(within(form).getByLabelText('Amount (₹)'), '5000');
  expect(within(form).getByLabelText('Amount (₹)')).toHaveValue('5,000');
  expect(within(form).getByLabelText(/Date paid/)).toHaveValue(todayISO());
  await user.click(within(form).getByRole('button', { name: 'No date' }));
  await user.type(within(form).getByLabelText(/Note/), 'UPI advance');
  await user.click(within(form).getByRole('button', { name: 'Record payment' }));
  expect(add).toHaveBeenCalledWith(44, 5000, null, 'UPI advance');
  await user.click(await within(sheet).findByRole('button', { name: 'Mark fully paid' }));
  expect(add).toHaveBeenLastCalledWith(44, 25000, todayISO(), 'Final payment');
});

it('adds a vendor with what was already paid, then keeps the sheet open for receipts', async () => {
  const user = userEvent.setup();
  const created = band({ id: 77, name: 'Halwai', category: 'Caterer', phone: '', amount: 120000, paid_amount: 20000, payments: [], attachments: [] });
  const save = vi.spyOn(api, 'saveVendor').mockResolvedValue(created);
  await plannerAt('Budget')();
  (api.vendors as ReturnType<typeof vi.fn>).mockResolvedValue([created]);
  await user.click(await screen.findByRole('button', { name: 'Vendor' }));
  const sheet = screen.getByRole('dialog', { name: 'New vendor' });
  await user.type(within(sheet).getByLabelText('Vendor name'), 'Halwai');
  await user.type(within(sheet).getByLabelText('Category'), 'Caterer');
  await user.click(within(sheet).getByRole('radio', { name: 'Groom' }));
  await user.type(within(sheet).getByLabelText('Total cost (₹)'), '120000');
  await user.type(within(sheet).getByLabelText(/Already paid/), '20000');
  await user.click(within(sheet).getByRole('button', { name: 'Add vendor' }));
  expect(save).toHaveBeenCalledWith(null, { name: 'Halwai', category: 'Caterer', phone: '', side: 'groom', amount: 120000, paid_amount: 20000 });
  expect(await screen.findByRole('dialog', { name: 'Halwai' })).toBeVisible();
  expect(screen.getByLabelText('Add receipt: choose photos')).toBeInTheDocument();
});

it('uploads receipts one by one with retry on failure, and deletes from the viewer', async () => {
  const user = userEvent.setup();
  const upload = vi.spyOn(api, 'uploadAttachmentWithProgress')
    .mockRejectedValueOnce(new Error('Could not reach the wedding API.'))
    .mockResolvedValue({ id: 92, filename: 'bill.png', mime_type: 'image/png', url: '/attachments/92' });
  const del = vi.spyOn(api, 'deleteAttachment').mockResolvedValue({ ok: true });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  await plannerAt('Budget', { vendors: [band()] })();
  await user.click(await screen.findByRole('button', { name: 'Open Shiv shankar band' }));
  await user.upload(screen.getByLabelText('Add receipt: choose photos'), new File(['x'], 'bill.png', { type: 'image/png' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/could not reach/i);
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
  expect(upload.mock.calls[1].slice(0, 2)).toEqual(['vendors', 44]);
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument());
  await user.click(screen.getByRole('button', { name: 'View band-receipt.jpg' }));
  expect(screen.getByText('₹10,000 paid of ₹35,000')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Delete photo' }));
  expect(del).toHaveBeenCalledWith(91);
});

/* ---------------- Undo toast ---------------- */
it('undoable deletes wait 5 seconds and can be undone', async () => {
  vi.useFakeTimers();
  const calls: string[] = [];
  function Harness() {
    const toast = useToast();
    const go = () => toast.undoable({ message: 'Band deleted', hide: () => calls.push('hide'), restore: () => calls.push('restore'), commit: async () => { calls.push('commit'); } });
    return <button onClick={go}>delete</button>;
  }
  render(<ToastProvider><Harness /></ToastProvider>);
  act(() => screen.getByText('delete').click());
  expect(screen.getByRole('status')).toHaveTextContent('Band deleted');
  act(() => screen.getByRole('button', { name: 'Undo' }).click());
  await act(async () => { vi.advanceTimersByTime(6000); });
  expect(calls).toEqual(['hide', 'restore']);
  act(() => screen.getByText('delete').click());
  await act(async () => { vi.advanceTimersByTime(5100); });
  expect(calls).toEqual(['hide', 'restore', 'hide', 'commit']);
});

/* ---------------- Guests ---------------- */
const guestList = (n: number): ApiGuest[] => Array.from({ length: n }, (_, i) => ({
  id: i + 1, name: i === n - 1 ? 'Puja Sharma family' : `Guest family ${i + 1}`, side: i % 2 ? 'groom' : 'bride', phone: i === 0 ? '98765 43210' : null,
  note: '', all_events: true, event_ids: [1, 3], token: `tok${i + 1}aaaa`,
  rsvps: { 1: { status: i === 2 ? 'accepted' : 'pending', guests_count: i === 2 ? 3 : 0 }, 3: { status: 'pending', guests_count: 0 } },
}));

it('Guests: search, filters, “show more”, and WhatsApp straight to the guest’s number', async () => {
  const user = userEvent.setup();
  await plannerAt('Guests', { guests: guestList(35) })();
  expect(await screen.findByText('Guest family 1')).toBeVisible();
  expect(screen.queryByText('Puja Sharma family')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Show 5 more' }));
  expect(screen.getByText('Puja Sharma family')).toBeVisible();
  const wa = screen.getByRole('link', { name: 'Share invite with Guest family 1 on WhatsApp' });
  expect(wa.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
  expect(decodeURIComponent(wa.getAttribute('href')!)).toContain('https://wedding.skdev.one/i/tok1aaaa');
  await user.click(screen.getByRole('tab', { name: /Coming/ }));
  expect(screen.getAllByRole('button', { name: /^Open / })).toHaveLength(1);
  expect(screen.getByText('Coming to 1 (3 people)')).toBeVisible();
  await user.click(screen.getByRole('tab', { name: /^All/ }));
  await user.type(screen.getByRole('searchbox', { name: 'Search guests' }), 'puja');
  expect(screen.getAllByRole('button', { name: /^Open / })).toHaveLength(1);
  expect(screen.getByText('4 coming')).toBeVisible(); // per-function strip
});

it('Guests: edit phone & note, record a phone RSVP, and copy the link from the sheet', async () => {
  const user = userEvent.setup();
  const edit = vi.spyOn(api, 'editGuest').mockResolvedValue(guestList(1)[0]);
  const rsvp = vi.spyOn(api, 'setGuestRsvp').mockResolvedValue({ ok: true });
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  await plannerAt('Guests', { guests: guestList(2) })();
  await user.click(await screen.findByRole('button', { name: 'Open Guest family 1' }));
  const sheet = screen.getByRole('dialog', { name: 'Guest family 1' });
  await user.click(within(sheet).getByRole('button', { name: 'Copy invite link for Guest family 1' }));
  expect(writeText).toHaveBeenCalledWith('https://wedding.skdev.one/i/tok1aaaa');
  await user.clear(within(sheet).getByLabelText(/WhatsApp \/ phone/));
  await user.type(within(sheet).getByLabelText(/WhatsApp \/ phone/), '91234 56789');
  await user.type(within(sheet).getByLabelText(/Note/), 'Veg');
  const wed = within(sheet).getByRole('radiogroup', { name: 'RSVP for Wedding ceremony' });
  await user.click(within(wed).getByRole('radio', { name: 'Coming' }));
  await user.click(within(sheet).getByRole('button', { name: 'More people for Wedding ceremony' }));
  await user.click(within(sheet).getByRole('button', { name: 'Save guest' }));
  expect(edit).toHaveBeenCalledWith(1, { name: 'Guest family 1', side: 'bride', all_events: true, event_ids: [1, 3], phone: '91234 56789', note: 'Veg' });
  expect(rsvp).toHaveBeenCalledWith(1, { 3: 'accepted' }, { 3: 2 });
});

it('Guests: adding a guest creates the invite and shows the link to share', async () => {
  const user = userEvent.setup();
  const created: ApiGuest = { id: 50, name: 'Verma family', side: 'groom', phone: null, note: '', all_events: true, event_ids: [1, 3], token: 'newtoken123', rsvps: { 1: { status: 'pending', guests_count: 0 } } };
  const add = vi.spyOn(api, 'addGuest').mockResolvedValue({ ...created, token: null, rsvps: {} });
  const invite = vi.spyOn(api, 'inviteGuest').mockResolvedValue({ id: 9, token: 'newtoken123' });
  await plannerAt('Guests')();
  (api.guests as ReturnType<typeof vi.fn>).mockResolvedValue([created]);
  await user.click(await screen.findByRole('button', { name: /Guest$/ }));
  const sheet = screen.getByRole('dialog', { name: 'New guest' });
  await user.type(within(sheet).getByLabelText('Guest or family name'), 'Verma family');
  await user.click(within(sheet).getByRole('radio', { name: 'Groom’s side' }));
  await user.click(within(sheet).getByRole('button', { name: 'Add guest & create invite' }));
  expect(add).toHaveBeenCalledWith('Verma family', 'groom', null, '');
  expect(invite).toHaveBeenCalledWith(50, true, []);
  const opened = await screen.findByRole('dialog', { name: 'Verma family' });
  expect(within(opened).getByText('wedding.skdev.one/i/newtoken123')).toBeVisible();
  expect(within(opened).getByRole('link', { name: /Send on WhatsApp/ })).toBeVisible();
});

/* ---------------- Tasks ---------------- */
it('Tasks: edit details in a sheet and delete with undo', async () => {
  const user = userEvent.setup();
  const tasks: ApiTask[] = [{ id: 7, title: 'Book tent', assignee_name: null, due_date: null, event_id: null, status: 'open' }];
  const edit = vi.spyOn(api, 'editTask').mockResolvedValue({ id: 7 });
  await plannerAt('Tasks', { tasks })();
  await user.click(await screen.findByRole('button', { name: 'Edit task Book tent' }));
  const sheet = screen.getByRole('dialog', { name: 'Edit task' });
  await user.type(within(sheet).getByLabelText(/Who’s doing it/), 'Papa');
  await user.type(within(sheet).getByLabelText(/Due date/), '2027-01-15');
  await user.selectOptions(within(sheet).getByLabelText(/For which function/), '1');
  await user.click(within(sheet).getByRole('button', { name: 'Save task' }));
  expect(edit).toHaveBeenCalledWith(7, { title: 'Book tent', assignee_name: 'Papa', due_date: '2027-01-15', event_id: 1 });
  await user.click(screen.getByRole('button', { name: 'Edit task Book tent' }));
  await user.click(within(screen.getByRole('dialog', { name: 'Edit task' })).getByRole('button', { name: 'Delete task' }));
  expect(await screen.findByText('Task deleted')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Edit task Book tent' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(screen.getByRole('button', { name: 'Edit task Book tent' })).toBeVisible();
});

/* ---------------- Events & Gallery (under More) ---------------- */
it('Events: edit a function’s time, and deleting asks first', async () => {
  const user = userEvent.setup();
  const update = vi.spyOn(api, 'updateEvent').mockResolvedValue(wedding);
  const del = vi.spyOn(api, 'deleteEvent').mockResolvedValue({ ok: true });
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  await plannerAt('Today')();
  await user.click(screen.getByRole('button', { name: 'More' }));
  await user.click(screen.getByRole('menuitem', { name: /events/i }));
  await user.click(await screen.findByRole('button', { name: 'Open Wedding ceremony' }));
  const sheet = screen.getByRole('dialog', { name: 'Wedding ceremony' });
  await user.clear(within(sheet).getByLabelText(/Time/));
  await user.type(within(sheet).getByLabelText(/Time/), 'After 8:30 PM');
  await user.click(within(sheet).getByRole('button', { name: 'Save changes' }));
  expect(update).toHaveBeenCalledWith(3, 'Wedding ceremony', '2027-02-27', 'After 8:30 PM', '', 'both');
  await user.click(screen.getByRole('button', { name: 'Open Wedding ceremony' }));
  await user.click(within(screen.getByRole('dialog', { name: 'Wedding ceremony' })).getByRole('button', { name: 'Delete function' }));
  expect(window.confirm).toHaveBeenCalled();
  expect(del).not.toHaveBeenCalled();
});

it('Gallery: picks a function from chips before uploading', async () => {
  const user = userEvent.setup();
  vi.spyOn(api, 'gallery').mockResolvedValue([{ id: 1, event_id: 3, event_name: 'Wedding ceremony', event_slug: 'wedding', filename: 'a.jpg', mime_type: 'image/jpeg', size_bytes: 1, url: 'https://x/a.jpg' }]);
  await plannerAt('Today')();
  await user.click(screen.getByRole('button', { name: 'More' }));
  await user.click(screen.getByRole('menuitem', { name: /gallery/i }));
  expect(await screen.findByRole('tab', { name: /Lagan & Tilak/ })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('Add photos to Lagan & Tilak')).toBeVisible();
  await user.click(screen.getByRole('tab', { name: /Wedding ceremony/ }));
  expect(screen.getByRole('button', { name: 'View a.jpg' })).toBeVisible();
  expect(screen.getByLabelText('Choose photos to publish')).toHaveAttribute('multiple');
});
