# AI nameplate reader (branch claude/nameplate-reader)

Not live. Nothing here runs until someone deploys it. GitHub Pages does not publish this `_server` folder.
No AI account is connected, so the app shows **Not set up** and keeps reading plates on the phone like today.

## What it does
- The tech taps **Read the plate** as today. When the reader is set up and switched on, the plate photos
  (up to 3, shrunk to 1568 px) go to the `plate-read` edge function, which asks Claude Haiku 5.5 to copy what is printed:
  make, model, serial, size (printed tons, or cooling BTU/h ÷ 12,000) and refrigerant.
- If the model or serial is missing or hard to read, it tries once more with Claude Sonnet 5.5 (can be switched off).
  The Sonnet request has Anthropic's server-side fallback turned on: if Sonnet's safety check declines a photo,
  the API retries once on another model it picks.
- The app shows each line next to the photo with **Use** or **Keep/Skip**, exactly like the phone reader.
  Nothing is saved until the tech taps Use. Lines that were hard to read say "check each letter".
- Offline, not set up, switched off, at the monthly limit, or on any error, the phone reader runs instead.
- No photos and no plate text are stored on the server. `plate_log` keeps only who, when, which model, cost and ok.

## Switches (settings row `plateai`, in the app under Menu > Nameplate reader, accounting admins only)
- `on`: off by default.
- `cap`: most to spend in a month, US dollars (default 5, max 100). A read is refused when this month's spend plus the
  most one read could cost would pass it.
- `second`: the Sonnet retry, on by default.
- Each person can do 60 reads a day.

## Cost (Claude API list prices, December 2026)
- Haiku 5.5: $0.10 in, $0.50 out per million tokens. One plate photo is about 1,500 to 3,300 tokens in, so a read is
  about $0.0003 to $0.0006. 600 reads a month is under 50 cents.
- Sonnet 5.5 retry: $2 in, $10 out per million tokens, about 1 to 2 cents a try.

## To turn it on (each step needs Daniel's yes)
1. Make an Anthropic API account at console.anthropic.com (separate from claude.ai), add a payment card, and set a
   monthly spend limit there too (for example $10) as a second stop.
2. Make an API key and add it as the Supabase secret `ANTHROPIC_API_KEY` on project dunham-hvac.
3. Run `_server/plate-read/migration.sql`. Undo: `drop table if exists public.plate_log;`
4. Deploy the `plate-read` function from `_server/plate-read/` (index.ts, logic.mjs) with JWT checking off
   (the function checks the user itself and refuses customers).
5. Merge index.html and equip-review.js and release the app.
6. Switch it on in Menu > Nameplate reader and set the monthly limit.

## Tests (made-up data only, no network)
- `node _server/plate-read/test/test.mjs` (server rules: switches, cap, daily limit, retries, cleanup of answers)
- `node _server/plate-read/test/app-test.mjs` (the review flow in equip-review.js with the AI path)
