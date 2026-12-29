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
join/index.html         clear free-fan-community page; links to the live Tally signup
band/index.html         SEAUX 9 & THE DIVINE SOUND roles + interest form (opens email app)
forms/index.html        hub for all live forms and booking
card/index.html         direct contact card; no marketing gate
```

## Money (all LIVE Stripe, created 2026-07-25)

- **Store**: music/merch payment links (CDs $17.99–$22.22, vinyl $100, digital $9–$22.22, shirt $36 w/ size dropdown, posters $15); **new green sticker 3-pack $3.69** via `https://buy.stripe.com/5kQbJ2dTf8JE7zg6QG1ZS1s` — physical items collect US shipping + phone
- **Donations**: custom-amount link `https://donate.stripe.com/3cIdRa3eBaRMdXEdf41ZS1k`
- **9SQUAD Inner Circle**: $9.99/mo subscription `https://buy.stripe.com/dRm6oIeXj3pkbPwdf41ZS1l`
- **Mailing list**: /join/ explains the free 9Squad and opens Tally `https://tally.so/r/D4EQbl`.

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
5. DNS for `seaux9.art` is at Namecheap registrar nameservers (`dns1/2.registrar-servers.com`), not the visible Cloudflare zone. Do not assume Cloudflare proxy/cache is active.

The fan signup still uses Tally (the page explains what happens and that no paid plan starts). The band interest page collects no data on this site: it opens the visitor's email app with a prepared message to info@prmlrecords.com. The card page is a direct contact card, not a signup gate. See `04-WEBSITE-OPERATIONS/seaux9-community-growth/` for audit, consent gaps and rollback.

## Licenses

Fonts are SIL OFL 1.1 — full texts in `assets/fonts/OFL-WDXL.txt` and `assets/fonts/OFL-Kalam.txt`.
