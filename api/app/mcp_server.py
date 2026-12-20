"""Sumit & Puja wedding planner as Claude tools (MCP).

Mounted at /mcp/<secret>/mcp; each secret belongs to one person (connector_tokens), whose
name is written to the activity log for every change ("Puja (via Claude)"). Tools call the
same functions as the planner's HTTP API, so validation, cascades and audit stay identical.
"""
import contextvars
import ipaddress
import socket
import urllib.request
from datetime import date as Date, datetime
from pathlib import Path
from urllib.parse import urlparse

from fastapi import HTTPException
from pydantic import ValidationError
from mcp.server import MCPServer
from mcp.server.mcpserver import Image
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.transport_security import TransportSecuritySettings

import app.main as core

_person: contextvars.ContextVar[str | None] = contextvars.ContextVar('wedding_connector_person', default=None)
ALLOWED_HOSTS = ['wedding-api.skdev.one', 'wedding-api.skdev.one:*', 'localhost', 'localhost:*', '127.0.0.1', '127.0.0.1:*', 'testserver']

INSTRUCTIONS = """Sumit & Puja's wedding planner (Indian wedding, Feb 2027): functions/events, tasks, guests with personal invite links and RSVPs, vendors with payments and receipt photos, and shared notes (family info, ideas, to-buy lists).
- Notes hold private family details: use them when asked, keep their content inside this conversation, and prefer update_note(append=...) to add to an existing note instead of creating duplicates.
- Amounts are Indian rupees (₹). Dates are YYYY-MM-DD; "today" means India time.
- Look things up before changing them (list_* / get_*). Tools accept an id or a (partial) name for vendors, guests and functions.
- Before any delete_* call, say exactly what will be deleted and get a clear yes. Other edits can go ahead when the user asked for them.
- Payments: record_payment adds one instalment (date optional). Never overwrite totals to change what was paid.
- RECEIPT / PHOTO FROM CHAT: if the user shares a receipt photo, read it yourself (vendor, amount, date, what for) and, if they want, record the payment. To store the photo itself in the planner:
  1) If you can run code with internet access, find the attached file (e.g. under /mnt/user-data/uploads) and send it: call upload_photo to get a link, then run the curl command it returns with the real file path. Confirm the reply says it was saved.
  2) Otherwise call upload_photo and give the user the link — one tap on their phone, pick the same photo, done (valid 30 minutes).
  Use view_receipt to look at receipts already stored (e.g. to check a balance due)."""


def actor() -> str:
    return f"{_person.get() or 'Someone'} (via Claude)"


def _err(e: Exception) -> ToolError:
    if isinstance(e, HTTPException):
        return ToolError(str(e.detail))
    if isinstance(e, ValidationError):
        return ToolError('; '.join(f"{'.'.join(str(p) for p in x['loc'])}: {x['msg']}" for x in e.errors()))
    return ToolError(str(e))


def _write(fn, *args, **kw):
    with core.SessionLocal() as s:
        try:
            return fn(*args, name=actor(), s=s, **kw)
        except (HTTPException, ValidationError) as e:
            raise _err(e) from None


def _read(fn, **kw):
    with core.SessionLocal() as s:
        return fn(_='claude', s=s, **kw)


def _model(cls, **fields):
    try:
        return cls(**fields)
    except ValidationError as e:
        raise _err(e) from None


def _rs(n: int | float) -> str:
    """₹ with Indian digit grouping: 150000 -> ₹1,50,000."""
    n = int(n); sign = '-' if n < 0 else ''; digits = str(abs(n))
    head, tail = digits[:-3], digits[-3:]
    while len(head) > 2:
        tail = head[-2:] + ',' + tail; head = head[:-2]
    return f"{sign}₹{head + ',' + tail if head else tail}"


def _day(d: str | None) -> str:
    if not d:
        return 'no date'
    return Date.fromisoformat(d).strftime('%a %d %b %Y')


def _resolve(items: list[dict], ref: str | int, kind: str, label=lambda x: x['name']) -> dict:
    ref_s = str(ref).strip()
    if ref_s.isdigit():
        for it in items:
            if it['id'] == int(ref_s):
                return it
        raise ToolError(f'No {kind} with id {ref_s}.')
    q = ref_s.lower()
    exact = [it for it in items if label(it).lower() == q]
    hits = exact or [it for it in items if q in label(it).lower()]
    if len(hits) == 1:
        return hits[0]
    if not hits:
        raise ToolError(f'No {kind} matches "{ref_s}". Options: ' + ', '.join(f"{label(i)} (id {i['id']})" for i in items[:30]))
    raise ToolError(f'"{ref_s}" matches several {kind}s: ' + ', '.join(f"{label(i)} (id {i['id']})" for i in hits) + '. Use the id.')


