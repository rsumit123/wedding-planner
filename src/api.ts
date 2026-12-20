const API = (import.meta.env.VITE_API_URL as string | undefined) ?? 'https://wedding-api.skdev.one';

export type Attachment = { id: number; filename: string; mime_type: string; url: string };
export type ApiTask = { id: number; title: string; assignee_name: string | null; due_date: string | null; event_id: number | null; status: 'open' | 'done' };
export type RsvpStatus = 'pending' | 'accepted' | 'declined';
export type ApiGuest = { id: number; name: string; side: 'bride' | 'groom'; phone: string | null; note: string; all_events: boolean; event_ids: number[]; token?: string | null; rsvps?: Record<string, { status: RsvpStatus; guests_count: number }> };
export type ApiEvent = { id: number; slug: string; name: string; date: string; time_note: string; venue: string; side: 'bride' | 'groom' | 'both'; attachments: Attachment[] };
export type GuestSummary = { total: number; bride_total: number; groom_total: number; events: Array<ApiEvent & { guest_count: number }> };
export type Payment = { id: number; vendor_id: number; amount: number; paid_on: string | null; note: string };
export type ApiVendor = { id: number; name: string; category: string; phone: string; side: 'bride' | 'groom' | 'both'; amount: number; paid_amount: number; payments?: Payment[]; attachments: Attachment[] };
export type Activity = { actor: string; action: string; created_at: string };
export type NoteCategory = 'family' | 'ideas' | 'shopping' | 'other';
export type Note = { id: number; title: string; body: string; category: NoteCategory; pinned: boolean; updated_by: string; created_at: string; updated_at: string };
export type TaskFields = { title?: string; assignee_name?: string | null; due_date?: string | null; event_id?: number | null; status?: 'open' | 'done' };
export type RsvpEvent = ApiEvent & { status: RsvpStatus; guests_count: number };
export type RsvpInvite = { guest_name: string; note: string; events: RsvpEvent[] };
export type RsvpSummaryRow = { event_id: number; name: string; date: string; accepted: number; declined: number; pending: number; headcount: number };
export class NotFoundError extends Error {}
export type BudgetSummary = { planned_total: number; paid_total: number; due_total: number };
export type GalleryPhoto = { id: number; event_id: number; event_name: string; event_slug: string; filename: string; mime_type: string; size_bytes: number; url: string };
export type GalleryUpload = { key: string; upload_url: string; filename: string; mime_type: string; size_bytes: number };

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, { credentials: 'include', headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) }, ...init });
  if (response.status === 404) throw new NotFoundError('Not found');
  if (!response.ok) throw new Error(response.status === 401 ? 'Please sign in to manage the planner.' : 'Could not save your change.');
  return response.json() as Promise<T>;
}

async function upload<T>(path: string, file: File): Promise<T> {
  const form = new FormData(); form.append('file', file);
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, { credentials: 'include', method: 'POST', body: form });
  } catch {
    throw new Error('Could not reach the wedding API. Check your connection and try again.');
  }
  if (response.status === 413) throw new Error('Image is too large. Please choose a file under 8 MB.');
  if (!response.ok) throw new Error('Could not upload this image.');
  return response.json() as Promise<T>;
}

/** Multipart upload with progress (XHR, so phones can show a progress ring). */
function uploadWithProgress<T>(path: string, file: File, onProgress?: (percent: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', `${API}${path}`);
    request.withCredentials = true;
    request.timeout = 180000;
    request.upload.onprogress = (event) => { if (event.lengthComputable && onProgress) onProgress(Math.round((event.loaded / event.total) * 100)); };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) { try { resolve(JSON.parse(request.responseText) as T); } catch { reject(new Error('Unexpected reply from the server.')); } }
      else reject(new Error(request.status === 413 ? 'Image is too large. Please choose a file under 8 MB.' : request.status === 401 ? 'Please sign in again.' : 'Could not upload this image.'));
    };
    request.onerror = () => reject(new Error('Could not reach the wedding API. Check your connection and try again.'));
    request.ontimeout = () => reject(new Error('Upload took too long. Please try again.'));
    const form = new FormData(); form.append('file', file);
    request.send(form);
  });
}

