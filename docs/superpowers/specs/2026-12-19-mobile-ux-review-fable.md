# Planner mobile UX review (Fable 5.2, 2026-12-19)

Input: phone screenshots in `~/work/wedding-planner-screenshots/planner-before/`, `src/App.tsx`, `src/api.ts`, `api/app/main.py`.
`[API]` = needs backend work; `[client]` = backend already supports it.
Distilled into `docs/superpowers/plans/2026-12-19-planner-mobile-ux-and-mcp.md`.

## Confirmed problems (+ ones not in the brief)
- Hero ≈585px on every tab; forms push bookings ~2 screens and guests ~2.4 screens down.
- Guests shows two near-duplicate stat grids ("RSVPs so far" + "Function totals").
- Playfair old-style numerals make 0/1 read as letters in ₹ amounts.
- "Public invite" is in the tab row but is a link, not a tab.
- Every section opens with a ~150px slogan heading.

## Recommendations
1. **Shell:** fixed bottom tab bar (Today · Tasks · Guests · Budget · More; More = Events, Gallery, Public invite, Log out), 48px sticky header (monogram · title · days chip), hero removed, `viewport-fit=cover`.
2. **Editing:** tap row → bottom sheet (same for add/edit), labelled "+ X" in list header (no FAB — collides with tab bar), single-value controls autosave with toast, delete only inside the sheet with a 5s undo toast (real confirm only for event delete), numeric ₹ with Indian grouping, `type=tel`, inputs ≥16px, segmented control for side, no swipe gestures.
3. **Screens:** Today = countdown + needs-attention + money strip + recent activity `[client]`; Tasks = sticky add, 52px rows, Open/Done/All, edit sheet `[client]`, delete `[API]`; Events = cards with date block + venue photos; Guests = sticky search + filter chips, one per-event chip strip, 60px rows with WhatsApp primary, guest phone/note/delete/RSVP override `[API]`; Budget = one summary card, 72px vendor rows with paid bar + receipt badge + call icon, sorted by due, receipts grid in sheet, payment history `[API]`; Gallery = event chips + 3-col grid, empty events collapsed.
4. **Viewer:** shared full-screen lightbox, receipts fit-to-width, pinch 1–5× + double-tap + pan (~150 lines pointer code; fallback double-tap + open original), swipe between photos with counter, swipe-down/✕/Back closes, share/download, view-only rotate, delete in overflow with undo. Upload: don't force `capture`; camera + library tiles; sequential queue with progress/retry; client downscale to 2000px JPEG 0.82 for receipts.
5. **Visual:** cream page, white cards, 1px #eadfca, 14px radius, no shadows; vermilion only for primary/active/due; marigold accents; green #2f7d5b for paid/coming; Playfair only for monogram/countdown/Today title; DM Sans 22/16/14/12, figures 28 with tabular lining nums; spacing 4/8/12/16/24, 16px gutter; 48px rows, 44px icon buttons. Rewrite `styles.css` with CSS variables.
6. **Ranked:** (1) viewer S–M, (2) shell S, (3) bottom sheets M, (4) Today M, (5) paid quick-edit + inputs + targets S, (6) Guests M, (7) undo toast + upload queue M, (8) task edit + task/guest delete + guest phone/note S+API. Items 1, 2, 5 can ship first without the CSS rewrite.
