# QuickBooks drafts (branch claude/qbo-drafts)

Not live. Nothing here runs until someone deploys it. GitHub Pages does not publish this `_server` folder.

## What it does
- The office taps **Put in QuickBooks as a draft invoice** twice on the Books tab, on one verified invoice.
- The `qbo` edge function checks the numbers again, reads the customer, items and tax code back from QuickBooks by id,
  and makes one invoice (or estimate) there. It never emails or sends it. It makes at most one per app invoice
  (table `qbo_push`, and QuickBooks `requestid` on retries).
- In the real company the QuickBooks number is saved on the app invoice. The invoice cannot be reopened until the
  draft is deleted or voided in QuickBooks and the office taps **Unlink** (the server checks QuickBooks first).
- Sample mode only practices. Nothing goes out.

## Switches (server secrets)
- `QBO_DRAFTS`: off by default. Drafts work only when it equals the linked company's kind: `sandbox` or `production`.
- `QBO_DRAFT_AS`: `invoice` (default) or `estimate`. An unsent invoice counts in sales and money owed at once.
  An estimate does not touch the books until it is turned into an invoice in QuickBooks.

## To turn it on (each step needs Daniel's yes)
1. Run `_server/db/qbo_push.sql` on project dunham-hvac. Undo: `drop table if exists public.qbo_push;`
2. Deploy the `qbo` function from `_server/qbo/` (index.ts, intuit.ts, seal.ts, draft.ts). With `QBO_DRAFTS` unset it
   behaves like today's version 12 (read only).
3. Merge index.html and release the app.
4. Set `QBO_DRAFTS` (and `QBO_DRAFT_AS` if wanted). Today the link is the real company, so this means `production`.

## Tests (made-up data only)
- `node --experimental-strip-types _server/test/draft-test.mjs` (server logic against a fake QuickBooks)
- `npm i jsdom@24` somewhere, then `node _server/test/app-draft-test.mjs index.html _server/qbo/draft.ts` (the app in sample mode, fake server)
