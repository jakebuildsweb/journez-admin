# AGENTS.md — Admin Portal (`admin-portal/`)

> **READ THIS FIRST** before editing any `.js` here. Pushing does not deploy — see the deploy path below.

## Owns
The Journez admin portal front-end: the `/admin-locations` and `/admin-events` pages' behaviour — auth/session, Supabase CRUD, the CSV importers, hours editor, image upload.

- `admin-core.js` — shared: Supabase client, session/auth (`requireSession`, `signOut`), `sbFetch`, image upload, toasts, modal helpers, and the cross-page helpers below.
- `locations.js` — locations page: CRUD, hours editor, locations CSV import.
- `events.js` — events page: CRUD, events CSV import (different schema from locations).

### Shared contracts in `admin-core.js` (2026-08-18)
Everything here exists because both page scripts needed it. **If you are about to write a helper in `locations.js`, check whether `events.js` has one too — if so it belongs in core.** The two pages were 34% duplicated before this pass.

- **`esc(value)`** — HTML-escapes anything interpolated into `innerHTML`. Every row field, filename, and error message rendered by either page goes through it. Location and event names come from scraped CSV imports, so they are untrusted input.
- **`safeUrl(url)`** — returns the URL only if it is `http(s)://`, else `''`. Required for any user-supplied value that reaches an `href` (the events table renders `website`); `esc` alone does not stop `javascript:`.
- **`debounce(fn, wait)`** — both search inputs are debounced at 150ms. Un-debounced, each keystroke rebuilt 400+ rows of `innerHTML`.
- **`countRows(table)`** — `HEAD` + `Prefer: count=exact`, reads `Content-Range`. Use it for stat cards and badges. Both pages used to fetch every row's `id` to call `.length` — that was 19.7KB per load on the events page.
- **Cities cache** — `getCities()` / `setCities()` / `getCityName()` / `getOrCreateCity()`. Core owns the array and **mutates it in place**, so a page-level `const CITIES_DATA = getCities()` stays valid forever. Never reassign it; call `setCities()`.
- **Regions cache** (2026-12-17) — `getRegions()` / `setRegions()` / `findRegion(nameOrSlug)`, same in-place rule. `cities.region_id` → `public.regions` (5 rows; RLS public read, `is_admin()` writes). `getOrCreateCity(name, lat, lng, regionName)` sets the region on a new city. The locations page has an All Regions filter that also narrows the city dropdown.
- **Profile image** — `handleProfileFile` / `setProfilePreview` / `clearProfileImage` / `getProfileImageUrl`, plus `toggleNewCity` and `switchImgTab`. Core owns the `profileImageUrl` state; read it with `getProfileImageUrl()` when building a save payload.

Functions that share a *name* across the two pages but not a body — `renderTable`, `loadAndRenderTable`, `confirmImport`, `handleImportFile`, `downloadTemplate`, `loadReferenceData`, `applySortFilter`, `resetImageState`, `formatTime` — differ by schema and stay per-page **on purpose**. Do not unify them.

### Table rows are cached and patched, not refetched
Each page keeps its rows in a module-level array (`LOCATIONS` / `EVENTS`) plus a cross-entity count (`EVENT_COUNT` / `LOCATION_COUNT`). After a single save or delete, call **`applyLocalChange({ row })`** or **`applyLocalChange({ removedId })`** — it patches the cached array, re-sorts, re-renders, and refreshes the stat cards with **zero network requests**. `saveLocation`/`saveEvent` pass the row PostgREST returns (`Prefer: return=representation`, already the `sbFetch` default).

`loadAndRenderTable()` is the full refetch and is now reserved for **page boot and CSV import** — import touches many rows at once, so a reload is correct there. Do not reach for it after a single-row write: on the locations page that is a 377KB round trip to change one field.

Anything reading `window._allLocations` / `window._allEvents` is stale — those globals are gone.

## Out of scope
The location dataset itself and the pipeline that produces the CSVs → `../assets/data/AGENTS.md`. Supabase schema/RLS, TTS/audio → root `CLAUDE.md`. Webflow page *markup/CSS* lives in each page's custom code in Webflow, not here.

## Repo identity
Clone of **`jakebuildsweb/journez-admin`** (GitHub, public). `origin` is the real remote — commits and pushes here go to the actual repo.

## Branches — consolidated 2026-08-05
**`main` is the single source of truth, and the only branch.**

