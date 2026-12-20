import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, vi } from 'vitest';
import App from '../src/App';
import { api, type Note } from '../src/api';

const now = new Date().toISOString();
const notes: Note[] = [
  { id: 1, title: 'Mama ji address', body: 'House 12, Patna\nNear temple', category: 'family', pinned: true, updated_by: 'Puja (via Claude)', created_at: now, updated_at: now },
  { id: 2, title: 'Things to buy', body: 'Kalash\nDry fruits', category: 'shopping', pinned: false, updated_by: 'sumit-puja', created_at: now, updated_at: now },
];

function signedIn() {
  window.history.replaceState({}, '/planner', '/planner');
  vi.spyOn(api, 'me').mockResolvedValue({ username: 'sumit-puja' });
  vi.spyOn(api, 'tasks').mockResolvedValue([]);
  vi.spyOn(api, 'events').mockResolvedValue([]);
  vi.spyOn(api, 'notes').mockResolvedValue(notes);
  render(<App />);
}
async function openNotes(user: ReturnType<typeof userEvent.setup>) {
  const tabs = await screen.findByRole('navigation', { name: 'Planner sections' });
  await user.click(within(tabs).getByRole('button', { name: 'More' }));
  await user.click(screen.getByRole('menuitem', { name: /notes/i }));
}

beforeEach(() => window.history.replaceState({}, '', '/'));
afterEach(() => vi.restoreAllMocks());

it('lists notes with type filters and search, and shows who edited them', async () => {
  const user = userEvent.setup();
  signedIn();
  await openNotes(user);
  expect(await screen.findByRole('button', { name: 'Open note Mama ji address' })).toBeVisible();
  expect(screen.getByText('House 12, Patna')).toBeVisible();
  expect(screen.getByText(/Family info · Puja \(via Claude\)/)).toBeVisible();
  expect(screen.getByText(/To buy · Planner/)).toBeVisible();
  await user.click(screen.getByRole('tab', { name: /To buy/ }));
  expect(screen.queryByRole('button', { name: 'Open note Mama ji address' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('tab', { name: /^All/ }));
  await user.type(screen.getByRole('searchbox', { name: 'Search notes' }), 'temple');
  expect(screen.getAllByRole('button', { name: /^Open note/ })).toHaveLength(1);
});

it('adds a family note, edits one, and deletes with undo', async () => {
  const user = userEvent.setup();
  const add = vi.spyOn(api, 'addNote').mockResolvedValue({ ...notes[0], id: 3 });
  const update = vi.spyOn(api, 'updateNote').mockResolvedValue(notes[1]);
  signedIn();
  await openNotes(user);
  await user.click(await screen.findByRole('button', { name: 'Note' }));
  const sheet = screen.getByRole('dialog', { name: 'New note' });
  await user.type(within(sheet).getByLabelText('Title'), 'Sherwani sizes');
  await user.click(within(sheet).getByRole('radio', { name: 'Family' }));
  await user.type(within(sheet).getByLabelText('Note'), 'Chest 40{enter}Length 44');
  await user.click(within(sheet).getByLabelText('Pin to Today'));
  await user.click(within(sheet).getByRole('button', { name: 'Add note' }));
  expect(add).toHaveBeenCalledWith({ title: 'Sherwani sizes', body: 'Chest 40\nLength 44', category: 'family', pinned: true });
  await user.click(screen.getByRole('button', { name: 'Open note Things to buy' }));
  const edit = screen.getByRole('dialog', { name: 'Edit note' });
  await user.type(within(edit).getByLabelText('Note'), '{enter}Puja thali');
  await user.click(within(edit).getByRole('button', { name: 'Save note' }));
  expect(update).toHaveBeenCalledWith(2, { title: 'Things to buy', body: 'Kalash\nDry fruits\nPuja thali', category: 'shopping', pinned: false });
  await user.click(screen.getByRole('button', { name: 'Open note Things to buy' }));
  await user.click(within(screen.getByRole('dialog', { name: 'Edit note' })).getByRole('button', { name: 'Delete note' }));
  expect(await screen.findByText('“Things to buy” deleted')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Open note Things to buy' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(screen.getByRole('button', { name: 'Open note Things to buy' })).toBeVisible();
});

it('shows pinned notes on Today and opens them', async () => {
  const user = userEvent.setup();
  signedIn();
  const card = await screen.findByRole('button', { name: 'Open note Mama ji address' });
  expect(within(card).getByText(/House 12, Patna/)).toBeVisible();
  expect(screen.queryByText('Things to buy')).not.toBeInTheDocument();
  await user.click(card);
  expect(await screen.findByRole('dialog', { name: 'Edit note' })).toBeVisible();
  expect(screen.getByLabelText('Title')).toHaveValue('Mama ji address');
});
