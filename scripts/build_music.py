#!/usr/bin/env python3
"""SEAUX9 music storefront generator.

Reads content/music.json (canonical) and writes the checked-in static pages:

    music/index.html                    the record shelf
    music/<slug>/index.html             one focused release sleeve per release
    music/account/index.html            fan account (sign in, owned releases, downloads)
    music/assets/catalog.js             client-safe data projection for music.js

The pages are complete HTML without JavaScript (title, cover, copy, CTAs, track
list) and music.js enhances them with sign-in, listening, checkout and
ownership state. No frameworks, no third-party requests, no runtime build.

Run after ANY edit to content/music.json:

    python scripts/build_music.py

Verify the checked-in output is current without writing:

    python scripts/build_music.py --check
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_FILE = ROOT / "content" / "music.json"
MUSIC_DIR = ROOT / "music"
ASSETS_DIR = MUSIC_DIR / "assets"
CATALOG_JS = ASSETS_DIR / "catalog.js"
CSS_FILE = ASSETS_DIR / "music.css"
JS_FILE = ASSETS_DIR / "music.js"

LOGO_CREAM = "/assets/img/seaux9-logo-cream.png"
FONT_DISPLAY = "/assets/fonts/WDXL-Latin.woff2"
FONT_BODY = "/assets/fonts/Kalam-Regular.woff2"
FAVICON = "/music/assets/favicon.png"

# Legal/support links. The SEAUX9 site checkout has no privacy/terms pages of
# its own; its /band/ page links the PRML Records policies, so the storefront
# does the same. Flip these to root-relative paths if SEAUX9 pages are added.
PRIVACY_URL = "https://prmlrecords.com/privacypolicy.html"
TERMS_URL = "https://prmlrecords.com/termsofservice.html"
SUPPORT_EMAIL = "hello@seaux9.art"

SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
ID_RE = re.compile(r"^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$")

# Hand-drawn stroke set that matches Kalam's hand and the WDXL display weight.
ICONS = {
    "play": '<svg class="ico ico-play" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 5.2v13.6L19.4 12z" fill="currentColor"/></svg>',
    "pause": '<svg class="ico ico-pause" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="7" y="5" width="3.6" height="14" rx="1" fill="currentColor"/><rect x="13.4" y="5" width="3.6" height="14" rx="1" fill="currentColor"/></svg>',
    "prev": '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="6" y="5" width="2.4" height="14" rx="1" fill="currentColor"/><path d="M19 5.6v12.8L9.4 12z" fill="currentColor"/></svg>',
    "next": '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="15.6" y="5" width="2.4" height="14" rx="1" fill="currentColor"/><path d="M5 5.6v12.8L14.6 12z" fill="currentColor"/></svg>',
    "close": '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/></svg>',
    "lock": '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="5" y="10.6" width="14" height="9.6" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8.4 10.6V7.9a3.6 3.6 0 017.2 0v2.7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    "download": '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 4v11m0 0l-4.2-4.2M12 15l4.2-4.2M5 19.4h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    "check": '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12.6l4.4 4.4L19 6.7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
}


# ── formatting helpers ──────────────────────────────────────────────────────
def esc(value) -> str:
    return html.escape("" if value is None else str(value), quote=True)


def fmt_duration(seconds) -> str:
    seconds = int(seconds or 0)
    minutes, sec = divmod(seconds, 60)
    hours, minutes = divmod(minutes, 60)
    if hours:
        return f"{hours}:{minutes:02d}:{sec:02d}"
    return f"{minutes}:{sec:02d}"


def fmt_date(value) -> str:
    """'2023-12-15' -> 'December 15, 2023' (empty string when absent)."""
    if not value:
        return ""
    try:
        parsed = datetime.date.fromisoformat(str(value))
    except ValueError:
        return str(value)
    return f"{parsed.strftime('%B')} {parsed.day}, {parsed.year}"


def sha10(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8")).hexdigest()[:10]


_ONES = (
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight",
    "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen",
    "sixteen", "seventeen", "eighteen", "nineteen",
)
_TENS = {2: "twenty", 3: "thirty", 4: "forty", 5: "fifty", 6: "sixty", 7: "seventy", 8: "eighty", 9: "ninety"}


def number_word(n: int) -> str:
    """Small countable numbers as words (visible track counts avoid the
    display face's 7/1 ambiguity at small sizes). Falls back to digits."""
    n = int(n)
    if 0 <= n < 20:
        return _ONES[n]
    if 20 <= n < 100:
        tens, ones = divmod(n, 10)
        return _TENS[tens] + ("" if ones == 0 else "-" + _ONES[ones])
    return str(n)


def wordify_track_counts(text: str) -> str:
    """Turn '7 tracks' / '1 track' into 'seven tracks' / 'one track' in visible
    copy. Idempotent: already-worded copy is left unchanged."""
    def repl(match: re.Match) -> str:
        n = int(match.group(1))
        return f"{number_word(n)} {'track' if n == 1 else 'tracks'}"

    return re.sub(r"\b(\d+)\s+(?:tracks?)\b", repl, str(text), flags=re.IGNORECASE)


def ico(name: str) -> str:
    return ICONS[name]


def owned_chip(release_id: str | None = None, *, chip_id: str | None = None) -> str:
    id_attr = f' id="{esc(chip_id)}"' if chip_id else ""
    target = "" if chip_id else f' data-owned-for="{esc(release_id)}"'
    return (
        f'<span class="owned-chip"{id_attr}{target} hidden>{ICONS["check"]}'
        f'<span>Owned</span></span>'
    )


def action_status(status_id: str, css_class: str = "status") -> str:
    return (
        f'<p class="{css_class}" id="{esc(status_id)}" role="status" hidden>'
        f'<span data-status-text></span> '
        f'<button class="link-btn" type="button" data-status-action hidden></button></p>'
    )


# ── data loading + validation ───────────────────────────────────────────────
def load_data() -> tuple[dict, list[str], list[str]]:
    warnings: list[str] = []
    errors: list[str] = []

    if not DATA_FILE.exists():
        raise SystemExit(f"DATA ERROR: missing {DATA_FILE}")
    try:
        data = json.loads(DATA_FILE.read_text(encoding="utf-8-sig"))
    except json.JSONDecodeError as exc:
        raise SystemExit(f"DATA ERROR: {DATA_FILE} is not valid JSON: {exc}")

    if not isinstance(data.get("releases"), list) or not data["releases"]:
        errors.append("releases[] is missing or empty")

    for key in ("prompt", "promptNote", "purchaseNote", "deliveryNote", "checkoutNote"):
        if not isinstance(data.get(key), str) or not data[key].strip():
            errors.append(f"top-level {key!r} is missing")

    artist = data.get("artist") or {}
    if not artist.get("name"):
        errors.append("artist.name is missing")
    for key in ("logo", "logoLime", "logoForest"):
        p = artist.get(key)
        if p and not (ROOT / p.lstrip("/")).exists():
            errors.append(f"artist.{key} file is missing: {p}")

    seen_ids: set[str] = set()
    seen_slugs: set[str] = set()
    policy = data.get("pricingPolicy") or {}
    policy_album = policy.get("digitalAlbumCents")
    policy_single = policy.get("digitalSingleCents")

    for raw in data.get("releases", []):
        rid = raw.get("id", "?")
        label = raw.get("title") or rid

        for key in (
            "id", "slug", "title", "artist", "type", "typeLabel", "year",
            "editionNote", "story", "shortStory", "cover", "coverAlt",
            "priceLabel", "priceNote", "pricingMode", "tracks",
        ):
            if raw.get(key) in (None, ""):
                errors.append(f"{label}: missing {key!r}")

        if not ID_RE.match(str(raw.get("id", ""))):
            errors.append(f"{label}: id {raw.get('id')!r} is not a simple slug")
        if not SLUG_RE.match(str(raw.get("slug", ""))):
            errors.append(f"{label}: slug {raw.get('slug')!r} is not URL-safe")
        if rid in seen_ids:
            errors.append(f"{label}: duplicate id {rid!r}")
        if raw.get("slug") in seen_slugs:
            errors.append(f"{label}: duplicate slug {raw.get('slug')!r}")
        seen_ids.add(rid)
        seen_slugs.add(raw.get("slug"))

        tracks = raw.get("tracks") or []
        if raw.get("trackCount") != len(tracks):
            errors.append(
                f"{label}: trackCount={raw.get('trackCount')} but tracks has {len(tracks)} entries"
            )
        duration_sum = sum(int(t.get("durationSec") or 0) for t in tracks)
        if raw.get("durationSec") != duration_sum:
            errors.append(
                f"{label}: durationSec={raw.get('durationSec')} but tracks sum to {duration_sum}"
            )

        mode = raw.get("pricingMode")
        if mode not in ("fixed", "pwyw"):
            errors.append(f"{label}: pricingMode must be 'fixed' or 'pwyw', got {mode!r}")
        elif mode == "fixed":
            cents = raw.get("priceCents")
            if not isinstance(cents, int) or cents <= 0:
                errors.append(f"{label}: fixed pricing needs a positive integer priceCents")
            else:
                expected = f"${cents / 100:.2f}"
                if raw.get("priceLabel") != expected:
                    warnings.append(
                        f"{label}: priceLabel {raw.get('priceLabel')!r} does not match "
                        f"priceCents {cents} (expected {expected!r})"
                    )
                policy_target = policy_single if raw.get("type") == "Single" else policy_album
                if isinstance(policy_target, int) and cents != policy_target:
                    warnings.append(
                        f"{label}: fixed priceCents {cents} differs from pricingPolicy "
                        f"({policy_target}) for {raw.get('type')}"
                    )
        else:  # pwyw
            for key in ("minCents", "suggestedCents", "maxCents"):
                if not isinstance(raw.get(key), int) or raw[key] <= 0:
                    errors.append(f"{label}: pwyw pricing needs positive integer {key}")
            if all(isinstance(raw.get(k), int) for k in ("minCents", "suggestedCents", "maxCents")):
                if not raw["minCents"] <= raw["suggestedCents"] <= raw["maxCents"]:
                    errors.append(f"{label}: pwyw min/suggested/max are not ascending")
            if raw.get("priceLabel") and not str(raw["priceLabel"]).startswith("From "):
                warnings.append(
                    f"{label}: pwyw priceLabel {raw.get('priceLabel')!r} does not start with 'From '"
                )

        cover = raw.get("cover") or ""
        if cover and not (ROOT / cover.lstrip("/")).exists():
            errors.append(f"{label}: cover file not found: {cover}")
        if raw.get("features", None) is not None:
            warnings.append(f"{label}: unexpected 'features' field is ignored")

        unlock = raw.get("websiteUnlock")
        stripe_unlock = (data.get("stripe") or {}).get("websiteUnlock")
        if unlock and stripe_unlock and unlock != stripe_unlock:
            warnings.append(
                f"{label}: websiteUnlock {unlock!r} differs from stripe.websiteUnlock {stripe_unlock!r}"
            )

        track_ids: set[str] = set()
        for t in tracks:
            tid = t.get("id", "?")
            for key in ("id", "title", "durationSec", "filename", "preview"):
                if t.get(key) in (None, ""):
                    errors.append(f"{label} / track {tid}: missing {key!r}")
            if tid in track_ids:
                errors.append(f"{label}: duplicate track id {tid!r}")
            track_ids.add(tid)
            if not isinstance(t.get("durationSec"), int) or t["durationSec"] <= 0:
                errors.append(f"{label} / track {tid}: durationSec must be a positive integer")
            preview = t.get("preview") or ""
            if preview and not (ROOT / preview.lstrip("/")).exists():
                errors.append(f"{label} / track {tid}: preview file not found: {preview}")

        if raw.get("slug") == "divine-timing":
            for t in tracks:
                if t.get("preview", "").startswith("/assets/audio/previews/feeled-notez-vol-2/"):
                    warnings.append(
                        "divine-timing track "
                        f"{t.get('id')!r} reuses the FEELED NOTEZ, VOL. 2 preview "
                        f"({t.get('preview')}); confirm this shared 30s clip is intentional"
                    )

    for path, why in (
        (CSS_FILE, "music.css"),
        (JS_FILE, "music.js"),
        (ROOT / LOGO_CREAM.lstrip("/"), "logo"),
        (ROOT / FONT_DISPLAY.lstrip("/"), "display font"),
        (ROOT / FONT_BODY.lstrip("/"), "body font"),
    ):
        if not path.exists():
            errors.append(f"{why} file is missing: {path}")

    if not any(r.get("featured") for r in data.get("releases", [])):
        warnings.append("no release is marked featured; the first release is featured")

    return data, warnings, errors


def enrich(data: dict) -> tuple[list[dict], dict, list[dict]]:
    site_url = str(data.get("siteUrl") or "https://seaux9.art").rstrip("/")
    artist = data.get("artist") or {}
    releases: list[dict] = []

    for raw in data["releases"]:
        tracks = []
        for i, t in enumerate(raw["tracks"], 1):
            tracks.append(
                {
                    "id": t["id"],
                    "title": t["title"],
                    "durationSec": int(t["durationSec"]),
                    "durationLabel": fmt_duration(t["durationSec"]),
                    "indexLabel": f"{i:02d}",
                    "filename": t.get("filename", ""),
                    "preview": t["preview"],
                    "isrc": t.get("isrc", ""),
                }
            )
        n = len(tracks)
        mode = raw["pricingMode"]
        count_word = number_word(n)
        price_note = wordify_track_counts(raw["priceNote"])
        r = {
            **raw,
            "artistName": raw.get("artist") or artist.get("name", "SEAUX9"),
            "tracks": tracks,
            # Visible counts are words (ONE TRACK / SEVEN TRACKS); numeric
            # trackCount stays in JSON-LD and the client payload.
            "trackCountLabel": f"{count_word.upper()} TRACK" if n == 1 else f"{count_word.upper()} TRACKS",
            "trackCountLower": f"{count_word} track" if n == 1 else f"{count_word} tracks",
            "priceNote": price_note,
            "editionNote": wordify_track_counts(raw["editionNote"]),
            "story": wordify_track_counts(raw["story"]),
            "shortStory": wordify_track_counts(raw["shortStory"]),
            "coverAlt": wordify_track_counts(raw["coverAlt"]),
            "url": f"/music/{raw['slug']}/",
            "urlAbs": f"{site_url}/music/{raw['slug']}/",
            "coverAbs": site_url + raw["cover"],
            "priceLabel": raw["priceLabel"],
            # Per-release copy overrides win over the site-wide note when present.
            "promptNote": raw.get("promptNote") or data.get("promptNote", ""),
            "purchaseNote": raw.get("purchaseNote") or data.get("purchaseNote", ""),
            "ctaBuy": (
                f"Buy \u2014 {raw['priceLabel']}" if mode == "fixed" else "Pay what you want"
            ),
        }
        releases.append(r)

    featured_list = [r for r in releases if r.get("featured")]
    featured = featured_list[0] if featured_list else releases[0]
    others = [r for r in releases if r is not featured]
    return releases, featured, others


# ── shared layout blocks ────────────────────────────────────────────────────
def build_head(
    *,
    title: str,
    description: str,
    path: str,
    site_url: str,
    assets: dict,
    image: str | None = None,
    image_alt: str = "",
    og_type: str = "website",
    robots: str | None = None,
    preload_cover: str | None = None,
    jsonld: str | None = None,
) -> str:
    canonical = site_url + path
    lines = [
        '<meta charset="UTF-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1.0">',
        f"<title>{esc(title)}</title>",
        f'<meta name="description" content="{esc(description)}">',
        f'<link rel="canonical" href="{esc(canonical)}">',
        '<meta name="theme-color" content="#1E2F23">',
        '<meta name="color-scheme" content="dark">',
        f'<link rel="icon" type="image/png" href="{esc(FAVICON)}">',
        f'<link rel="preload" href="{esc(FONT_DISPLAY)}" as="font" type="font/woff2" crossorigin>',
        f'<link rel="preload" href="{esc(FONT_BODY)}" as="font" type="font/woff2" crossorigin>',
    ]
    if preload_cover:
        lines.append(
            f'<link rel="preload" as="image" href="{esc(preload_cover)}" fetchpriority="high">'
        )
    if robots:
        lines.append(f'<meta name="robots" content="{esc(robots)}">')
    lines += [
        f'<meta property="og:site_name" content="SEAUX9">',
        f'<meta property="og:type" content="{esc(og_type)}">',
        f'<meta property="og:title" content="{esc(title)}">',
        f'<meta property="og:description" content="{esc(description)}">',
        f'<meta property="og:url" content="{esc(canonical)}">',
    ]
    if image:
        lines += [
            f'<meta property="og:image" content="{esc(image)}">',
            f'<meta property="og:image:alt" content="{esc(image_alt)}">',
            '<meta name="twitter:card" content="summary_large_image">',
        ]
    else:
        lines.append('<meta name="twitter:card" content="summary">')
    lines += [
        f'<meta name="twitter:title" content="{esc(title)}">',
        f'<meta name="twitter:description" content="{esc(description)}">',
        f'<link rel="stylesheet" href="/music/assets/music.css?v={assets["css"]}">',
    ]
    if jsonld:
        lines.append(f'<script type="application/ld+json">{jsonld}</script>')
    return "\n".join(lines)


def site_header(current: str) -> str:
    def link(href: str, label: str, key: str) -> str:
        attrs = ' aria-current="page"' if current == key else ""
        return f'<a href="{href}"{attrs}>{esc(label)}</a>'

    return f'''<header class="site-head">
  <div class="wrap site-head__in">
    <a class="brand" href="/" aria-label="SEAUX9 home">
      <img class="brand__mark" src="{LOGO_CREAM}" alt="" width="64" height="63" decoding="async">
      <span class="brand__word">SEAUX9</span>
    </a>
    <nav class="site-nav" aria-label="Music">
      {link("/music/", "Catalog", "catalog")}
      {link("/music/account/", "Account", "account")}
    </nav>
  </div>
</header>'''


def site_footer(year: str) -> str:
    return f'''<footer class="site-foot">
  <div class="wrap site-foot__in">
    <div class="site-foot__brand">
      <img src="{LOGO_CREAM}" alt="" width="64" height="63" loading="lazy" decoding="async">
      <p>
        <span class="site-foot__name">SEAUX9</span>
        <span class="site-foot__by">A PRML RECORDS artist</span>
      </p>
    </div>
    <nav class="site-foot__nav" aria-label="Footer">
      <a href="/music/">Catalog</a>
      <a href="/music/account/">Account</a>
      <a href="{PRIVACY_URL}" target="_blank" rel="noopener">Privacy</a>
      <a href="{TERMS_URL}" target="_blank" rel="noopener">Terms</a>
      <a href="mailto:{SUPPORT_EMAIL}">Support</a>
      <a href="/">seaux9.art</a>
    </nav>
    <p class="site-foot__legal">&copy; {esc(year)} SEAUX9 &middot; Direct from the artist</p>
  </div>
</footer>'''


def sleeve_markup(
    r: dict,
    *,
    tag: str = "button",
    attrs: str = "",
    img_extra: str = "",
    owned: bool = False,
    static: bool = False,
) -> str:
    cls = "sleeve" + (" sleeve--static" if static else "")
    if owned:
        cls += " is-owned"
    cover_alt = "" if attrs and 'aria-label=' in attrs and static else r["coverAlt"]
    art = (
        f'<img class="sleeve__art" src="{esc(r["cover"])}" alt="{esc(cover_alt)}" '
        f'width="600" height="600" decoding="async"{(" " + img_extra) if img_extra else ""}>'
    )
    inner = (
        '<span class="sleeve__wrap">'
        f"{art}"
        '<span class="sleeve__plastic" aria-hidden="true"></span>'
        '<span class="sleeve__crimp" aria-hidden="true"></span>'
        '<span class="sleeve__seal" aria-hidden="true">SEALED</span>'
        "</span>"
    )
    if tag == "button":
        return (
            f'<button class="{cls}" type="button" data-release-id="{esc(r["id"])}" '
            f'{attrs}>{inner}</button>'
        )
    if tag == "a":
        return (
            f'<a class="{cls}" href="{esc(r["url"])}" data-release-id="{esc(r["id"])}" '
            f'{attrs}>{inner}</a>'
        )
    return f'<div class="{cls}" data-release-id="{esc(r["id"])}" {attrs}>{inner}</div>'


def signin_form(prefix: str) -> str:
    return f'''<form class="signin-form" data-signin-form>
  <div class="field">
    <label class="field__label" for="{prefix}-email">Email</label>
    <input class="field__input" id="{prefix}-email" name="email" type="email" autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false" required placeholder="you@example.com" aria-describedby="{prefix}-email-help">
    <p class="field__help" id="{prefix}-email-help">We only use this address to send your sign-in link and match your purchases.</p>
  </div>
  <button class="btn btn--primary btn--block" type="submit" data-signin-submit>Email me a sign-in link</button>
  <p class="status" data-signin-status role="status" aria-live="polite" hidden></p>
  <p class="dev-link" data-signin-dev hidden></p>
</form>'''


def signin_dialog() -> str:
    return f'''<dialog class="modal modal--signin" id="signin-dialog" aria-labelledby="signin-title" aria-describedby="signin-lede">
  <div class="modal__panel">
    <div class="modal__top">
      <button class="icon-btn" type="button" data-close aria-label="Close sign-in">{ico("close")}</button>
    </div>
    <p class="modal__kicker">SEAUX9 ACCOUNT</p>
    <h2 class="modal__heading" id="signin-title">SIGN IN TO OWN THE MUSIC</h2>
    <p class="modal__lede" id="signin-lede">Use the email you use at checkout. We send a one-time sign-in link &mdash; no password to remember.</p>
    {signin_form("signin")}
    <p class="modal__brand"><img src="{LOGO_CREAM}" alt="" width="64" height="63" loading="lazy" decoding="async"><span>SEAUX9 <span class="brand-sep" aria-hidden="true">&middot;</span> A PRML RECORDS artist</span></p>
  </div>
</dialog>'''


def scripts(assets: dict) -> str:
    return (
        f'<script src="/music/assets/catalog.js?v={assets["catalog"]}" defer></script>\n'
        f'<script src="/music/assets/music.js?v={assets["js"]}" defer></script>'
    )


# ── catalog page ────────────────────────────────────────────────────────────
def catalog_page(data: dict, releases: list[dict], featured: dict, others: list[dict], assets: dict, year: str) -> str:
    site_url = str(data.get("siteUrl") or "https://seaux9.art").rstrip("/")
    titles = ", ".join(r["title"] for r in releases)
    description = (
        f"The SEAUX9 record shelf: {titles}. Preview the 30-second clips, then buy "
        f"the digital release and keep the full tracks and MP3 downloads."
    )
    head = build_head(
        title="SEAUX9 Music \u2014 Direct editions",
        description=description,
        path="/music/",
        site_url=site_url,
        assets=assets,
        image=featured["coverAbs"],
        image_alt=featured["coverAlt"],
        preload_cover=featured["cover"],
    )

    shelf_items = "\n".join(
        f'''      <li class="shelf-item">
        <div class="sleeve-stage shelf-stage">
          <span class="sleeve-stage__spot" aria-hidden="true"></span>
          {sleeve_markup(r, tag="a", attrs=f'aria-label="Open the sealed {esc(r["title"])} release page"', img_extra='loading="lazy"')}
        </div>
        <div class="shelf-item__info">
          <p class="meta-line"><span>{esc(r["typeLabel"])}</span><span class="dot" aria-hidden="true">&middot;</span><span class="meta-year">{esc(r["year"])}</span></p>
          <h3 class="shelf-item__title"><a href="{esc(r["url"])}">{esc(r["title"])}</a></h3>
          <p class="shelf-item__story">{esc(r["shortStory"])}</p>
          <p class="shelf-facts">
            <span class="shelf-facts__tracks">{esc(r["trackCountLabel"])}</span>
            <span class="dot" aria-hidden="true">&middot;</span>
            <span class="shelf-facts__price">{esc(r["priceLabel"])}</span>
            {owned_chip(r["id"])}
          </p>
        </div>
      </li>'''
        for r in others
    )

    shelf_section = ""
    if others:
        shelf_section = f'''<section class="catalog-shelf" aria-labelledby="shelf-title">
    <div class="catalog-shelf__head">
      <h2 class="section-title" id="shelf-title">ALSO ON THE SHELF</h2>
      <p class="catalog-shelf__note">More direct editions. Same deal: preview first, own it in your account.</p>
    </div>
    <ol class="shelf-grid">
{shelf_items}
    </ol>
  </section>'''

    body = f'''<!DOCTYPE html>
<html lang="en">
<head>
{head}
</head>
<body data-page="catalog">
<a class="skip-link" href="#main">Skip to content</a>
{site_header("catalog")}
<main id="main" class="catalog">
  <div class="wrap">
    <section class="catalog-intro" aria-labelledby="catalog-title">
      <p class="meta-line">SEAUX9 <span class="dot" aria-hidden="true">&middot;</span> DIRECT EDITIONS</p>
      <h1 class="catalog-title" id="catalog-title">THE <span class="accent">SHELF</span></h1>
      <p class="catalog-lede">Direct-from-the-artist releases. Preview the 30-second clips, then own the full masters in your account.</p>
      <p class="catalog-signin" id="catalog-signin-guest">Already bought a release? <a class="inline-link" href="/music/account/">Sign in to your account</a></p>
      <p class="catalog-signin" id="catalog-signin-member" hidden>Signed in as <span class="catalog-email" id="catalog-email"></span>. <a class="inline-link" href="/music/account/">Open your account</a></p>
    </section>
    <p class="status" id="page-notice" role="status" hidden></p>
    <section class="catalog-featured" aria-labelledby="featured-title">
      <div class="sleeve-stage featured-stage">
        <span class="sleeve-stage__spot" aria-hidden="true"></span>
        {sleeve_markup(featured, tag="a", attrs=f'aria-label="Open the sealed {esc(featured["title"])} release page"', img_extra='loading="eager" fetchpriority="high"')}
      </div>
      <div class="featured-info">
        <p class="meta-line"><span>FEATURED RELEASE</span><span class="dot" aria-hidden="true">&middot;</span><span>{esc(featured["typeLabel"])}</span><span class="dot" aria-hidden="true">&middot;</span><span class="meta-year">{esc(featured["year"])}</span></p>
        <h2 class="featured-title" id="featured-title"><a href="{esc(featured["url"])}">{esc(featured["title"])}</a></h2>
        <p class="release-artist">{esc(featured["artistName"])}</p>
        <p class="release-story featured-story">{esc(featured["story"])}</p>
        <p class="release-price">
          <span class="release-price__label">{esc(featured["priceLabel"])}</span>
          <span class="release-price__note">{esc(featured["priceNote"])}</span>
          {owned_chip(featured["id"])}
        </p>
        <div class="release-actions">
          <a class="btn btn--primary" href="{esc(featured["url"])}">Open the sleeve</a>
          <a class="btn btn--ghost" href="{esc(featured["url"])}?listen=1">Preview the tracks</a>
        </div>
      </div>
    </section>
    {shelf_section}
    <p class="catalog-footnote">{esc(data.get("deliveryNote", ""))}</p>
  </div>
</main>
{site_footer(year)}
{signin_dialog()}
{scripts(assets)}
</body>
</html>
'''
    return body


# ── release page ────────────────────────────────────────────────────────────
def release_jsonld(r: dict) -> str:
    def iso(sec: int) -> str:
        return f"PT{sec // 60}M{sec % 60}S"

    obj = {
        "@context": "https://schema.org",
        "@type": "MusicAlbum",
        "name": r["title"],
        "byArtist": {"@type": "MusicGroup", "name": r["artistName"]},
        "datePublished": r.get("releaseDate") or r["year"],
        "albumReleaseType": "SingleRelease" if r.get("type") == "Single" else "AlbumRelease",
        "recordLabel": {"@type": "Organization", "name": r.get("label") or "PRML RECORDS"},
        "numTracks": len(r["tracks"]),
        "image": r["coverAbs"],
        "url": r["urlAbs"],
        "track": [
            {
                "@type": "MusicRecording",
                "name": t["title"],
                "duration": iso(t["durationSec"]),
                **({"isrcCode": t["isrc"]} if t.get("isrc") else {}),
            }
            for t in r["tracks"]
        ],
    }
    if r.get("upc"):
        obj["gtin12"] = r["upc"]
    return json.dumps(obj, ensure_ascii=False, indent=1).replace("</", "<\\/")


def release_page(r: dict, data: dict, assets: dict, year: str) -> str:
    site_url = str(data.get("siteUrl") or "https://seaux9.art").rstrip("/")
    description = (
        f"{r['shortStory']} Preview the 30-second clips, then buy the digital "
        f"{r['type'].lower()} for {r['priceLabel']} and keep the full masters in your account."
    )
    head = build_head(
        title=f"{r['title']} \u2014 SEAUX9",
        description=description,
        path=r["url"],
        site_url=site_url,
        assets=assets,
        image=r["coverAbs"],
        image_alt=r["coverAlt"],
        og_type="music.album",
        preload_cover=r["cover"],
        jsonld=release_jsonld(r),
    )

    back_rows = "\n".join(
        f'''        <li class="backrow">
          <span class="backrow__num" aria-hidden="true">{esc(t["indexLabel"])}</span>
          <span class="backrow__body">
            <span class="backrow__title">{esc(t["title"])}</span>
            <span class="backrow__meta" data-page-track-tag>30s preview</span>
          </span>
          <span class="backrow__time">{esc(t["durationLabel"])}</span>
        </li>'''
        for t in r["tracks"]
    )

    track_rows = "\n".join(
        f'''        <li class="track" data-track-id="{esc(t["id"])}">
          <button class="icon-btn track__play" type="button" data-track-play data-playing="false" aria-label="Play {esc(t["title"])}, 30-second preview">{ico("play")}{ico("pause")}</button>
          <span class="track__num" aria-hidden="true">{esc(t["indexLabel"])}</span>
          <span class="track__body">
            <span class="track__title">{esc(t["title"])}</span>
            <span class="track__meta">
              <span class="track__state" data-track-state hidden></span>
              <span class="track__lock" data-track-lock>{ico("lock")}<span>30s preview &middot; full track locked</span></span>
              <span class="track__full" data-track-full hidden>Full track &middot; MP3</span>
            </span>
          </span>
          <span class="track__time">{esc(t["durationLabel"])}</span>
          <a class="icon-btn track__dl" data-track-download hidden aria-label="Download {esc(t["title"])} (MP3)" title="Download MP3">{ico("download")}</a>
        </li>'''
        for t in r["tracks"]
    )

    release_meta_parts = []
    if r.get("label"):
        release_meta_parts.append(esc(r["label"]))
    release_date_label = fmt_date(r.get("releaseDate"))
    upload_date_label = fmt_date(r.get("uploadDate"))
    if release_date_label:
        release_meta_parts.append(f"Released {esc(release_date_label)}")
    if r.get("upc"):
        release_meta_parts.append(f"UPC {esc(r['upc'])}")
    release_meta = " &middot; ".join(release_meta_parts)

    catalog_meta_rows = []
    for label_text, value in (
        ("Label", r.get("label")),
        ("Released", release_date_label),
        ("Uploaded", upload_date_label),
        ("UPC", r.get("upc")),
    ):
        if value:
            catalog_meta_rows.append(
                f"<div><dt>{esc(label_text)}</dt><dd>{esc(value)}</dd></div>"
            )
    isrc_rows = "\n".join(
        f'<li><span>{esc(t["indexLabel"])} &middot; {esc(t["title"])}</span><code>{esc(t["isrc"])}</code></li>'
        for t in r["tracks"]
        if t.get("isrc")
    )
    catalog_details = ""
    if catalog_meta_rows or isrc_rows:
        catalog_details = (
            '<details class="release-catalog">\n'
            '  <summary>Catalog data</summary>\n'
            f'  <dl class="catalog-data">{"".join(catalog_meta_rows)}</dl>\n'
            + (f'  <ul class="catalog-isrcs">{isrc_rows}</ul>\n' if isrc_rows else "")
            + "</details>"
        )

    body = f'''<!DOCTYPE html>
<html lang="en">
<head>
{head}
</head>
<body data-page="release" data-release-id="{esc(r["id"])}">
<a class="skip-link" href="#main">Skip to content</a>
{site_header("release")}
<main id="main" class="release">
  <div class="wrap">
    <section class="release-hero" aria-labelledby="release-title">
      <div class="sleeve-stage release-stage">
        <span class="sleeve-stage__spot" aria-hidden="true"></span>
        {sleeve_markup(r, tag="button", attrs=f'id="cover-button" aria-haspopup="dialog" aria-controls="cover-dialog" aria-label="Open the sealed {esc(r["title"])} cover"', img_extra='loading="eager" fetchpriority="high"')}
        <p class="release-stage__hint">Tap the sleeve to open it</p>
      </div>
      <div class="release-info">
        <p class="meta-line"><span>{esc(r["typeLabel"])}</span><span class="dot" aria-hidden="true">&middot;</span><span class="meta-year">{esc(r["year"])}</span></p>
        <h1 class="release-title" id="release-title">{esc(r["title"])}</h1>
        <p class="release-artist">{esc(r["artistName"])}</p>
        <p class="release-count"><span class="release-count__n">{esc(r["trackCountLabel"])}</span><span class="dot" aria-hidden="true">&middot;</span><span class="release-count__note">{esc(r["editionNote"])}</span></p>
        <p class="release-story">{esc(r["story"])}</p>
        <p class="release-price">
          <span class="release-price__label">{esc(r["priceLabel"])}</span>
          <span class="release-price__note">{esc(r["priceNote"])}</span>
          {owned_chip(chip_id="owned-chip")}
        </p>
        <div class="release-actions">
          <button class="btn btn--primary" id="buy-button" type="button">Sign in to buy</button>
          <button class="btn btn--ghost" id="preview-button" type="button" aria-haspopup="dialog" aria-controls="listen-dialog">Preview</button>
        </div>
        {action_status("purchase-status")}
      </div>
    </section>

    <section class="release-back" aria-labelledby="back-title">
      <div class="release-back__head">
        <h2 class="section-title" id="back-title">BACK OF THE SLEEVE</h2>
        <p class="section-note">Full-length durations below. Previews play 30 seconds; owned releases play in full.</p>
      </div>
      <ol class="backlist">
{back_rows}
      </ol>
    </section>

    <section class="release-notes" aria-labelledby="notes-title">
      <div class="release-notes__head">
        <h2 class="section-title" id="notes-title">THE WRAP COMES OFF</h2>
        <p class="section-note">{esc(r["promptNote"])}</p>
      </div>
      <dl class="notes">
        <div class="notes__row">
          <dt>Price</dt>
          <dd>{esc(r["priceLabel"])} &mdash; {esc(r["priceNote"])}. {esc(r["purchaseNote"])}</dd>
        </div>
        {f'<div class="notes__row"><dt>Release</dt><dd>{release_meta}</dd></div>' if release_meta else ''}
        <div class="notes__row">
          <dt>Yours to keep</dt>
          <dd>{esc(data.get("deliveryNote", ""))}</dd>
        </div>
        <div class="notes__row">
          <dt>Checkout</dt>
          <dd>{esc(data.get("checkoutNote", ""))}</dd>
        </div>
      </dl>
      {catalog_details}
    </section>
  </div>
</main>
{site_footer(year)}

<dialog class="modal modal--cover" id="cover-dialog" aria-labelledby="cover-prompt" aria-describedby="cover-note">
  <div class="modal__panel modal__panel--cover">
    <div class="modal__top">
      <button class="icon-btn" type="button" data-close aria-label="Close cover view">{ico("close")}</button>
    </div>
    <div class="cover-dialog__art">
      {sleeve_markup(r, tag="div", static=True, img_extra='loading="lazy"')}
    </div>
    <h2 class="modal__prompt" id="cover-prompt">{esc(data.get("prompt", "Would you like to listen?"))}</h2>
    <p class="cover-dialog__meta">
      <span class="cover-dialog__title">{esc(r["title"])}</span>
      <span class="cover-dialog__by">{esc(r["artistName"])}</span>
      <span class="cover-dialog__count">{esc(r["trackCountLabel"])}</span>
    </p>
    <p class="modal__lede" id="cover-note" data-cover-note>{esc(r["promptNote"])}</p>
    <div class="modal__actions">
      <button class="btn btn--primary" id="cover-preview" type="button">Preview the tracks</button>
      <button class="btn btn--ghost" id="cover-buy" type="button">Sign in to buy</button>
    </div>
    {action_status("cover-status", "status modal__status")}
    <p class="modal__brand"><img src="{LOGO_CREAM}" alt="" width="64" height="63" loading="lazy" decoding="async"><span>SEAUX9 <span class="brand-sep" aria-hidden="true">&middot;</span> A PRML RECORDS artist</span></p>
  </div>
</dialog>

<dialog class="modal modal--listen" id="listen-dialog" aria-labelledby="listen-title" aria-describedby="listen-mode">
  <div class="modal__panel modal__panel--listen">
    <header class="listen__head">
      <div class="listen__titles">
        <p class="listen__kicker">TRACKLIST <span class="dot" aria-hidden="true">&middot;</span> <span class="num">{esc(r["trackCountLabel"])}</span></p>
        <h2 class="listen__title" id="listen-title">{esc(r["title"])}</h2>
        <p class="listen__mode" id="listen-mode" data-listen-mode>Previews are 30 seconds. Full tracks unlock after purchase.</p>
      </div>
      <button class="icon-btn listen__close" type="button" data-close aria-label="Close listening room">{ico("close")}</button>
    </header>
    {action_status("listen-status", "status listen__status")}
    <ol class="tracks" id="track-list">
{track_rows}
    </ol>
    <div class="player" role="group" aria-label="Track player">
      <audio id="player-audio" preload="none"></audio>
      <p class="player__now"><span class="player__label">NOW PLAYING</span> <span id="now-title">Choose a track</span></p>
      <div class="player__row">
        <div class="player__controls">
          <button class="icon-btn" id="prev-track" type="button" aria-label="Previous track" disabled>{ico("prev")}</button>
          <button class="icon-btn icon-btn--fill" id="play-toggle" type="button" data-playing="false" aria-label="Play">{ico("play")}{ico("pause")}</button>
          <button class="icon-btn" id="next-track" type="button" aria-label="Next track" disabled>{ico("next")}</button>
        </div>
        <div class="player__timeline">
          <input class="seek" id="seek" type="range" min="0" max="100" step="0.1" value="0" aria-label="Seek within track" aria-valuetext="0:00" disabled>
          <p class="player__clock"><span id="time-current">0:00</span><span aria-hidden="true"> / </span><span id="time-total">0:00</span></p>
        </div>
      </div>
    </div>
  </div>
</dialog>

{signin_dialog()}
{scripts(assets)}
</body>
</html>
'''
    return body


# ── account page ────────────────────────────────────────────────────────────
def account_page(data: dict, assets: dict, year: str) -> str:
    site_url = str(data.get("siteUrl") or "https://seaux9.art").rstrip("/")
    description = (
        "Sign in to your SEAUX9 music account to stream your owned releases and "
        "download the MP3 masters."
    )
    head = build_head(
        title="Your account \u2014 SEAUX9 Music",
        description=description,
        path="/music/account/",
        site_url=site_url,
        assets=assets,
        image=site_url + LOGO_CREAM,
        image_alt="SEAUX9 logo",
        robots="noindex,nofollow",
    )
    body = f'''<!DOCTYPE html>
<html lang="en">
<head>
{head}
</head>
<body data-page="account">
<a class="skip-link" href="#main">Skip to content</a>
{site_header("account")}
<main id="main" class="account">
  <div class="wrap account-wrap">
    <header class="account-intro">
      <p class="meta-line">SEAUX9 <span class="dot" aria-hidden="true">&middot;</span> FAN ACCOUNT</p>
      <h1 class="page-title">YOUR ACCOUNT</h1>
      <p class="page-lede">Sign in with the email you use at checkout. We send a one-time link &mdash; no password to remember. Your owned releases, full tracks and MP3 downloads live here.</p>
    </header>
    {action_status("account-notice")}
    <p class="status account-loading" id="account-loading" role="status">Checking your account&hellip;</p>
    <section class="account-panel" id="account-guest" aria-labelledby="account-signin-title" hidden>
      <h2 class="section-title" id="account-signin-title">SIGN IN</h2>
      <p class="account-help">New to the shelf? <a class="inline-link" href="/music/">Preview the catalog</a> first. You only pay on a release page.</p>
      {signin_form("account")}
    </section>
    <section class="account-panel" id="account-member" aria-labelledby="account-library-title" hidden>
      <div class="account-member__head">
        <div>
          <p class="meta-line">SIGNED IN</p>
          <p class="account-email" id="account-member-email"></p>
        </div>
        <button class="btn btn--ghost btn--sm" id="signout-button" type="button">Sign out</button>
      </div>
      <div class="account-library" aria-labelledby="account-library-title">
        <div class="account-library__head">
          <h2 class="section-title" id="account-library-title">YOUR MASTERS</h2>
        </div>
        <div id="owned-list"></div>
        <div class="empty" id="owned-empty" hidden>
          <p class="empty__title">NOTHING OWNED YET</p>
          <p class="empty__text">Previews are free. When a release feels right, buy it on its page and it unlocks here with full tracks and MP3 downloads.</p>
          <a class="btn btn--primary" href="/music/">Browse the catalog</a>
        </div>
      </div>
    </section>
    <noscript><p class="status">The account page needs JavaScript to sign you in and list your downloads. You can <a class="inline-link" href="/music/">preview the catalog</a> without it.</p></noscript>
  </div>
</main>
{site_footer(year)}
{scripts(assets)}
</body>
</html>
'''
    return body


# ── client data projection ──────────────────────────────────────────────────
def client_payload(data: dict, releases: list[dict]) -> dict:
    artist = data.get("artist") or {}

    def client_track(t: dict) -> dict:
        return {
            "id": t["id"],
            "title": t["title"],
            "durationSec": t["durationSec"],
            "durationLabel": t["durationLabel"],
            "indexLabel": t["indexLabel"],
            "preview": t["preview"],
        }

    def client_release(r: dict) -> dict:
        return {
            "id": r["id"],
            "slug": r["slug"],
            "title": r["title"],
            "displayTitle": r.get("displayTitle", r["title"]),
            "artistName": r["artistName"],
            "type": r["type"],
            "typeLabel": r["typeLabel"],
            "year": r["year"],
            "trackCount": len(r["tracks"]),
            "trackCountLabel": r["trackCountLabel"],
            "durationSec": r["durationSec"],
            "editionNote": r["editionNote"],
            "story": r["story"],
            "shortStory": r["shortStory"],
            "cover": r["cover"],
            "coverAlt": r["coverAlt"],
            "pricingMode": r["pricingMode"],
            "priceCents": r.get("priceCents") if r["pricingMode"] == "fixed" else None,
            "priceLabel": r["priceLabel"],
            "priceNote": r["priceNote"],
            "promptNote": r["promptNote"],
            "purchaseNote": r["purchaseNote"],
            "featured": bool(r.get("featured")),
            "url": r["url"],
            "tracks": [client_track(t) for t in r["tracks"]],
        }

    return {
        "version": data.get("version"),
        "updated": data.get("updated"),
        "currency": data.get("currency", "USD"),
        "siteUrl": str(data.get("siteUrl") or "https://seaux9.art").rstrip("/"),
        "artist": {
            "name": artist.get("name", "SEAUX9"),
            "collective": artist.get("collective", ""),
            "tagline": artist.get("tagline", ""),
        },
        "prompt": data.get("prompt", ""),
        "promptNote": data.get("promptNote", ""),
        "purchaseNote": data.get("purchaseNote", ""),
        "deliveryNote": data.get("deliveryNote", ""),
        "checkoutNote": data.get("checkoutNote", ""),
        "releases": [client_release(r) for r in releases],
    }


# ── outputs ─────────────────────────────────────────────────────────────────
def collect_outputs(data: dict, releases: list[dict], featured: dict, others: list[dict]) -> dict[str, str]:
    css_text = CSS_FILE.read_text(encoding="utf-8")
    js_text = JS_FILE.read_text(encoding="utf-8")
    year = str(data.get("updated") or "2027")[:4]

    payload = client_payload(data, releases)
    catalog_js = (
        "// AUTO-GENERATED by scripts/build_music.py from content/music.json.\n"
        "// Do not edit by hand. Edit content/music.json, then run the build.\n"
        "window.SEAUX9_MUSIC = "
        + json.dumps(payload, ensure_ascii=False, indent=2)
        + ";\n"
    )
    assets = {
        "css": sha10(css_text),
        "js": sha10(js_text),
        "catalog": sha10(catalog_js),
    }

    outputs: dict[str, str] = {"music/assets/catalog.js": catalog_js}
    outputs["music/index.html"] = catalog_page(data, releases, featured, others, assets, year)
    for r in releases:
        outputs[f"music/{r['slug']}/index.html"] = release_page(r, data, assets, year)
    outputs["music/account/index.html"] = account_page(data, assets, year)
    return outputs


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

    parser = argparse.ArgumentParser(description="Build the SEAUX9 music storefront static pages.")
    parser.add_argument(
        "--check",
        action="store_true",
        help="verify checked-in output matches content/music.json without writing",
    )
    args = parser.parse_args()

    data, warnings, errors = load_data()
    if errors:
        print("DATA ERRORS (fix content/music.json or assets before building):", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 1
    for w in warnings:
        print(f"warning: {w}")

    releases, featured, others = enrich(data)
    outputs = collect_outputs(data, releases, featured, others)

    if args.check:
        stale: list[str] = []
        missing: list[str] = []
        for rel_path, text in outputs.items():
            target = ROOT / rel_path
            if not target.exists():
                missing.append(rel_path)
            elif target.read_text(encoding="utf-8") != text:
                stale.append(rel_path)
        if missing or stale:
            print("music storefront output is out of date:", file=sys.stderr)
            for p in missing:
                print(f"  missing: {p}", file=sys.stderr)
            for p in stale:
                print(f"  stale:   {p}", file=sys.stderr)
            print("Run: python scripts/build_music.py", file=sys.stderr)
            return 1
        print(f"music storefront is current ({len(outputs)} files checked)")
        return 0

    written = 0
    for rel_path, text in outputs.items():
        target = ROOT / rel_path
        target.parent.mkdir(parents=True, exist_ok=True)
        existing = target.read_text(encoding="utf-8") if target.exists() else None
        if existing != text:
            with target.open("w", encoding="utf-8", newline="\n") as fh:
                fh.write(text)
            written += 1
            print(f"wrote {rel_path}")

    print(
        f"\nmusic storefront: {len(releases)} releases, "
        f"{sum(len(r['tracks']) for r in releases)} tracks, {len(outputs)} files "
        f"({written} updated)"
    )
    print(f"featured: {featured['title']} \u2014 {featured['priceLabel']} ({featured['pricingMode']})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