History: production used to run from a branch called `jakebuildsweb-patch-1` while `main` sat stale, diverged, and missing `admin-core.js` entirely (its HEAD was literally `Delete admin-core.js`). On 2026-08-05 that branch was merged into `main`, both Webflow pages were repointed at `main`, the site was published, and the old branch was deleted after verifying nothing referenced it.

## How a change reaches production
Editing files here does **not** update the live site. The Webflow pages load this code over jsDelivr from GitHub:

1. Commit and push to `main`.
2. Update the `<script src>` refs in the Webflow page's **footer custom code** to the new commit SHA (Webflow MCP: `data_scripts_tool` → `get_page_freeform_code` / `set_page_freeform_code`, or just edit in the Webflow UI — the tags are the last two lines of the footer block).
3. Publish the Webflow site.

Page IDs: `admin-locations` = `641b296798b82f3f8410de21`, `admin-events` = `69aa75a90845c838f5c68065`.

**Prefer pinned commit SHAs over branch refs.** A branch ref auto-deploys on every push and jsDelivr caches it for ~12h, so you get delayed, unpredictable rollouts. A pinned SHA is immutable and cached permanently — deploys happen only when you deliberately bump the ref.

### Currently live (verified by curl 2026-12-17)

Both domains (`journez-app.webflow.io` and `www.journez.app`) serve the same pins, published 2026-12-17:

| Page | admin-core.js | page script |
| --- | --- | --- |
| `/admin-locations` | `61b17bc7726c824b1fd6175c3d02b009dc260168` | `locations.js` @ `413a274a13c98e5215e0d269c306e9a9804fafe4` (2,000-row import, 2026-12-18) |
| `/admin-events` | `61b17bc7726c824b1fd6175c3d02b009dc260168` | `events.js` @ `db54dfa21ffcdd442b6256fc61e0a122ebc7324e` (unchanged since) |

The locations footer's CSV column reference also gained a `region` chip. Roll back locations.js to `61b17bc…` (500-row cap) or further to `cce10072aa47ddaa2105cd250be6c1ed82980545` with core `db54dfa…`.

**Verify the live pin by curl before trusting this section, and check staging and production separately.** Two mistakes are on record here: it once claimed a completed publish had been blocked, and the footers can sit saved-but-unpublished at a SHA neither domain is serving (they were at `198942f` while both domains served `ff9c78a`). The saved footer ref, the staging ref, and the production ref are three different things.

```bash
for h in https://journez-app.webflow.io https://www.journez.app; do echo "$h"; curl -s -L "$h/admin-locations" | grep -o 'journez-admin@[0-9a-f]\{40\}'; done
```

