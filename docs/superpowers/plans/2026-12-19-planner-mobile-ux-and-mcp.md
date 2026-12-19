# Planner on phones + receipt viewer + chat control (MCP) — plan

> **For agentic workers:** this is the phase-level plan the user approves first. After approval, each phase gets its own task-by-task plan (`superpowers:writing-plans`) and is executed with `superpowers:subagent-driven-development`.

**Goal:** Make the planner (`wedding.skdev.one/planner`) quick to read and edit on a phone, let every photo/receipt open big enough to read, and let the whole planner — including receipts — be run from a Claude chat through an MCP connector.

**Architecture:** Frontend stays React 19 + Vite with plain CSS (no UI library), restyled with CSS variables around a fixed bottom tab bar, list-first screens and one shared bottom-sheet editor and one shared photo viewer. The MCP server lives inside the existing FastAPI API (same container, same SQLite DB), mounted at a secret URL exactly like the Parakh connector (`mcp==2.3.0`, stateless streamable HTTP).

**Tech stack:** React 19, Vite, TypeScript, Vitest; FastAPI + SQLAlchemy + SQLite; `mcp` Python SDK 2.3.0; Playwright (Chrome) for phone screenshots.

**Inputs:** phone screenshots of every tab today (`~/work/wedding-planner-screenshots/planner-before/`), a mobile-UX review by Fable 5.2 (`docs/superpowers/specs/2026-12-19-mobile-ux-review-fable.md`), and the Parakh connector (`~/work/nutri-content/backend/app/mcp_server.py`, `app/connector.py`) as the MCP template.

---

## What's wrong today (390px phone)

| Problem | Where |
|---|---|
| Red hero + couple photo on **every** tab ≈ 585px before any content | all tabs |
| Pill tab row scrolls sideways — Budget and Gallery are off-screen | all tabs |
| Empty "Add …" forms sit **above** the data; bookings start ~2 screens down, guests ~2.4 | Budget, Events, Guests |
| Tapping a receipt does **nothing**; the delete badge sits on the thumbnail (easy mis-tap) | Budget, Events |
| Today is slogans ("Little steps, beautifully held") instead of what needs doing | Today |
| Two near-duplicate stat grids above the guest list | Guests |
| Playfair's old-style numerals make 0/1 look like letters in ₹ amounts | everywhere |
| 32px icon buttons, inputs under 16px (iOS zooms on focus), `window.confirm` dialogs | everywhere |

---

## Phase 1 — Quick wins (ship first, ~1 day)

Standalone; no stylesheet rewrite needed.

1. **Photo & receipt viewer** (the explicit ask) — `src/components/PhotoViewer.tsx`, used by receipts, venue photos and the planner gallery.
   - Tap a thumbnail → full-screen black overlay, image `object-fit: contain`; receipts open fit-to-width so the text is readable immediately.
   - **Pinch-zoom 1–5×**, double-tap toggles 1×/2.5×, drag to pan when zoomed (pointer events, ~150 lines, no library).
   - Swipe left/right between that vendor's/event's photos with a "2 / 3" counter; swipe down, ✕, or the phone's Back button closes it (pushes a history entry).
   - Top bar: vendor name + "₹50,000 paid of ₹1,50,000"; **Share/Download** (`navigator.share` with the file, falls back to download); view-only ↻ rotate.
   - **Delete moves into the viewer's ⋯ menu**; the trash badge on thumbnails is removed.
