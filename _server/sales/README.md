# Dunham Field sales platform

Leads with owners and time limits, inbox, calls, campaigns, commercial door knocking routes, customer reports and the website form.
Everything that can send (texts, email, browser calls, AI replies) is off until an account is connected and a manager switches it on, and test mode starts on.

| File | What it is |
| --- | --- |
| `migration.sql` | Tables and every rule: who sees a lead, how long they keep it, consent, blocks, hours, limits |
| `index.ts`, `logic.mjs` | The one server function, `sales`. Deploy with JWT check off; it checks each caller itself |
| `cron.sql` | The one minute timer (lead times, sending, campaigns) |
| `wordpress/` | The plugin that passes website forms in. The normal form email still goes out |
| `../../sales.js`, `../../sales-tools.js`, `../../unsubscribe.html` | The screens |

## Release, in this order
1. Run `migration.sql`. The app that is live now keeps working with it.
2. Make a random `CRON_SECRET`, store it as a function secret and in Vault as `sales_cron_secret`. Deploy `sales`. Run `cron.sql`.
3. Bump the build number in `index.html`, merge to main, check the live app.
4. As a manager run `sales_new_form_key()`, put the key in `wordpress/dunham-field-leads/key.php` (never committed), zip the folder, upload and turn on the plugin.
5. Update the website privacy wording (below). Turn on "Website forms become leads". Send one test form.

To go back: revert the merge, turn off the plugin, and remove the timer. The new tables can stay.

## Later, when an account is ready
Sales, More, Settings shows the steps and the addresses to paste. Only secrets and a switch are needed, no code:
- Texts: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`
- Browser calls: also `TWILIO_API_KEY`, `TWILIO_API_SECRET`, `TWILIO_APP_SID`
- Email: `RESEND_API_KEY`, `SALES_FROM_EMAIL`, `RESEND_WEBHOOK_SECRET`
- AI replies: `ANTHROPIC_API_KEY`

## Privacy wording to add to the website
> When you send a form on this site, we also save what you wrote in our own customer system so we can answer you and keep track of your request. Only our team can see it. We do not sell it. Ask us any time to delete it.

It replaces the sentence that says the website keeps no copy.

## Tests
All of them use a practice database and made-up companies. `test/db-test.mjs`, `server-test.mjs`, `logic-test.mjs`, `tools-test.cjs`, `plugin-test.php`, and `ui-test.cjs <lead|agent|routes|manage|roles>` in a real browser.

## Not in this version
Calling several people at once, dropping a recorded voicemail, and an AI that answers the phone.
