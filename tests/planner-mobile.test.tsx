import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';
import App from '../src/App';
import { api } from '../src/api';
import { PhotoViewer, type ViewerPhoto } from '../src/components/PhotoViewer';
import { MoneyInput, groupIndian } from '../src/components/MoneyInput';

const photos: ViewerPhoto[] = [
  { id: 1, src: 'https://x/1.jpg', filename: 'tent-receipt.jpg' },
  { id: 2, src: 'https://x/2.jpg', filename: 'tent-advance.jpg' },
  { id: 3, src: 'https://x/3.jpg', filename: 'tent-final.jpg' },
];

beforeEach(() => window.history.replaceState({}, '', '/'));
afterEach(() => vi.restoreAllMocks());

it('opens a photo big, steps through the set and closes', async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  render(<PhotoViewer photos={photos} startIndex={1} title="Tent house" caption="₹20,000 paid of ₹50,000" onClose={onClose} />);
  const dialog = screen.getByRole('dialog', { name: 'Tent house photos' });
  expect(within(dialog).getByRole('img')).toHaveAttribute('alt', 'tent-advance.jpg');
  expect(screen.getByText('₹20,000 paid of ₹50,000 · 2 / 3')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Next photo' }));
  expect(within(dialog).getByRole('img')).toHaveAttribute('alt', 'tent-final.jpg');
  await user.keyboard('{ArrowRight}');
  expect(within(dialog).getByRole('img')).toHaveAttribute('alt', 'tent-receipt.jpg');
  expect(screen.getByRole('link', { name: 'Open original photo' })).toHaveAttribute('href', 'https://x/1.jpg');
  await user.click(screen.getByRole('button', { name: 'Close photo' }));
  expect(onClose).toHaveBeenCalled();
});

it('double-tap zooms in and out', () => {
  render(<PhotoViewer photos={photos} startIndex={0} onClose={() => undefined} />);
  const img = screen.getByRole('img');
  const stage = img.parentElement!;
  fireEvent.doubleClick(stage, { clientX: 100, clientY: 100 });
  expect(stage).toHaveClass('is-zoomed');
  expect(screen.getByText(/drag to look around/i)).toBeVisible();
});

it('swipes to the next photo with a finger', () => {
  render(<PhotoViewer photos={photos} startIndex={0} onClose={() => undefined} />);
  const stage = screen.getByRole('img').parentElement!;
  fireEvent.pointerDown(stage, { clientX: 300, clientY: 300, pointerId: 1, pointerType: 'touch' });
  fireEvent.pointerUp(stage, { clientX: 150, clientY: 310, pointerId: 1, pointerType: 'touch' });
  expect(screen.getByRole('img')).toHaveAttribute('alt', 'tent-advance.jpg');
});

it('deletes from inside the viewer only after confirming', async () => {
  const user = userEvent.setup();
  function Harness() {
    const [list, setList] = useState(photos);
    return <PhotoViewer photos={list} startIndex={0} onClose={() => undefined} onDelete={(p) => setList((l) => l.filter((x) => x.id !== p.id))} />;
  }
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(<Harness />);
  await user.click(screen.getByRole('button', { name: 'Delete photo' }));
  expect(screen.getByRole('img')).toHaveAttribute('alt', 'tent-receipt.jpg');
  await user.click(screen.getByRole('button', { name: 'Delete photo' }));
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('img')).toHaveAttribute('alt', 'tent-advance.jpg');
  expect(screen.getByText('1 / 2')).toBeVisible();
});

it('shows rupee amounts with Indian grouping but stores digits', async () => {
  const user = userEvent.setup();
  expect(groupIndian('150000')).toBe('1,50,000');
  function Harness() {
    const [v, setV] = useState('');
    return <><MoneyInput aria-label="Total" value={v} onChange={setV} /><output>{v}</output></>;
  }
  render(<Harness />);
  await user.type(screen.getByLabelText('Total'), '150000');
  expect(screen.getByLabelText('Total')).toHaveValue('1,50,000');
  expect(screen.getByRole('status')).toHaveTextContent('150000');
  expect(screen.getByLabelText('Total')).toHaveAttribute('inputmode', 'numeric');
});

function signedIn() {
  window.history.replaceState({}, '', '/planner');
  vi.spyOn(api, 'me').mockResolvedValue({ username: 'sumit-puja' });
  vi.spyOn(api, 'tasks').mockResolvedValue([]);
  vi.spyOn(api, 'events').mockResolvedValue([{ id: 3, slug: 'wedding', name: 'Wedding ceremony', date: '2027-02-27', time_note: 'After 8:00 PM', venue: '', side: 'both', attachments: [] }]);
}

it('uses a bottom tab bar with Events, Gallery and log out under More, and no hero', async () => {
  const user = userEvent.setup();
  signedIn();
  vi.spyOn(api, 'gallery').mockResolvedValue([]);
  const logout = vi.spyOn(api, 'logout').mockResolvedValue({ ok: true });
  const { container } = render(<App />);
  const tabs = await screen.findByRole('navigation', { name: 'Planner sections' });
  expect(container.querySelector('.hero')).not.toBeInTheDocument();
  expect(within(tabs).getAllByRole('button').map((b) => b.textContent)).toEqual(['Today', 'Tasks', 'Guests', 'Budget', 'More']);
  expect(screen.getByText(/\d+ days?/)).toBeVisible();
  await user.click(within(tabs).getByRole('button', { name: 'More' }));
  await user.click(screen.getByRole('menuitem', { name: /photo gallery/i }));
  expect(screen.getByRole('heading', { level: 1, name: 'Gallery' })).toBeVisible();
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  await user.click(within(tabs).getByRole('button', { name: 'More' }));
  await user.click(screen.getByRole('menuitem', { name: /log out/i }));
  expect(logout).toHaveBeenCalled();
  expect(await screen.findByRole('button', { name: /sign in to planner/i })).toBeVisible();
});

it('opens a vendor receipt in the viewer and deletes it from there', async () => {
  const user = userEvent.setup();
  signedIn();
  const vendor = { id: 7, name: 'Tent house', category: 'Decor', phone: '', side: 'both' as const, amount: 50000, paid_amount: 20000, attachments: [{ id: 91, filename: 'tent-receipt.jpg', mime_type: 'image/jpeg', url: '/attachments/91' }] };
  vi.spyOn(api, 'vendors').mockResolvedValueOnce([vendor]).mockResolvedValue([{ ...vendor, attachments: [] }]);
  vi.spyOn(api, 'budgetSummary').mockResolvedValue({ planned_total: 50000, paid_total: 20000, due_total: 30000 });
  const del = vi.spyOn(api, 'deleteAttachment').mockResolvedValue({ ok: true });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(<App />);
  const tabs = await screen.findByRole('navigation', { name: 'Planner sections' });
  await user.click(within(tabs).getByRole('button', { name: 'Budget' }));
  await user.click(await screen.findByRole('button', { name: 'View tent-receipt.jpg' }));
  expect(screen.getByRole('dialog', { name: 'Tent house photos' })).toBeVisible();
  expect(screen.getByText('₹20,000 paid of ₹50,000')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Delete photo' }));
  expect(del).toHaveBeenCalledWith(91);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});
