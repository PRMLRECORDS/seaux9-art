# SEAUX9.ART

Official artist site for **SEAUX9 & THE DIVINE SOUND**.
Static site, zero build dependencies at runtime, served by GitHub Pages at `seaux9.art` from `PRMLRECORDS/seaux9-art` (branch `main`). `www.seaux9.art` is a CNAME to `prmlrecords.github.io`.

> Interim home while `seaux9.com` is squatted — re-purchase window opens **~Feb 2027**.

## Brand lock

| Token | Value |
|---|---|
| Forest (ground) | `#1E2F23` |
| Sage | `#7A9E52` |
| Lime (primary action) | `#9EE326` |
| Light Green | `#C6F174` |
| Cream (light ground / dark-bg text) | `#EDFFC2` |
| Teal | `#00A9A5` |
| Display font | WDXL Lubrifont TC (`assets/fonts/WDXL-Latin.woff2`, Latin subset, OFL) |
| Hand/body font | Kalam Light/Regular/Bold (woff2, OFL) |
| Logo | `assets/seaux9-logo.svg` — traced from `Seaux S Logo Final.png`, fills with `currentColor` so CSS can paint it any brand color |

The CSS keeps semantic variable aliases (`--ink`, `--paper`, `--red`, `--aqua`, `--sun`) mapped to the six official colours so older templates change together. Text pairings have been checked against WCAG contrast; do not use Cream text on Lime/Teal/Sage or Teal/Sage on Cream.

## Folder map

```
index.html              the site (logo SVG embedded as <symbol> by build.py)
assets/css/style.css    all styling
assets/js/main.js       renders releases/events/posts/socials from content data
content/site.json       ★ THE source of truth — edit this
content/site.data.js    auto-generated from site.json (makes file:// viewing work)
scripts/build.py        rebuild step (logo injection + data embed)
scripts/post.py         posting CLI (see below)
join/index.html         free 9Squad page; opens the full-page signup
band/index.html         SEAUX 9 & THE DIVINE SOUND roles + embedded interest form
forms/index.html        hub for all live forms and booking
level99/index.html      unlisted NFC start page (noindex, not in nav or sitemap)
level99/welcome/        post-form Level 99 page with socials and the optional donate link
card/index.html         direct contact card; no marketing gate
```

## Money (all LIVE Stripe, created 2026-07-25)

- **Store**: music/merch payment links (CDs $17.99–$22.22, vinyl $100, digital $9–$22.22, shirt $36 w/ size dropdown, posters $15); **new green sticker 3-pack $3.69** via `https://buy.stripe.com/5kQbJ2dTf8JE7zg6QG1ZS1s` — physical items collect US shipping + phone
- **Donations**: custom-amount link `https://donate.stripe.com/3cIdRa3eBaRMdXEdf41ZS1k`
- **9SQUAD Inner Circle**: $9.99/mo subscription `https://buy.stripe.com/dRm6oIeXj3pkbPwdf41ZS1l`
- **Fan signup**: /join/ explains the free 9Squad and opens the full-page signup.

## Music storefront (`/music/`)

The direct-from-the-artist storefront was added in January 2027. It is the
shareable paywall page: cover art in shrink wrap, **"Would you like to listen?"**
on click, 30-second previews, signed-in purchase and owned full-track playback
and MP3 downloads. No app is required.

- `music/index.html` = the record shelf. `music/<slug>/` = focused release
  pages. `music/account/` = fan library and downloads (noindex).
- `content/music.json` is the single source of truth for releases, tracks,
  prices, previews and Stripe IDs. Edit it, then run
  `python scripts/build_music.py` to regenerate the static pages and
  `node tools/build-seaux9-music-data.mjs` (from the workspace root) to update
  the Worker catalog. `scripts/build_music.py --check` fails when stale.
- Pricing rule (owner, 2027-01-01): digital singles **$2.22**, digital albums/EPs
  **$9.99**. Releases out for less than about nine months can use
  pay-what-you-want: set `"pricingMode": "pwyw"` and fill
  `minCents` / `suggestedCents` / `maxCents`.