def _vendor(ref):
    return _resolve(_read(core.vendors), ref, 'vendor')


def _guest(ref):
    return _resolve(_read(core.guests), ref, 'guest')


def _event(ref):
    return _resolve(_read(core.events), ref, 'function')


def _vendor_text(v: dict, detail: bool = False) -> str:
    due = v['amount'] - v['paid_amount']
    line = f"#{v['id']} {v['name']} ({v['category']}, {v['side']}) — total {_rs(v['amount'])}, paid {_rs(v['paid_amount'])}, " + (f"due {_rs(due)}" if due > 0 else 'fully paid')
    if v.get('phone'):
        line += f", phone {v['phone']}"
    line += f", {len(v['attachments'])} receipt photo(s)"
    if detail:
        pays = v.get('payments') or []
        line += '\nPayments:' + (''.join(f"\n  - payment #{p['id']}: {_rs(p['amount'])} on {_day(p['paid_on'])}{' — ' + p['note'] if p['note'] else ''}" for p in pays) or ' none')
        line += '\nReceipt photos:' + (''.join(f"\n  - attachment #{a['id']}: {a['filename']}" for a in v['attachments']) or ' none (use upload_photo to add)')
    return line


def _guest_text(g: dict, events: dict[int, str], detail: bool = False) -> str:
    rs = g.get('rsvps') or {}
    parts = []
    for eid, r in rs.items():
        st = {'accepted': f"coming ({r['guests_count']})", 'declined': 'not coming', 'pending': 'no reply'}[r['status']]
        parts.append(f"{events.get(int(eid), eid)}: {st}")
    line = f"#{g['id']} {g['name']} ({g['side']}'s side)" + (f", phone {g['phone']}" if g.get('phone') else '')
    if detail:
        line += f"\nInvite link: https://wedding.skdev.one/i/{g['token']}" if g.get('token') else '\nNot invited yet'
        line += '\nRSVP: ' + ('; '.join(parts) or 'not invited to any function')
        if g.get('note'):
            line += f"\nNote: {g['note']}"
    else:
        line += ' — ' + ('; '.join(parts) or 'not invited')
    return line


def _guard_url(url: str):
    u = urlparse(url)
    if u.scheme not in ('http', 'https') or not u.hostname:
        raise ToolError('Only http(s) image links are supported.')
    for info in socket.getaddrinfo(u.hostname, u.port or (443 if u.scheme == 'https' else 80)):
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast or ip.is_unspecified:
            raise ToolError('That link points to a private address; use a public image URL.')


class _SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        _guard_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch_image(url: str, limit: int = 8 * 1024 * 1024) -> tuple[bytes, str | None]:
    _guard_url(url)
    opener = urllib.request.build_opener(_SafeRedirect())
    req = urllib.request.Request(url, headers={'User-Agent': 'wedding-planner/1.0'})
    try:
        with opener.open(req, timeout=20) as res:
            data = res.read(limit + 1)
            ctype = (res.headers.get_content_type() or '').lower()
    except ToolError:
        raise
    except Exception as e:
        raise ToolError(f'Could not download that image: {e}') from None
    if len(data) > limit:
        raise ToolError('That image is larger than 8 MB.')
    return data, ctype


