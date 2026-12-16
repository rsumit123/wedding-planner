# 3D mandap invite + working RSVP links — design

Date: 2026-12-16. Approved in conversation (choices: B = 3D mandap, A = personalised 3D invite ends in RSVP, A = per-event attend + headcount).

## Problem
- `/rsvp/{token}` exists in the API, but nothing in the frontend opens it and the planner never shows the token, so invites can't be sent.
- Editing a guest (`PATCH /guests/{id}`) deletes the invitation and mints a new token — any link already shared breaks and RSVPs are lost.
- Public invite is a flat page; the planner countdown points at the old date (2026-12-01).

## URLs (frontend, Vercel SPA rewrite to index.html)
- `/` — public 3D invite (no RSVP section).
- `/i/<token>` — personalised 3D invite: "Dear <name>", only invited events, RSVP section.
- `/planner` — planner (login if needed). Old "Planner login" button navigates here.

## Backend changes (`api/app/main.py`)
- `invitation_events.guests_count INTEGER NOT NULL DEFAULT 0` — added via the existing startup `PRAGMA`/`ALTER` pattern.
- `RsvpIn` gains `counts: dict[int, int]` (each 0–20, default `{}`). Accepted events with no count store 1; declined/pending store 0.
- `GET /rsvp/{token}` returns `guests_count` per event and the guest note. Events ordered by date.
- `PATCH /guests/{id}` keeps the existing invitation token: it adds/removes `InvitationEvent` rows to match the new selection, preserving statuses of kept events.
- `GET /guests` adds `token` (latest invitation) so the planner can build links.
- `GET /rsvp-summary` (auth): per event `{event_id, name, date, accepted, declined, pending, headcount}`.
- RSVP submit writes an activity entry: "RSVP from <name>".

## Frontend
- `src/router.ts` — tiny path parser: `{kind:'public'} | {kind:'invite', token} | {kind:'planner'}`; `navigate()` uses `history.pushState`.
- `src/invite/InviteSite.tsx` — scroll page: hero → couple photo → celebrations → RSVP (invite only) → gallery. Content is plain DOM layered over a fixed canvas.
- `src/invite/MandapScene.ts` — procedural three.js scene (four carved pillars, tiered canopy, drapes, marigold garlands, string lights, havan kund with flame, diyas, falling petals, gold dust). Camera path keyed to scroll progress (0–1). Loaded with dynamic `import()` so three.js stays out of the planner bundle. Pauses when tab hidden; DPR capped at 1.5.
- Fallback: if `prefers-reduced-motion`, no WebGL, or the scene import fails → a static CSS-painted dusk/mandap backdrop; all content identical.
- `src/invite/RsvpForm.tsx` — per event: Attending / Can't make it, and a "How many of you?" stepper (1–20) when attending; note box; Send → thank-you state; can be changed later from the same link.
- Planner `GuestManager`: per guest "Copy link" and "WhatsApp" (wa.me text with name + link); RSVP status chips. New RSVP summary card (accepted/declined/pending/headcount per event) on the guest page.
- Countdown target: 2027-02-27 20:00.

## Error handling
- Unknown/invalid token → friendly "This invite link isn't valid — please ask the family for a new one" + still shows public invite.
- RSVP save failure → inline error, answers kept, retry.

## Testing
- API pytest: headcount round-trip, count bounds (422), guest edit keeps token + statuses, summary counts, unknown token 404.
- Vitest: router parsing; RsvpForm submits statuses + counts; InviteSite personalised greeting with mocked API and scene disabled in jsdom.
- Manual: build, then phone-size screenshots of `/` and `/i/<token>` against the real API.

## Deploy
- Backend: copy `api/app/main.py` to `ssh-social:~/wedding-planner-api/api/app/`, back up `wedding.db` first, `docker compose up -d --build`.
- Frontend: merge to `main` → Vercel. (Branch pushed; merge needs the user's OK.)