- Current releases are fixed price: FEELED NOTEZ, VOL. 2 ($9.99, all 12 tracks),
  TANBOU DIGITAL ($9.99, all 5 tracks), DIVINE TIMING ($2.22, single). Release
  pages and JSON-LD carry the DistroKid metadata: label PRML RECORDS, release
  dates (2023-12-15 FEELED, 2021-01-21 TANBOU, 2022-10-27 DIVINE), UPCs
  `019805749045` and `195937982595`, and per-track ISRCs
  (`QZWFM2383904`–`QZWFM2383915`, `QZFYY2146965`–`QZFYY2146969`). FIELD NXTEZ
  remains on `/listen/` and the legacy store until its masters are added.
- Public previews live in `assets/audio/previews/` (committed, about 8 MB). Full
  MP3s live in `.tmp/seaux9-music/full/` locally and in the private
  `seaux9-music` KV namespace (17 masters); they are never committed or served
  publicly. `assets/audio/*.wav` raw masters are gitignored.
- API: `/api/seaux9/music/*` on the existing `seaux9-dashboard` Worker (own
  `seaux9_music` fan cookie and `SEAUX9_MUSIC_KV`). Checkout creates a Stripe
  customer + Checkout Session using a fixed or customer-chooses-price Price.
  A paid Checkout webhook is forwarded from `prml-checkout` to
  `https://seaux9.art/api/seaux9/music/webhook`; the Worker records the
  entitlement and unlocks full tracks and downloads. Stripe is the catalog:
  products carry `website_unlock=music.full`, `release_id`, track count,
  release date, UPC, label and pricing model metadata.
- One-time Stripe setup (T2 owner approval): `node
  tools/create-seaux9-music-stripe.mjs --apply --confirm-live` from the
  workspace root, then rebuild the Worker catalog. When the catalog changes,
  re-sync existing Products with `node
  tools/sync-seaux9-music-stripe.mjs --apply --confirm-live` (updates names,
  descriptions and metadata; creates no new Prices). No secret is stored in this
  repo; keys stay in the gitignored `.secrets/` / `.env`.
- Fan sign-in is passwordless email magic link. On `seaux9.art` use
  `/music/account/`; support is `hello@seaux9.art`. Policy links go to the PRML
  Records privacy and terms pages.

## Forms and the Level 99 NFC invite

All SEAUX9 forms are powered by PRML Records and run on the self-hosted form service at `forms.prmlrecords.com`. The SEAUX9 forms are:

| Form | Public URL |
|---|---|
| 9Squad fan signup | https://forms.prmlrecords.com/form/L4hFRO8K |
| Booking & collaboration | https://forms.prmlrecords.com/form/LMX1doJX |
| Band & music database | https://forms.prmlrecords.com/form/I58S2Qzt |

The fan and booking forms carry hidden fields `source` and `nfc`; the fan form also carries `session`. The private NFC link is:

```text
https://seaux9.art/level99
```

Use `?src=<device-code>` for a specific NFC device, for example `https://seaux9.art/level99?src=nfc-card-01`. The page is unlisted, sets `noindex,nofollow`, and is not in the sitemap or main navigation. It is a static game start page: TAP TO START, a loading screen with a 3D breathing logo, then it navigates to `/level99/form/`, which hosts the full-page 9Squad form in an iframe. The device code is passed into the form, and the start page records a non-personal tap count through `POST /api/seaux9/tap`.

`/level99/form/` generates a random per-visit token, passes it to the form as the hidden `session` field, and polls `GET /api/seaux9/form-status?token=...`. The fan form's HeyForm webhook posts each submission to `/api/seaux9/form-signal/<secret>`; the Worker stores only `{done, donate}` for that token (30-minute TTL) and the wrapper redirects to `/level99/welcome/`. The last form question (`s9_donate`) sets `?donate=1` or `?donate=0`; the welcome page hides the donation section when the visitor declined. If the form is opened directly instead of through the wrapper, the thank-you screen includes a link to the Level 99 page. The welcome page has the socials and the optional donate link. The contact card remains at `/card/`. Do not add the page to the public nav unless the owner wants the invite public.