def build_mcp() -> MCPServer:
    mcp = MCPServer('Wedding planner', instructions=INSTRUCTIONS)

    # ---------------- overview & reading ----------------
    @mcp.tool()
    def overview() -> str:
        """Snapshot: days to the wedding, upcoming functions, money paid/due, RSVPs, open tasks, biggest dues."""
        evs = _read(core.events); tasks = _read(core.tasks); vendors = _read(core.vendors)
        budget = _read(core.budget_summary); rsvp = _read(core.rsvp_summary)
        today = datetime.now().date()
        lines = []
        wed = next((e for e in evs if e['slug'] == 'wedding'), evs[-1] if evs else None)
        if wed:
            lines.append(f"Wedding: {wed['name']} on {_day(wed['date'])}{' ' + wed['time_note'] if wed['time_note'] else ''} — {(Date.fromisoformat(wed['date']) - today).days} days away.")
        lines.append('Functions: ' + '; '.join(f"#{e['id']} {e['name']} {_day(e['date'])}{', ' + e['venue'] if e['venue'] else ''}" for e in evs))
        lines.append(f"Money: planned {_rs(budget['planned_total'])}, paid {_rs(budget['paid_total'])}, still due {_rs(budget['due_total'])}.")
        owing = sorted((v for v in vendors if v['amount'] > v['paid_amount']), key=lambda v: v['paid_amount'] - v['amount'])[:5]
        if owing:
            lines.append('Biggest dues: ' + '; '.join(f"{v['name']} {_rs(v['amount'] - v['paid_amount'])}" for v in owing))
        lines.append('RSVPs: ' + '; '.join(f"{r['name']}: {r['headcount']} coming ({r['accepted']} yes, {r['declined']} no, {r['pending']} waiting)" for r in rsvp))
        open_tasks = [t for t in tasks if t['status'] == 'open']
        lines.append(f"Open tasks ({len(open_tasks)}): " + '; '.join(f"#{t['id']} {t['title']}{' (due ' + t['due_date'] + ')' if t['due_date'] else ''}" for t in open_tasks[:10]))
        return '\n'.join(lines)

    @mcp.tool()
    def list_functions() -> str:
        """All wedding functions/events with ids, dates, time, venue and photo count."""
        return '\n'.join(f"#{e['id']} {e['name']} — {_day(e['date'])}{', ' + e['time_note'] if e['time_note'] else ''}, venue: {e['venue'] or 'not set'}, hosted by {e['side']}, {len(e['attachments'])} photo(s)" for e in _read(core.events)) or 'No functions yet.'

    @mcp.tool()
    def list_tasks(status: str = 'open') -> str:
        """Tasks. status: 'open' (default), 'done' or 'all'."""
        evs = {e['id']: e['name'] for e in _read(core.events)}
        ts = [t for t in _read(core.tasks) if status == 'all' or t['status'] == status]
        return '\n'.join(f"#{t['id']} [{'x' if t['status'] == 'done' else ' '}] {t['title']}" + ''.join(x for x in [f", by {t['assignee_name']}" if t['assignee_name'] else '', f", due {t['due_date']}" if t['due_date'] else '', f", for {evs.get(t['event_id'])}" if t['event_id'] else ''] if x) for t in ts) or f'No {status} tasks.'

    @mcp.tool()
    def list_guests(search: str = '', status: str = 'all', side: str = '') -> str:
        """Guests with RSVP per function. status: all | coming | waiting (no reply at all) | declined. side: bride | groom."""
        evs = {e['id']: e['name'] for e in _read(core.events)}
        out = []
        for g in _read(core.guests):
            rs = list((g.get('rsvps') or {}).values())
            if search and search.lower() not in g['name'].lower(): continue
            if side and g['side'] != side: continue
            if status == 'coming' and not any(r['status'] == 'accepted' for r in rs): continue
            if status == 'waiting' and not (rs and all(r['status'] == 'pending' for r in rs)): continue
            if status == 'declined' and not any(r['status'] == 'declined' for r in rs): continue
            out.append(_guest_text(g, evs))
        return '\n'.join(out) or 'No guests match.'

    @mcp.tool()
    def get_guest(guest: str) -> str:
        """One guest (id or name): invite link, RSVP per function, phone, note."""
        evs = {e['id']: e['name'] for e in _read(core.events)}
        return _guest_text(_guest(guest), evs, detail=True)

    @mcp.tool()
    def rsvp_summary() -> str:
        """Per function: people coming, yes/no/waiting counts."""
        return '\n'.join(f"#{r['event_id']} {r['name']} ({_day(r['date'])}): {r['headcount']} people coming — {r['accepted']} yes, {r['declined']} no, {r['pending']} waiting" for r in _read(core.rsvp_summary))

    @mcp.tool()
    def list_vendors() -> str:
        """All vendors with total, paid, due and receipt count, biggest due first."""
        vs = sorted(_read(core.vendors), key=lambda v: v['paid_amount'] - v['amount'])
        b = _read(core.budget_summary)
        return '\n'.join(_vendor_text(v) for v in vs) + f"\nTotal: planned {_rs(b['planned_total'])}, paid {_rs(b['paid_total'])}, due {_rs(b['due_total'])}" if vs else 'No vendors yet.'

    @mcp.tool()
    def get_vendor(vendor: str) -> str:
        """One vendor (id or name) with every payment and receipt photo id."""
        return _vendor_text(_vendor(vendor), detail=True)

    @mcp.tool()
    def view_receipt(attachment_id: int) -> list:
        """Look at a stored receipt/venue photo (ids come from get_vendor or list_functions/get_function)."""
        with core.SessionLocal() as s:
            a = s.get(core.Attachment, attachment_id)
            if not a:
                raise ToolError(f'No photo with id {attachment_id}.')
            path = Path('data', a.storage_path)
            if not path.is_file():
                raise ToolError('That photo file is missing on the server.')
            preview = core.attachment_preview(path, a.id, 'view')
            owner = s.get(core.Vendor if a.owner_type == 'vendor' else core.Event, a.owner_id)
            data = (preview or path).read_bytes()
            fmt = 'jpeg' if preview else a.mime_type.split('/')[-1]
            return [f"{a.filename} — {a.owner_type} {owner.name if owner else a.owner_id}", Image(data=data, format=fmt)]

    @mcp.tool()
    def recent_activity(limit: int = 15) -> str:
        """Latest changes in the planner, newest first, with who made them."""
        rows = _read(core.activity)[:max(1, min(limit, 60))]
        return '\n'.join(f"{r['created_at'][:16].replace('T', ' ')} UTC — {r['actor']}: {r['action']}" for r in rows)

    # ---------------- tasks ----------------
    @mcp.tool()
    def add_task(title: str, assignee: str = '', due_date: str = '', function: str = '') -> str:
        """Add a task. Optional assignee name, due date (YYYY-MM-DD) and function (id or name)."""
        ev = _event(function)['id'] if function else None
        t = _write(core.add_task, _model(core.TaskIn, title=title, assignee_name=assignee or None, due_date=due_date or None, event_id=ev))
        return f"Added task #{t['id']}: {t['title']}"

    @mcp.tool()
    def update_task(task_id: int, title: str = '', assignee: str = '', due_date: str = '', function: str = '', done: bool | None = None) -> str:
        """Change a task. Only the fields you pass change. done=true ticks it off, done=false reopens. Use assignee='-' / due_date='-' / function='-' to clear."""
        fields: dict = {}
        if title: fields['title'] = title
        if assignee: fields['assignee_name'] = None if assignee == '-' else assignee
        if due_date: fields['due_date'] = None if due_date == '-' else due_date
        if function: fields['event_id'] = None if function == '-' else _event(function)['id']
        if done is not None: fields['status'] = 'done' if done else 'open'
        if not fields: raise ToolError('Nothing to change.')
        t = _write(core.update_task, task_id, _model(core.TaskUpdateIn, **fields))
        return f"Updated task #{t['id']}: {t['title']} ({t['status']})"

    @mcp.tool()
    def delete_task(task_id: int) -> str:
        """Delete a task (confirm with the user first)."""
        _write(core.delete_task, task_id); return f'Deleted task #{task_id}.'

    # ---------------- functions / events ----------------
    @mcp.tool()
    def add_function(name: str, date: str, time_note: str = '', venue: str = '', hosted_by: str = 'both') -> str:
        """Add a wedding function. hosted_by: bride | groom | both. Guests invited to 'all functions' get it automatically."""
        e = _write(core.add_event, _model(core.EventIn, name=name, date=date, time_note=time_note, venue=venue, side=hosted_by))
        return f"Added function #{e['id']}: {e['name']} on {_day(e['date'])}"

    @mcp.tool()
    def update_function(function: str, name: str = '', date: str = '', time_note: str = '', venue: str = '', hosted_by: str = '') -> str:
        """Change a function (id or name). Only passed fields change; time_note='-' or venue='-' clears it."""
        e = _event(function)
        new = {'name': name or e['name'], 'date': date or e['date'], 'time_note': '' if time_note == '-' else (time_note or e['time_note']),
               'venue': '' if venue == '-' else (venue or e['venue']), 'side': hosted_by or e['side']}
        r = _write(core.update_event, e['id'], _model(core.EventIn, **new))
        return f"Updated #{r['id']} {r['name']}: {_day(r['date'])}{', ' + r['time_note'] if r['time_note'] else ''}, venue {r['venue'] or 'not set'}"

    @mcp.tool()
    def delete_function(function: str) -> str:
        """Delete a function — also removes it from every invitation and deletes its photos. Confirm first."""
        e = _event(function); _write(core.delete_event, e['id']); return f"Deleted function {e['name']}."

    # ---------------- guests & RSVPs ----------------
    @mcp.tool()
    def add_guest(name: str, side: str, phone: str = '', note: str = '', functions: str = 'all') -> str:
        """Add a guest/family and create their personal invite. side: bride | groom. functions: 'all' or comma-separated ids/names."""
        g = _write(core.add_guest, _model(core.GuestIn, name=name, side=side, phone=phone or None, note=note))
        if functions.strip().lower() == 'all':
            inv = _write(core.invite, _model(core.InvitationIn, guest_id=g['id'], all_events=True))
        else:
            ids = [_event(x)['id'] for x in functions.split(',') if x.strip()]
            inv = _write(core.invite, _model(core.InvitationIn, guest_id=g['id'], event_ids=ids))
        return (f"Added #{g['id']} {g['name']}. Invite link: https://wedding.skdev.one/i/{inv['token']}\n"
                f"WhatsApp it from the planner (Guests → {g['name']} → Send on WhatsApp) or share the link directly.")

    @mcp.tool()
    def update_guest(guest: str, name: str = '', side: str = '', phone: str = '', note: str = '', functions: str = '') -> str:
        """Change a guest (id or name). Only passed fields change. functions: 'all' or comma-separated ids/names (keeps their link and existing replies). phone='-' / note='-' clears."""
        g = _guest(guest)
        all_events, ids = g['all_events'], g['event_ids']
        if functions:
            if functions.strip().lower() == 'all': all_events, ids = True, []
            else: all_events, ids = False, [_event(x)['id'] for x in functions.split(',') if x.strip()]
        fields = _model(core.GuestUpdateIn, name=name or g['name'], side=side or g['side'], all_events=all_events, event_ids=ids,
                        phone=('' if phone == '-' else phone) if phone else None, note=('' if note == '-' else note) if note else None)
        r = _write(core.update_guest, g['id'], fields)
        return f"Updated #{r['id']} {r['name']} ({r['side']}'s side), invited to {len(r['event_ids'])} function(s)."

    @mcp.tool()
    def delete_guest(guest: str) -> str:
        """Remove a guest and their invite link/replies (confirm first)."""
        g = _guest(guest); _write(core.delete_guest, g['id']); return f"Removed {g['name']}."

    @mcp.tool()
    def set_rsvp(guest: str, function: str, answer: str, people: int = 1) -> str:
        """Record a reply a guest gave in person/by phone. answer: coming | not_coming | waiting. people = how many are coming (1-20)."""
        g = _guest(guest); e = _event(function)
        status = {'coming': 'accepted', 'yes': 'accepted', 'not_coming': 'declined', 'no': 'declined', 'waiting': 'pending'}.get(answer.lower())
        if not status: raise ToolError('answer must be coming, not_coming or waiting.')
        _write(core.set_guest_rsvp, g['id'], _model(core.GuestRsvpIn, statuses={e['id']: status}, counts={e['id']: people if status == 'accepted' else 0}))
        return f"{g['name']} — {e['name']}: " + {'accepted': f'coming ({people})', 'declined': 'not coming', 'pending': 'waiting'}[status]

    # ---------------- vendors & payments ----------------
    @mcp.tool()
    def add_vendor(name: str, category: str, total_cost: int, side: str = 'both', phone: str = '', already_paid: int = 0) -> str:
        """Add a vendor/booking. side: bride | groom | both. already_paid becomes an undated payment (prefer record_payment with a date)."""
        v = _write(core.add_vendor, _model(core.VendorIn, name=name, category=category, amount=total_cost, side=side, phone=phone, paid_amount=already_paid or None))
        return 'Added ' + _vendor_text(v)

    @mcp.tool()
    def update_vendor(vendor: str, name: str = '', category: str = '', total_cost: int = -1, side: str = '', phone: str = '') -> str:
        """Change a vendor's details (id or name). Only passed fields change. Payments are separate (record_payment)."""
        v = _vendor(vendor)
        r = _write(core.update_vendor, v['id'], _model(core.VendorIn, name=name or v['name'], category=category or v['category'], amount=v['amount'] if total_cost < 0 else total_cost,
                                                         side=side or v['side'], phone=('' if phone == '-' else phone) if phone else v['phone']))
        return 'Updated ' + _vendor_text(r)

    @mcp.tool()
    def delete_vendor(vendor: str) -> str:
        """Delete a vendor with its payments and receipt photos (confirm first)."""
        v = _vendor(vendor); _write(core.delete_vendor, v['id']); return f"Deleted vendor {v['name']}."

    @mcp.tool()
    def record_payment(vendor: str, amount: int, paid_on: str = '', note: str = '') -> str:
        """Record one payment to a vendor (id or name). paid_on YYYY-MM-DD (optional, 'today' allowed); note e.g. 'advance, UPI'."""
        v = _vendor(vendor)
        day = Date.today().isoformat() if paid_on.strip().lower() == 'today' else (paid_on or None)
        r = _write(core.add_payment, v['id'], _model(core.PaymentIn, amount=amount, paid_on=day, note=note))
        return f"Recorded {_rs(amount)} for {r['name']}" + (f" on {_day(day)}" if day else '') + f". Now paid {_rs(r['paid_amount'])} of {_rs(r['amount'])}" + (f", due {_rs(r['amount'] - r['paid_amount'])}." if r['amount'] > r['paid_amount'] else ' — fully paid.')

    @mcp.tool()
    def update_payment(payment_id: int, amount: int, paid_on: str = '', note: str = '') -> str:
        """Correct a payment (ids from get_vendor). paid_on '' = no date."""
        r = _write(core.update_payment, payment_id, _model(core.PaymentIn, amount=amount, paid_on=paid_on or None, note=note))
        return 'Updated. ' + _vendor_text(r)

    @mcp.tool()
    def delete_payment(payment_id: int) -> str:
        """Remove a payment entry (confirm first)."""
        r = _write(core.delete_payment, payment_id); return 'Removed. ' + _vendor_text(r)

    # ---------------- notes (free text; family info, ideas, to-buy lists) ----------------
    CATS = {'family': 'Family info', 'ideas': 'Ideas', 'shopping': 'To buy', 'other': 'Other'}

    def _cat(c: str) -> str:
        key = {'family info': 'family', 'family': 'family', 'idea': 'ideas', 'ideas': 'ideas', 'to buy': 'shopping', 'shopping': 'shopping',
               'buy': 'shopping', 'other': 'other'}.get(c.strip().lower())
        if not key: raise ToolError('category must be one of: family, ideas, shopping (to buy), other')
        return key

    def _note(ref):
        with core.SessionLocal() as s:
            items = core.notes(search='', category='', _='claude', s=s)
        return _resolve(items, ref, 'note', label=lambda n: n['title'])

    def _note_head(n: dict) -> str:
        return f"#{n['id']} {'📌 ' if n['pinned'] else ''}{n['title']} [{CATS[n['category']]}] — updated {n['updated_at'][:10]} by {n['updated_by'] or 'someone'}"

    @mcp.tool()
    def list_notes(category: str = '', search: str = '') -> str:
        """Shared notes (pinned first). category: family | ideas | shopping | other. search matches title and text. Shows the first line of each."""
        with core.SessionLocal() as s:
            items = core.notes(search=search, category=_cat(category) if category else '', _='claude', s=s)
        return '\n'.join(_note_head(n) + (f"\n    {n['body'].strip().splitlines()[0][:140]}" if n['body'].strip() else '') for n in items) or 'No notes match.'

    @mcp.tool()
    def read_note(note: str) -> str:
        """Full text of one note (id or title)."""
        n = _note(note)
        return _note_head(n) + '\n\n' + (n['body'] or '(empty)')

    @mcp.tool()
    def add_note(title: str, text: str = '', category: str = 'other', pinned: bool = False) -> str:
        """Create a shared note. category: family (personal family info), ideas, shopping (to-buy list) or other."""
        n = _write(core.add_note, _model(core.NoteIn, title=title, body=text, category=_cat(category), pinned=pinned))
        return 'Saved ' + _note_head(n)

    @mcp.tool()
    def update_note(note: str, append: str = '', text: str = '', title: str = '', category: str = '', pinned: bool | None = None) -> str:
        """Change a note (id or title). append adds lines at the end (preferred for lists); text REPLACES the whole body — read_note first and keep what should stay."""
        n = _note(note)
        fields: dict = {}
        if append:
            fields['body'] = (n['body'].rstrip() + '\n' if n['body'].strip() else '') + append.strip()
        if text:
            if append: raise ToolError('Use either append or text, not both.')
            fields['body'] = text
        if title: fields['title'] = title
        if category: fields['category'] = _cat(category)
        if pinned is not None: fields['pinned'] = pinned
        if not fields: raise ToolError('Nothing to change.')
        r = _write(core.update_note, n['id'], _model(core.NoteUpdateIn, **fields))
        return 'Updated ' + _note_head(r)

    @mcp.tool()
    def delete_note(note: str) -> str:
        """Delete a note (confirm with the user first — the text is gone for good)."""
        n = _note(note); _write(core.delete_note, n['id']); return f"Deleted note {n['title']}."

    # ---------------- photos ----------------
    def _owner(vendor: str, function: str) -> tuple[str, int, str]:
        if bool(vendor) == bool(function):
            raise ToolError('Pass exactly one of vendor or function.')
        if vendor:
            v = _vendor(vendor); return 'vendor', v['id'], v['name']
        e = _event(function); return 'event', e['id'], e['name']

    @mcp.tool()
    def upload_photo(vendor: str = '', function: str = '') -> str:
        """Get a 30-minute upload link for a vendor's receipts or a function's venue photos (pass one, id or name).
        Give the link to the user (one tap on the phone, pick photo) or, if you can run code with internet access, run the curl command with the real file path."""
        kind, oid, label = _owner(vendor, function)
        with core.SessionLocal() as s:
            try:
                link = core.create_upload_link(s, kind, oid, _person.get() or 'Someone')
            except HTTPException as e:
                raise _err(e) from None
        return (f"Upload link for {label} (valid {link['expires_in_minutes']} min, several photos allowed):\n{link['url']}\n"
                f"From code/terminal: curl -F file=@/path/to/photo.jpg {link['url']}\n"
                "JPG/PNG/WebP up to 8 MB; the page shrinks big phone photos automatically.")

    @mcp.tool()
    def attach_photo_from_url(url: str, vendor: str = '', function: str = '', filename: str = '') -> str:
        """Download a public image URL and attach it to a vendor (receipt) or function (venue photo)."""
        kind, oid, label = _owner(vendor, function)
        data, ctype = fetch_image(url)
        name = filename or (urlparse(url).path.rsplit('/', 1)[-1] or 'photo')
        with core.SessionLocal() as s:
            try:
                a = core.store_attachment(kind, oid, data, ctype, name[:120], actor(), s)
            except HTTPException as e:
                raise _err(e) from None
        return f"Attached {a['filename']} to {label} (photo #{a['id']})."

    @mcp.tool()
    def delete_photo(attachment_id: int) -> str:
        """Delete a stored receipt/venue photo (confirm first)."""
        _write(core.delete_attachment, attachment_id); return f'Deleted photo #{attachment_id}.'

    return mcp


