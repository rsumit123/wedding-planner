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
   - **Simple zoom first (decided):** double-tap (or double-click) toggles 1×/2.5× at the tapped spot, drag to pan via native scrolling, and "Open original" opens the full image in the browser for pinch-zoom. Full pinch-zoom only if the review asks for it.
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
7. **Payment history (decided):** new `payments` table (`vendor_id`, `amount`, optional `paid_on` date, optional `note`, `created_at`); a vendor's "paid so far" becomes the sum of its payments. Existing `paid_amount` values are migrated as one undated payment each. The Paid quick-edit gains "+ Add payment" (amount, date defaults to today but can be cleared) and a list of past payments with edit/delete.
8. **Backend additions** (small, all tested in `api/tests`):
   - `DELETE /tasks/{id}`; task PATCH already accepts title/assignee/due date/event (client just starts sending them).
   - `DELETE /guests/{id}` (removes invitation + RSVPs).
   - Guest PATCH accepts `phone` and `note`.
   - `PUT /guests/{id}/rsvp` so organisers can record a reply that came by phone.
   - `api.activity()` in the client.

**Done when:** no screen shows a form before its data; every record is editable in ≤2 taps from its list; screenshots of all six screens reviewed at 390px; existing 25 Vitest + 16 pytest tests updated and passing, plus tests for sheet, undo toast, paid quick-edit and the new endpoints.

## Phase 3 — Chat control via MCP (~2 days)

### How it's wired
- `api/app/mcp_server.py` builds an `MCPServer("Wedding planner")` (mcp 2.3.0, stateless streamable HTTP, `TransportSecuritySettings(allowed_hosts=["wedding-api.skdev.one", "localhost:*", "testserver"])`).
- Mounted at **`https://wedding-api.skdev.one/mcp/<secret>/mcp`**, the secret in the path being the credential (same as Parakh; easiest for family to paste). **One link per person (decided):** a `connector_tokens` table stores a hash + the person's name; an organiser can create/revoke links from the planner (More → Chat connector). Tool writes are logged with that person's name, e.g. "Puja (via Claude): Recorded ₹10,000 for Shiv shankar band". Wrong/revoked secret → 404; access logs redact `/mcp/<secret>`.
- **Shared logic, not duplicated:** the route bodies the tools need (events, tasks, guests/invites, vendors, payments, attachments, RSVP summary, activity) move from `main.py` into `api/app/services.py`; HTTP routes and MCP tools both call it, so audit log, validation and cascades stay identical.
- Bump `fastapi` to 0.136.x (what Parakh runs with mcp 2.3.0) and add `mcp==2.3.0`.

### Tools
| Read (safe) | Write (Claude confirms before deletes) |
|---|---|
| `overview` — countdown, next function, money, RSVP totals, open tasks | `add_task`, `update_task`, `complete_task`, `delete_task` |
| `list_events`, `list_tasks(status)` | `add_event`, `update_event`, `delete_event` |
| `list_guests(filter)`, `get_guest` (incl. invite link) | `add_guest` (+ invite), `update_guest`, `delete_guest`, `set_rsvp` |
| `list_vendors`, `get_vendor` (incl. receipts + payments) | `add_vendor`, `update_vendor`, `record_payment(vendor, amount, paid_on?)`, `delete_vendor` |
| `rsvp_summary`, `recent_activity` | `upload_photo` (panel + link), `attach_photo_from_url`, `delete_attachment` |
| **`view_receipt(id)`** — returns the image itself, so Claude can read what a receipt says | |

### Receipts from a chat (researched 2026-12-19)
Facts that shape this (sources in the research notes below):
- Claude does have an official way to hand a chat attachment to a connector (the `io.modelcontextprotocol/files` extension), but it is **disabled for custom connectors** — only Directory-listed connectors with approved hosts get it.
- **MCP Apps render for custom connectors** (marked "Unverified") on web, Desktop, iOS and Android: a tool can show a small interactive panel inside the chat. The panel can `fetch()` our API if we declare it in `_meta.ui.csp.connectDomains` and allow its `*.claudemcpcontent.com` origin in CORS. Whether `<input type="file">` works inside it on each phone is **not documented** — must be tested.
- Claude's code sandbox can `curl` our upload endpoint only if the user allows `wedding-api.skdev.one` under Settings → Capabilities → allowed websites (plan-dependent; reports of it being flaky).

So we ship several paths, best first, each falling back to the next:
1. **In-chat upload panel (MCP App)** — "upload the band receipt" → Claude calls `upload_photo(vendor)` → a panel appears in the chat with **Take photo / Choose photo** and the vendor name; the picked photo is compressed and POSTed with a 15-minute single-use token, and the panel shows the thumbnail when done. You pick the photo once, inside the chat.
2. **One-tap upload link** (always returned alongside, works on every surface): `wedding.skdev.one/upload/<token>` — same picker, no login, valid 30 min for one vendor/function.
3. **Claude Code on a laptop:** the same link accepts `curl -F file=@receipt.jpg <link>`, so Claude attaches a local file itself.
4. **Optional, zero re-pick:** if you allow `wedding-api.skdev.one` in Claude's allowed-websites setting, Claude can push the photo you attached straight from its sandbox to the upload link.
5. `view_receipt(id)` returns the stored image so Claude can read it ("what's the balance on the band receipt?"), and Claude can read a photo you attach to fill in `record_payment` (amount, date) before filing it.

**First task of Phase 3 is a spike** on a real phone + web: a minimal MCP App with a file input posting to a test endpoint, and a sandbox `curl` test — before building the full toolset, so we know which path is the primary one.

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

## Decisions (from Sumit, 2026-12-19)
1. **Zoom:** build the simple version first (double-tap + pan + open original), review, then decide on pinch-zoom.
2. **Payments:** record each payment; its date is used when known, otherwise optional.
3. **Connector:** for multiple people → one link per person.
4. **Login:** keep one shared planner login for everyone.
5. **Order:** planner first (Phase 1 → 2), then MCP (Phase 3). Image upload from chat is a must-have → spike first in Phase 3.

## Status
- Phase 1 live on wedding.skdev.one (2026-12-19), plus receipt previews (thumb/view sizes, 30 s → ~2 s per receipt).
- Phase 3 (MCP) live 2026-12-19: `api/app/mcp_server.py` (~30 tools), per-person links via `/connectors` (links for Sumit and Puja created; kept outside git), `/upload/<token>` page + curl for photos, fastapi 0.136.3. Not yet built: in-chat upload panel (MCP App) and a planner screen to create/revoke links.
- Phase 2 live 2026-12-19.
- Phase 2 built on branch `planner-phase2` (screens in `src/planner/`, payments API, task/guest delete, guest phone/note, organiser RSVP, undo deletes, phone-side photo compression). 31 frontend + 24 API tests, end-to-end run in Chrome; migration rehearsed on a copy of the live DB (totals unchanged). Not deployed yet. Screenshots: `~/work/wedding-planner-screenshots/planner-phase2/`.
- Phase 1 built on branch `planner-mobile` (viewer, bottom tabs, header, inputs, lists-first on phones, nginx limit synced). Screenshots: `~/work/wedding-planner-screenshots/planner-phase1/`.