function putToStorage(uploadUrl: string, file: File, onProgress: (percent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', uploadUrl);
    request.setRequestHeader('Content-Type', file.type);
    request.timeout = 120000;
    request.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100)); };
    request.onload = () => request.status >= 200 && request.status < 300 ? resolve() : reject(new Error(request.status === 403 ? 'Storage denied this upload. Please try again.' : 'Photo upload failed. Please try again.'));
    request.onerror = () => reject(new Error('Could not reach photo storage. Check your connection and try again.'));
    request.ontimeout = () => reject(new Error('Photo upload took too long. Please try again.'));
    request.send(file);
  });
}

export const api = {
  me: () => request<{ username: string }>('/auth/me'),
  login: (username: string, password: string) => request<{ username: string }>('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  tasks: () => request<ApiTask[]>('/tasks'),
  addTask: (title: string) => request<ApiTask>('/tasks', { method: 'POST', body: JSON.stringify({ title }) }),
  editTask: (id: number, fields: TaskFields) => request<{ id: number }>(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(fields) }),
  deleteTask: (id: number) => request<{ ok: boolean }>(`/tasks/${id}`, { method: 'DELETE' }),
  activity: () => request<Activity[]>('/activity'),
  notes: () => request<Note[]>('/notes'),
  addNote: (fields: { title: string; body: string; category: NoteCategory; pinned: boolean }) => request<Note>('/notes', { method: 'POST', body: JSON.stringify(fields) }),
  updateNote: (id: number, fields: Partial<{ title: string; body: string; category: NoteCategory; pinned: boolean }>) => request<Note>(`/notes/${id}`, { method: 'PATCH', body: JSON.stringify(fields) }),
  deleteNote: (id: number) => request<{ ok: boolean }>(`/notes/${id}`, { method: 'DELETE' }),
  updateTask: (id: number, status: 'open' | 'done') => request<ApiTask>(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  guests: () => request<ApiGuest[]>('/guests'),
  events: () => request<ApiEvent[]>('/events'),
  publicEvents: () => request<ApiEvent[]>('/public/events'),
  addEvent: (name: string, date: string, timeNote: string, venue: string, side: 'bride' | 'groom' | 'both') => request<ApiEvent>('/events', { method: 'POST', body: JSON.stringify({ name, date, time_note: timeNote, venue, side }) }),
  updateEvent: (id: number, name: string, date: string, timeNote: string, venue: string, side: 'bride' | 'groom' | 'both') => request<ApiEvent>(`/events/${id}`, { method: 'PATCH', body: JSON.stringify({ name, date, time_note: timeNote, venue, side }) }),
  deleteEvent: (id: number) => request<{ ok: boolean }>(`/events/${id}`, { method: 'DELETE' }),
  summary: () => request<GuestSummary>('/guest-summary'),
  addGuest: (name: string, side: 'bride' | 'groom', phone?: string | null, note?: string) => request<ApiGuest>('/guests', { method: 'POST', body: JSON.stringify({ name, side, ...(phone ? { phone } : {}), ...(note ? { note } : {}) }) }),
  editGuest: (id: number, fields: { name: string; side: 'bride' | 'groom'; all_events: boolean; event_ids: number[]; phone?: string; note?: string }) => request<ApiGuest>(`/guests/${id}`, { method: 'PATCH', body: JSON.stringify(fields) }),
  deleteGuest: (id: number) => request<{ ok: boolean }>(`/guests/${id}`, { method: 'DELETE' }),
  setGuestRsvp: (id: number, statuses: Record<number, RsvpStatus>, counts: Record<number, number>) => request<{ ok: boolean }>(`/guests/${id}/rsvp`, { method: 'PUT', body: JSON.stringify({ statuses, counts }) }),
  inviteGuest: (guestId: number, allEvents: boolean, eventIds: number[]) => request<{ id: number; token: string }>('/invitations', { method: 'POST', body: JSON.stringify({ guest_id: guestId, all_events: allEvents, event_ids: eventIds }) }),
  updateGuest: (id: number, name: string, side: 'bride' | 'groom', allEvents: boolean, eventIds: number[]) => request<ApiGuest>(`/guests/${id}`, { method: 'PATCH', body: JSON.stringify({ name, side, all_events: allEvents, event_ids: eventIds }) }),
  vendors: () => request<ApiVendor[]>('/vendors'),
  budgetSummary: () => request<BudgetSummary>('/budget-summary'),
  saveVendor: (id: number | null, fields: { name: string; category: string; phone: string; side: 'bride' | 'groom' | 'both'; amount: number; paid_amount?: number }) => request<ApiVendor>(id ? `/vendors/${id}` : '/vendors', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(fields) }),
  addPayment: (vendorId: number, amount: number, paidOn: string | null, note: string) => request<ApiVendor>(`/vendors/${vendorId}/payments`, { method: 'POST', body: JSON.stringify({ amount, paid_on: paidOn, note }) }),
  updatePayment: (id: number, amount: number, paidOn: string | null, note: string) => request<ApiVendor>(`/payments/${id}`, { method: 'PATCH', body: JSON.stringify({ amount, paid_on: paidOn, note }) }),
  deletePayment: (id: number) => request<ApiVendor>(`/payments/${id}`, { method: 'DELETE' }),
  uploadAttachmentWithProgress: (owner: 'vendors' | 'events', id: number, file: File, onProgress?: (percent: number) => void) => uploadWithProgress<Attachment>(`/${owner}/${id}/attachments`, file, onProgress),
  addVendor: (name: string, category: string, phone: string, side: 'bride' | 'groom' | 'both', amount: number, paidAmount: number) => request<ApiVendor>('/vendors', { method: 'POST', body: JSON.stringify({ name, category, phone, side, amount, paid_amount: paidAmount }) }),
  updateVendor: (id: number, name: string, category: string, phone: string, side: 'bride' | 'groom' | 'both', amount: number, paidAmount: number) => request<ApiVendor>(`/vendors/${id}`, { method: 'PATCH', body: JSON.stringify({ name, category, phone, side, amount, paid_amount: paidAmount }) }),
  deleteVendor: (id: number) => request<{ ok: boolean }>(`/vendors/${id}`, { method: 'DELETE' }),
  uploadVendorAttachment: (id: number, file: File) => upload<Attachment>(`/vendors/${id}/attachments`, file),
  uploadEventAttachment: (id: number, file: File) => upload<Attachment>(`/events/${id}/attachments`, file),
  deleteAttachment: (id: number) => request<{ ok: boolean }>(`/attachments/${id}`, { method: 'DELETE' }),
  attachmentUrl: (path: string) => `${API}${path}`,
  gallery: () => request<GalleryPhoto[]>('/gallery'),
  publicGallery: () => request<GalleryPhoto[]>('/public/gallery'),
  prepareGalleryUploads: (eventId: number, files: File[]) => request<{ uploads: GalleryUpload[] }>('/gallery/uploads', { method: 'POST', body: JSON.stringify({ event_id: eventId, files: files.map((file) => ({ filename: file.name, mime_type: file.type, size_bytes: file.size })) }) }),
  uploadGalleryFile: (upload: GalleryUpload, file: File, onProgress: (percent: number) => void) => putToStorage(upload.upload_url, file, onProgress),
  confirmGalleryUploads: (eventId: number, uploads: GalleryUpload[]) => request<GalleryPhoto[]>('/gallery/confirm', { method: 'POST', body: JSON.stringify({ event_id: eventId, photos: uploads.map(({ key, filename, mime_type, size_bytes }) => ({ key, filename, mime_type, size_bytes })) }) }),
  rsvp: (token: string) => request<RsvpInvite>(`/rsvp/${encodeURIComponent(token)}`),
  submitRsvp: (token: string, statuses: Record<number, RsvpStatus>, counts: Record<number, number>, note: string) => request<{ ok: boolean }>(`/rsvp/${encodeURIComponent(token)}`, { method: 'POST', body: JSON.stringify({ statuses, counts, note }) }),
  rsvpSummary: () => request<RsvpSummaryRow[]>('/rsvp-summary'),
  deleteGalleryPhoto: (id: number) => request<{ ok: boolean }>(`/gallery/${id}`, { method: 'DELETE' }),
};