2. **New shell** — delete the hero on all planner tabs; add a 48px sticky header (S&P monogram · screen title · "71 days" chip) and a **fixed bottom tab bar**: Today · Tasks · Guests · Budget · More (More = Events, Gallery, Public invite, Log out). `viewport-fit=cover` + safe-area padding for iPhones.
3. **Input fixes** — all inputs ≥16px; ₹ fields `inputmode="numeric"` with live Indian grouping (1,50,000); phone fields `type="tel"`; icon buttons 44px, rows/buttons 48px; numbers in DM Sans with `tabular-nums`.
4. **Housekeeping** — sync `deploy/nginx/wedding-api.skdev.one` with the live file (it has `client_max_body_size 10M`, the repo copy doesn't).

**Done when:** on a 390px screen every tab shows real content above the fold, all tabs reachable in one tap, and a receipt can be opened, zoomed to read the line items, swiped to the next one, shared, and deleted from inside the viewer. Vitest covers viewer open/close/next/delete; Playwright phone screenshots before/after.

## Phase 2 — List-first editing + calmer design (~3–4 days)

1. **Design tokens** — rewrite `styles.css` (currently two minified lines of hardcoded hex) with CSS variables: cream page `#fffaf0`, white cards, 1px `#eadfca` borders, 14px radius, no shadows; vermilion only for primary actions/active tab/amounts due; marigold for accents; add a calm green `#2f7d5b` for paid/coming. Type: Playfair only for monogram, countdown and Today's title; DM Sans everywhere else (22/16/14/12, figures 28). Spacing 4/8/12/16/24, 16px page gutter.
2. **One bottom-sheet editor** (`src/components/Sheet.tsx`) — tap any row → sheet with that record's fields and a sticky Save above the keyboard; same sheet for "+ Vendor / + Guest / + Function" (labelled button in each list header, no FAB). Back button and backdrop close it.
3. **One-tap edits autosave** — task checkbox, RSVP chips, and "Paid": tap the amount → small sheet with **+ Add payment** and **Mark fully paid**.
4. **Undo instead of confirm** — deletes show a 5-second "Deleted · Undo" toast and only call the API when it expires; a real confirm stays only for deleting a whole function (it cascades).
5. **Per screen**
   - **Today:** countdown card (+ next function), *Needs attention* (overdue/due-soon tasks, checkable in place; vendors with balance due; "N guests haven't replied" → Guests), money strip (Paid / Due), recent activity (API `/activity` already exists).
   - **Tasks:** sticky add field, 52px rows (title + assignee · due · event), Open / Done / All chips, done collapsed; tap → edit title, assignee, due date, function.
   - **Guests:** sticky search + chips (All / Bride / Groom / Awaiting / Coming); one scrollable strip of per-function chips ("Tilak · 4 coming · 3 waiting") replaces both stat grids and filters the list; 60px rows with **WhatsApp** as the one visible action; Copy link, invited functions, RSVPs, headcount and note live in the sheet.
   - **Budget:** one summary card (big "Still due" + paid/planned bar); vendor rows ~72px with category · side, a thin paid bar, "₹50,000 / ₹1,50,000", receipt count + first thumbnail, call icon; sorted by amount due. Sheet shows receipts as a 3-column grid with an "Add receipt" tile.
   - **Events (under More):** card per function with date block, time, venue, side chip and venue-photo strip.
   - **Gallery (under More):** event chips + 3-column grid; upload button with the selected event preselected; empty events collapse to one line.
6. **Receipt upload from the phone** — "Take photo" (`capture="environment"`) and "Choose from library" (`multiple`) tiles; files are downscaled in the browser (longest edge 2000px, JPEG 0.82, also converts iPhone HEIC) and uploaded one by one with a progress ring and retry per photo.
7. **Backend additions** (small, all tested in `api/tests`):
   - `DELETE /tasks/{id}`; task PATCH already accepts title/assignee/due date/event (client just starts sending them).
   - `DELETE /guests/{id}` (removes invitation + RSVPs).
   - Guest PATCH accepts `phone` and `note`.
   - `PUT /guests/{id}/rsvp` so organisers can record a reply that came by phone.
   - `api.activity()` in the client.

**Done when:** no screen shows a form before its data; every record is editable in ≤2 taps from its list; screenshots of all six screens reviewed at 390px; existing 25 Vitest + 16 pytest tests updated and passing, plus tests for sheet, undo toast, paid quick-edit and the new endpoints.

## Phase 3 — Chat control via MCP (~2 days)

### How it's wired
- `api/app/mcp_server.py` builds an `MCPServer("Wedding planner")` (mcp 2.3.0, stateless streamable HTTP, `TransportSecuritySettings(allowed_hosts=["wedding-api.skdev.one", "localhost:*", "testserver"])`).
- Mounted at **`https://wedding-api.skdev.one/mcp/<secret>/mcp`**. Claude's custom connectors accept only no-auth or OAuth servers (no custom header), so the long secret in the path is the credential — same as Parakh. One env var `MCP_SECRET` (shared planner, one login today), compared with `hmac.compare_digest`; wrong secret → 404. Access logs redact `/mcp/<secret>`.
- **Shared logic, not duplicated:** the route bodies the tools need (events, tasks, guests/invites, vendors, attachments, RSVP summary, activity) move from `main.py` into `api/app/services.py`; HTTP routes and MCP tools both call it, so audit log, validation and cascades stay identical. Tool writes are logged with actor `Claude`, so they show up in Today → Recent activity.
- Bump `fastapi` to 0.136.x (what Parakh runs with mcp 2.3.0) and add `mcp==2.3.0`.

### Tools
| Read (safe) | Write (Claude confirms before deletes) |
|---|---|
| `overview` — countdown, next function, money, RSVP totals, open tasks | `add_task`, `update_task`, `complete_task`, `delete_task` |
| `list_events`, `list_tasks(status)` | `add_event`, `update_event`, `delete_event` |
| `list_guests(filter)`, `get_guest` (incl. invite link) | `add_guest` (+ invite), `update_guest`, `delete_guest`, `set_rsvp` |
| `list_vendors`, `get_vendor` (incl. receipts) | `add_vendor`, `update_vendor`, `record_payment(vendor, amount)`, `delete_vendor` |
| `rsvp_summary`, `recent_activity` | `create_upload_link`, `attach_photo_from_url`, `delete_attachment` |
| **`view_receipt(id)`** — returns the image itself, so Claude can read what a receipt says | |

### Receipts from a chat — the honest constraint
A photo you attach in a Claude chat is seen by Claude but **cannot be passed to a connector's tools** (the same limit Parakh documents). So:
1. **You send a receipt photo in chat** → Claude reads it (vendor, amount, date) and updates the booking (`record_payment`) → then calls `create_upload_link(vendor)` and gives you a one-tap link.
2. **The link** (`wedding.skdev.one/upload/<token>`, valid 30 min, one vendor/function, no login) opens a tiny page with Take photo / Choose from library — tap, pick the same photo, done. Reuses Phase 2's compressed upload.
3. **From Claude Code on the laptop** the same link accepts `curl -F file=@receipt.jpg <link>`, so Claude can attach a local file itself with no tap.
4. **Already online** (a public image URL): `attach_photo_from_url` downloads it server-side (http/https only, private/loopback IPs blocked, ≤8 MB, images only).
5. `view_receipt` closes the loop: "how much have we paid the band per the receipts?" works.

### Connecting
- claude.ai (web + phone app): Settings → Connectors → **Add custom connector** → paste the URL.
- Claude Code: `claude mcp add --transport http wedding https://wedding-api.skdev.one/mcp/<secret>/mcp`.

**Done when:** `api/tests/test_mcp.py` drives every tool through an in-process MCP client (pattern from Parakh's `tests/test_mcp.py`), including the upload-link page/curl path and SSRF rejection; a live claude.ai chat can add a task, record a payment from a receipt photo, and attach that photo through the link.

---

## Rollout (every phase)
1. Work on a branch in a worktree; Vitest + pytest + `npm run build`.
2. Playwright phone screenshots (390×844) of each changed screen against a local API with a throwaway DB, reviewed before merge.
3. Backend first: back up `wedding.db` + `main.py` on the server, deploy with `docker compose up -d --build --force-recreate`, read-only checks on prod.
4. Merge to `main` only with your OK → Vercel deploys → read-only live check.

## Decisions for you
1. **Pinch-zoom viewer** (recommended, ~150 lines) vs. cheaper double-tap zoom + "Open original"? *Recommendation: full pinch-zoom — reading receipts is the point.*
2. **Payment history** — store each instalment with a date (new table, nicer for MCP "we paid the tent guy ₹20k today") or keep a single "paid so far" number? *Recommendation: add it in Phase 3 with `record_payment`.*
3. **Who uses the connector** — just you, or Puja too? One shared secret is simplest; two lets the activity feed say who did what.
4. **Family logins** — keep the single shared login (recommended for now), or separate logins so tasks can be "mine"?
5. **Order** — Phase 1 → 2 → 3 as above, or MCP before the restyle?