MCP = build_mcp()


def mcp_asgi_app(mcp: MCPServer):
    return mcp.streamable_http_app(stateless_http=True, transport_security=TransportSecuritySettings(allowed_hosts=ALLOWED_HOSTS))


class ConnectorApp:
    """Mounted at /mcp/{token}: unknown token -> 404; known -> run the MCP app as that person."""

    def __init__(self, mcp: MCPServer):
        self.mcp = mcp
        self.inner = None

    def fresh(self):
        """A session manager runs only once; build a new streamable app for every app start (and test client)."""
        self.inner = mcp_asgi_app(self.mcp)
        return self.mcp.session_manager

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http':
            return await self.inner(scope, receive, send)
        person = core.connector_person((scope.get('path_params') or {}).get('token'))
        if person is None:
            return await _plain(send, 404, b'Not Found')
        if scope.get('method') == 'GET':
            return await _plain(send, 405, b'Method Not Allowed', [(b'allow', b'POST')])
        token = _person.set(person)
        try:
            await self.inner(scope, receive, send)
        finally:
            _person.reset(token)


async def _plain(send, status: int, body: bytes, extra=()):
    await send({'type': 'http.response.start', 'status': status, 'headers': [(b'content-type', b'text/plain'), *extra]})
    await send({'type': 'http.response.body', 'body': body})