Previous pins, in order: `0879fe7d43c332473976db73e6777ffba7902819` (the `is_admin` write gate, the CSV importer's legacy `operating_hours` shape, `Open 24 Hours` parsing, the `Event` category key, the importer Back-button fix), and before it `f4c07ea4458a4e5a4efbe5cfcbd378d452582681`. Roll back by re-pointing both footers at one of those and republishing.

**The footer-swap procedure below works — it was used for this deploy and the result was byte-identical to the intended file.** The reliable trick: don't retype the footer. `curl` the published page, slice from `<div class="toast-wrap"` to `</body>`, string-replace the old SHA, diff to prove only the two script lines changed, then write that back.

**Note on branches:** these commits were briefly on a topic branch (`security/admin-write-gate`) that was never pushed. It was fast-forwarded into `main` and the topic branch retired — `main` remains the only branch on GitHub, per the rule above.

Each footer also contains one or two **commented-out** `@main/...?v=1` script lines left over from the old workflow. They are inert — don't mistake them for the active refs.

### Editing the footer safely
The footer block is ~8–10KB of modal HTML with the script tags as the last two lines. `set_page_freeform_code` replaces the **entire** block, so never hand-retype it. The safe procedure, used for the 2026-08-05 repoint:

1. `get_page_freeform_code` and save the current footer to a local backup file.
2. Do the ref swap **programmatically** (string replace on the exact old tag), and `diff` old vs new to prove only the script lines changed.
3. Sanity-check that every `onclick="handler(...)"` in the footer is still exported by the matching `.js` (`window.handler = ...`) — this catches a dropped element better than eyeballing.
4. `set_page_freeform_code`, publish, then verify the live HTML with `curl | grep jsdelivr`.

## Auth — the database is the enforcement point
Write access to `locations`, `cities`, `categories`, `events` and the `location-images` and `location-audio` buckets is gated by RLS policies that call `public.is_admin()`, which checks membership in `public.admin_users`. Seeded 2026-08-05 with `admin@journez.app`. Migration and verification notes: `../docs/MIGRATION-admin-rls.sql`.

`requireSession()` only checks that a `jrn_session` exists and has not expired. `requireAdmin()` additionally calls the `is_admin` RPC and redirects non-admins to `/admin-login?denied=1`; both page scripts call it first thing in their `DOMContentLoaded` handler.

**That client check is UX, not security, and must never be treated as the control.** `sbFetch` sends the user's own JWT straight to PostgREST, so any signed-in user can bypass the portal entirely with curl. If you add a new admin-only table or bucket, the RLS policy is the thing that protects it — granting the front-end a new button protects nothing.

Two exposed-function holes were closed 2026-08-18: `public.handle_new_user()` (the auth signup trigger) was `SECURITY DEFINER` and callable by `anon` at `/rest/v1/rpc/handle_new_user`, and `public.handle_updated_at()` ran with a mutable `search_path`. `EXECUTE` is now revoked from `anon`/`authenticated` on the former and `search_path = ''` is pinned on both. Verified afterwards that the signup trigger still mirrors into `public.users` (trigger execution does not re-check `EXECUTE`) and that the `events` updated-at trigger still fires. `is_admin()` stays executable by `authenticated` — the portal calls it.

Still open, both dashboard-only: Postgres `15.8.1.085` has outstanding security patches, and leaked-password protection is off. `public.audio_link_backup` holds 88 real rows with RLS on and no policies — inaccessible rather than exposed; drop it only on the user's say-so.

To add or remove an admin, insert into or delete from `public.admin_users`. It takes effect on the next query; no token refresh and no redeploy. Do not reach for a JWT/`app_metadata` claim instead — that was considered and rejected (`../docs/DECISIONS.md`, 2026-08-05) because revocation then waits on token expiry.

## Invariants (never violate)
- **Never commit secrets.** `admin-core.js` contains the Supabase URL and the **anon** key — public by design, RLS enforces access. Any service-role key, or any third-party API key (e.g. Speechify), must never land here — those go through a Supabase Edge Function. Mirrors the root `CLAUDE.md` hard rule.
- **Never delete a branch or commit that a live `<script src>` still points at.** jsDelivr resolves refs at request time; the page 404s the moment the ref disappears.
- **`dayHours()` (`locations.js:180`) is the only function allowed to build a stored `operating_hours` day.** Both writers — `collectHours()` (manual editor) and `hoursFromCSVRow()` (importer) — go through it, and a new write path must too. They diverged silently for two weeks and damaged 268 live rows; see the 2026-08-18 entry in `../docs/DECISIONS.md`. `node hours-check.js locations.js` asserts the round-trip.
- CSV importer behaviour is contract, not implementation detail — `../assets/data/AGENTS.md` documents the exact contract the 13 shipped CSVs rely on. Changing validation, city/category matching, or hours parsing can silently break a 271-row import.

## Confuses new engineers
- **A push does not deploy.** Both pages are pinned to commit SHAs, so a push changes nothing live until the Webflow ref is bumped and the site republished. (This is deliberate — `admin-core.js` used to sit on a branch ref and auto-deploy, which made rollouts unpredictable.)
- The events CSV schema is **not** the locations schema — different columns entirely (dates/times, no category, no hours, no phone).
- An unmatched CSV city name does not error on import — but it does **not** null out either. `handleImportFile` (`locations.js:829`) leaves `cityId: null` on the preview row, then `confirmImport` (`locations.js:902`) falls through to `getOrCreateCity()` (`locations.js:205`), which POSTs a **brand-new city** using that location's own lat/lng as the city centre. A typo (`Biloxi, Ms` vs `Biloxi`) permanently adds a near-duplicate to the `cities` table and the city filter. It also bypasses dedup: `isDupe` only fires when `cityObj` matched, so mistyped rows re-import as duplicates every time. See the importer contract in `../assets/data/AGENTS.md`.
- Because of that, the `city` value in any hand-written CSV must be an exact live city name. `docs/journez_template.csv` is a static snapshot — its example row currently matches (`Biloxi`, verified 2026-08-05), but the in-app `downloadTemplate()` builds from live data and can't drift.
- The footer custom code in Webflow is ~20KB of modal HTML with the script tags at the very end. When editing refs, change only those last lines — rewriting the whole block risks breaking the page's modals.
