# Dunham HVAC Field: update for Codex (Dec 15, 2026)

Repo: danielcocan51/dunham-field. Live: field.dunhamhvac.com. main = 455b3eb (build 20261216220000, cache field-v13).
Start every branch from main. Each release bumps `<meta name="build">` in index.html and `const V='field-vN'` in sw.js.

## Released today (all on main)
- field-v7 (753f9ef): same-visit combine or move keeps one trip charge unless the office already picked it (fixes the 7578580 regression in mergeBills/mvJobs).
- field-v8 (b3d257d): bill work from an accepted quote at the quoted price, once.
- field-v9 (7e1fdc1): take a part off stock at the place the tech picks.
- field-v10 (c2f8175): "Customer's own part" in the Came from pick; shows on quoted invoices at $0.
- field-v11 (8e2433e): your draft PR #3 finished: office can really move finished tasks between draft invoices (taskSplitCore, previewTaskSplit, case tsMove, "Move them" button; labor wording fixed). PR #3 is superseded, please close it. Also a real 3D duct layout view (dl3d, chips "3D view" and "Turn it").
- field-v12 (0b54244): areas get a building and a part (e.g. Building A, Upper roof): areaPart, areaBuildingRow, grouped Areas list in the More drawer, fsAreaGo / fsAreaBld.
- field-v13 (455b3eb): team prep (label sheet sizes, unused photo list with a guard until records load, trip charges per customer page, fill-in unit sheet without refrigerant for heaters/furnaces/boilers), plus two features shipped SWITCHED OFF (below).

## Switched off on purpose (do not turn on)
1. QuickBooks drafts ("Put in QuickBooks" button). App side is in index.html (qbDraftCard, qbDraftGo, qbDr). Off unless the server reports drafts.on. Server code: _server/qbo/ (draft.ts, index.ts, intuit.ts, seal.ts) and _server/db/qbo_push.sql. NOT deployed: needs the new table, the edge function update and switching on for the real company. Waiting on Daniel: unsent invoices or estimates in QuickBooks. Tests: node _server/test/draft-test.mjs (93 pass); _server/test/app-draft-test.mjs needs jsdom.
2. Customer emails (done, visit reminder, invoice, payment reminder, quote). Settings in Menu > Customer emails; company, per-kind and per-customer switches all start off, and emOn() also needs the server status ready. Templates: email-templates.js (copy in _server/customer-email/, must match). Server: _server/customer-email/ (index.ts, logic.mjs, migration.sql, cron.sql). NOT deployed: needs an email service account (Daniel opens it) and DNS records on dunhamhvac.com. Test: node _server/customer-email/test/test.mjs (67 pass).
- Server code lives under _server/ because GitHub Pages (no .nojekyll) does not publish folders starting with _. Keep it that way; do not add .nojekyll.

## Open branches
- Merged and can be deleted: claude/area-groups, claude/batch-release, claude/customer-emails, claude/qbo-drafts, claude/team-prep, claude/task-move, claude/trip-combine-fix, claude/k-survey-release.
- Your draft PR #3 (codex/l-invoice-task-preview): superseded by field-v11.
- Older claude/kit-* and claude/k-* branches are from Dec 13-14 work already covered in Codex-update-from-Claude.md (main channel files).

## What Codex should own next
1. Server and database side of the two switched-off features: review _server/db/qbo_push.sql and _server/customer-email/migration.sql (row level security, who can read email_log), and the two edge functions. Deploy nothing; Daniel decides when.
2. Offline sync and database rules from the earlier handoff (Codex-2-offline-failures.md, Part 2 of Codex-all-in-one.md). Still yours.
3. Survey three-way merge (merge3) from the survey review: still the one failing review check.
4. Print timing: repPrint / qprint still use a 50 ms wait; switch them to afterprint like lbPrint.
5. Review index.html changes from today for anything you would do differently, and send findings as a draft PR against main, not a push.

## Rules
- Do not push to main or deploy edge functions. Claude merges, tests and releases on Daniel's yes.
- Never send customer emails, touch the real QuickBooks company or delete data in tests. Use demo data (#demo on the live site works with no sign-in).