The owner dashboard is at https://seaux9.art/dashboard. It is served by the separate Cloudflare Worker `seaux9-dashboard` (own KV, cookie, secret and login) and is not part of the PRML admin. See `seaux9-worker/README.md`.

Colored logo variants for email, forms and dark/light grounds are in `assets/img/seaux9-logo-{forest,lime,cream}.png`. The original `seaux9-logo.svg` (currentColor) remains the source mark.

## Publishing content (the automation)

Everything on the site (music, store, events, tiers, press, gallery, journal, socials) renders from `content/site.json`.

```bash
# add a journal post
python scripts/post.py post "Title" "Body text" --tags news,9squad

# add an event
python scripts/post.py event "Show Name" 2026-10-01 --time "8 PM" --venue "Venue" --city "Atlanta, GA" --info "One-liner" --cta RSVP

# hand-edit site.json instead? then just:
python scripts/build.py
```

Flags: `--push` (git add/commit/push → host redeploys) · `--crosspost` (send the same post to every social platform via Postiz, see below).

**PRML booking → site**: confirmed SEAUX9 bookings drop a JSON into `16_CLAUDE_OPS/seaux9-bookings/`, then `python scripts/booking-sync.py --scan` publishes the event (LIVESTREAM badge + stream-ticket link supported). Wired into /prml-booking Step 7.

**Skills**: `/seaux9-site` (site ops) · `/seaux9-reels` (video recycler → 5 posts/day via Postiz).

## Cross-platform posting (TikTok / FB / YouTube / IG / X / …)

**[Postiz](https://github.com/gitroomhq/postiz-app)** — open-source (AGPL-3.0), self-hostable, ~30k GitHub stars, supports 33 platforms incl. TikTok, Facebook, Instagram, YouTube, X, Threads, Bluesky, Reddit, Pinterest, Discord. Has a public API; `scripts/post.py --crosspost` already talks to it (`POSTIZ_URL` + `POSTIZ_API_KEY` env vars).

**Fanbase** (fanbase.app/seaux9): no public developer API as of Jul 2026 — post manually for now. Fanbase is Atlanta-built (Isaac Hayes III); a PRML→Fanbase partnership/API-access ask is the real play. Postiz's provider architecture means Fanbase can be added as a custom provider the day an API exists.

## Deploy (actual)

1. The live site is the `main` branch of `PRMLRECORDS/seaux9-art`; `CNAME` is `seaux9.art`.
2. Work on a feature branch, test at desktop and 390px, then open a PR/diff for owner review.
3. Only after explicit approval, merge/push to `main`; GitHub Pages deploys automatically.
4. Smoke-check the live URL after deploy. Roll back with `git revert` of the approved merge commit (never force-push).
5. `seaux9.art` DNS is on Cloudflare (`jamie`/`sage.ns.cloudflare.com`); the static site still publishes from GitHub Pages. The Worker routes `/dashboard*` and `/api/seaux9*` are separate from GitHub Pages.

The fan signup and booking forms are hosted on the self-hosted form service; submissions live in its admin. The site does not store form submissions itself. The form badge is hidden in the form theme and replaced with “Powered by PRML RECORDS”; no SEAUX9 page mentions HeyForm. For the fan form, the Worker receives only the completion signal (`{done, donate}` keyed by the one-time session token), never the answers. The card page is a direct contact card, not a signup gate. See `04-WEBSITE-OPERATIONS/seaux9-community-growth/` for the earlier audit and consent notes.

## Licenses

Fonts are SIL OFL 1.1 — full texts in `assets/fonts/OFL-WDXL.txt` and `assets/fonts/OFL-Kalam.txt`.
