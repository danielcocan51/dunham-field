# Customer emails (switched off)

Field can email customers by itself: a note when a job is finished, a reminder the day before a visit, and invoices, payment reminders and quotes when the office presses Email. Everything starts **off**. Nothing goes out until all of these are done and someone with account rights switches it on in Field, under Menu > Customer emails, for each kind of email and each customer.

## Files
- `../../email-templates.js`: the wording of every email. Field uses it for the preview, and the server uses the copy in this folder. The two copies must stay the same (the test checks this).
- `logic.mjs`: who gets what, when, and the safety limits (daily cap, 3 manual sends per record per day, never twice for the same job, one record per tap, nothing again within 2 minutes, and sends still "sending" after 15 minutes marked failed for a check, never resent by themselves).
- `money.mjs`: the invoice, reminder and quote words and amounts, built on the server from the saved invoice or quote (a copy of the app's own rules). The phone's amounts only have to agree with them. Deploy it with `index.ts`.
- `index.ts`: the Supabase function `customer-email`.
- `migration.sql`: the `email_log` table and the trigger that queues a "job finished" email.
- `cron.sql`: runs the function every 5 minutes.
- `test/test.mjs`: `node _server/customer-email/test/test.mjs`, no installs needed.
- `test/money-test.mjs`: checks that `money.mjs` says exactly what the app says. Run it after any change to the invoice or quote wording in `index.html`.

## Setup (needs Daniel's yes for each step)
1. Make an account with an email sending service (built for Resend; about $20 a month for 50,000 emails, free for 3,000 a month and 100 a day).
2. Add the DNS records the service gives you to dunhamhvac.com, so mail from service@dunhamhvac.com is trusted.
3. In Supabase, set function secrets: `RESEND_API_KEY`, `FROM_EMAIL` (for example `Dunham HVAC <service@dunhamhvac.com>`), `CRON_SECRET` (any long random text).
4. Apply `migration.sql`.
5. Deploy `index.ts` as `customer-email` with JWT checking off (`verify_jwt: false`). The function checks the sign-in itself, and the timer has no sign-in.
6. Put the same `CRON_SECRET` in Vault and run `cron.sql`.
7. In Field: Menu > Customer emails > Send me a test. Then switch on the kinds and the customers you want.

To stop everything at once, switch the company switch off in Field, or run `select cron.unschedule('customer-email');`.
