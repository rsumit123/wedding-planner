import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, vi } from 'vitest';
import App from '../src/App';
import { api, type Attachment } from '../src/api';

beforeEach(() => window.history.replaceState({}, '', '/'));
afterEach(() => vi.restoreAllMocks());

it('opens on the public invitation and moves to organiser login from its header', async () => {
  const user = userEvent.setup();
  render(<App />);
  expect(screen.getByText(/with the blessings of our families/i)).toBeVisible();
  await user.click(screen.getByRole('button', { name: /planner login/i }));
  expect(screen.getByRole('button', { name: /sign in to planner/i })).toBeVisible();
});

it('does not show private budget data before organiser sign-in', async () => {
  render(<App />);
  expect(screen.queryByText(/budget & vendors/i)).not.toBeInTheDocument();
});

it('keeps the wedding portrait free of a decorative overlay', () => {
  const { container } = render(<App />);
  expect(container.querySelector('.sun-disc')).not.toBeInTheDocument();
});

it('uses a dedicated mobile-friendly organiser login layout', async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: /planner login/i }));
  expect(screen.getByRole('main')).toHaveClass('organiser-login');
});

it('keeps task creation on the Tasks page instead of Today', async () => {
  const user = userEvent.setup();
  vi.spyOn(api, 'me').mockResolvedValue({ username: 'sumit-puja' });
  vi.spyOn(api, 'login').mockResolvedValue({ username: 'sumit-puja' });
  vi.spyOn(api, 'tasks').mockResolvedValue([]);
  vi.spyOn(api, 'events').mockResolvedValue([]);
  render(<App />);
  expect(screen.queryByPlaceholderText('Add something to remember…')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /planner login/i }));
  await user.click((await screen.findAllByRole('button', { name: 'Tasks' }))[0]);
  expect(screen.getByPlaceholderText('Add something to remember…')).toBeVisible();
});
