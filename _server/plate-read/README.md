# AI nameplate reader and spec lookup

Not live. Nothing here runs until someone deploys it. GitHub Pages does not publish this `_server` folder.
No AI account is connected, so the app shows **Not set up** and keeps reading plates on the phone like today.

## What it does
1. **Reads every photo of the unit together** (up to 8, nameplate photos first, shrunk to 1568 px) in one call to
   Claude Haiku 5.5. The answer says what each photo shows (unit plate, motor plate, compressor plate, wiring diagram,
   belt, filters and so on), copies every printed value with the photo it came from, and lists the photos that would
   settle what is still missing or doesn't agree, in plain words.
   - If the model or serial is missing or hard to read, it reads once more with Claude Sonnet 5.6 (can be switched off).
     That request has Anthropic's server-side fallback turned on: if Sonnet's safety check declines, the API retries
     once on another model it picks.
2. **Looks up the maker's spec for that exact model** on the web (Anthropic's web search and web fetch tools).
   A value is kept only when the page the search really returned shows it for this exact model, its base model
   (the start of the number, at least 8 characters) or the maker's family pattern. Each kept value has its source.
   Results are cached per make and model for 180 days, so a model is looked up once.

3. **Sorts a new unit's photos.** On the survey screen (adding a unit, after putting it on the site map), the tech can
   take every photo at once, in any order, with **Take or pick photos**. **Sort and read the photos** reads them all
   (8 per call, up to 24) and puts each in its place: unit, indoor, motor and compressor plates go with the nameplate
   and ID photos, the rest stay unit photos. Blank captions get what the photo shows; a caption the tech typed stays.
   The same pass reads the plates, so the lines to check appear right away, then the spec lookup runs.
   It warns when a photo seems to be of another unit, and when the serial is already on another unit at the site.
   Nothing reaches the unit list until the tech saves the survey; the draft is kept on the phone like any survey draft.
   With the AI off or offline, the photos land as unit photos and the tech sorts them by hand as today.

In the app, the tech sees each line next to the photo with **Use** and **Keep/Skip**. Nothing is saved until they tap.
- What the photos show wins over the lookup. A motor or compressor plate counts as what is installed. When the unit's
  own plate or the maker's spec says something else, both are shown ("The part may have been replaced"), Use saves the
  installed value in the field and keeps the maker's value in `unit.maker` (shown under the unit's specs).
- Lookups only fill blank fields. A value someone typed is never replaced; the maker's value is offered beside it.
- Asked-for photos have **Add photo** and **Skip**. A skipped photo isn't asked for again on that unit this session,
  and its fields stay blank.
- **Use the plain lines** uses every line that fills a blank and wasn't marked hard to read or not matching.
- Offline, not set up, switched off, at the monthly limit, or on any error, the phone reader runs as before.
- No photos and no plate text are kept on the server. `plate_log` keeps who, when, which model, cost and ok.
  `plate_specs` keeps the maker's published spec per model, with sources.

## Switches (settings row `plateai`, in the app under Menu > Nameplate reader, accounting admins only)
- `on`: off by default.
- `cap`: most to spend in a month on reads and lookups together, US dollars (default 5, max 100). A call is refused
  when this month's spend plus the most it could cost would pass the cap. Web searches ($0.01 each) are counted.
- `look`: the spec lookup, on unless switched off. `lookModel`: `quick` (Haiku 5.5, default) or `careful` (Sonnet 5.6).
- `second`: the Sonnet 5.6 second read, on by default.
- Each person: 120 reads and 60 lookups a day.
- **Compare the two lookups** (accounting admins): runs both lookups for one model you know, side by side, with the cost.

## Cost (Claude API list prices, December 2026; not yet measured on real photos)
- Reading a unit's photos (Haiku 5.5, $0.10 in, $0.50 out per million tokens): about $0.002 for 6 photos.
- Quick lookup of a new model: about $0.03 to $0.05 (2 to 4 searches at $0.01 each, plus the pages read).
- Careful lookup of a new model (Sonnet 5.6, $2 in, $10 out): about $0.15 to $0.25.
- A model looked up before: free.
- Sorting a new unit's photos is the same as a read: about $0.002 for 8 photos.
- A typical new unit, read twice (before and after the extra photos) with a quick lookup: about 5 cents.
  30 new units a month is about $1.50, or about $6 with the careful lookup.

## To turn it on (each step needs Daniel's yes)
0. Done Dec 22, 2026: steps 1 to 5 (key saved by Daniel, tables added, function deployed, app released as field-v60).
1. Make an Anthropic API account at platform.claude.com (separate from claude.ai), add credit, and set a monthly
   spend limit there too (for example $10) as a second stop. Web search is on by default for a new organization.
2. Make an API key and add it as the Supabase secret `ANTHROPIC_API_KEY` on project dunham-hvac.
3. Run `_server/plate-read/migration.sql`. Undo: `drop table if exists public.plate_specs; drop table if exists public.plate_log;`
4. Deploy the `plate-read` function from `_server/plate-read/` (index.ts, logic.mjs) with JWT checking off
   (the function checks the user itself and refuses customers).
5. Merge index.html, equip-review.js and equip-review.css and release the app.
6. Switch it on in Menu > Nameplate reader, run Compare on a few models you know, and pick quick or careful.

## Tests (made-up data only, no network)
- `node _server/plate-read/test/test.mjs` (server rules: switches, cap, daily limits, retries, sources, cache)
- `node _server/plate-read/test/app-test.mjs` (the review flow in equip-review.js)
