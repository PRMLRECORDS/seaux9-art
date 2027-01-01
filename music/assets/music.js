/* SEAUX9 MUSIC — client for the static storefront.
   Basic content is in the HTML. This file adds sign-in, the cover + listening
   dialogs, preview/full playback, ownership, and checkout return handling.
   Data comes from catalog.js (generated from content/music.json).
   API: /api/seaux9/music/* (same origin, cookie session). */
(function () {
  'use strict';

  var DATA = window.SEAUX9_MUSIC;
  if (!DATA || !Array.isArray(DATA.releases)) return;

  var API = {
    session: '/api/seaux9/music/session',
    me: '/api/seaux9/music/me',
    magic: '/api/seaux9/music/magic/request',
    checkout: '/api/seaux9/music/checkout',
    verify: '/api/seaux9/music/verify',
    logout: '/api/seaux9/music/logout',
    track: function (releaseId, trackId) {
      return '/api/seaux9/music/track/' + encodeURIComponent(releaseId) + '/' + encodeURIComponent(trackId);
    }
  };

  var ICON_CHECK = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12.6l4.4 4.4L19 6.7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ICON_DOWNLOAD = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 4v11m0 0l-4.2-4.2M12 15l4.2-4.2M5 19.4h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  var OWNED_NOTE = 'Unlocked. Full tracks and MP3 downloads are ready in the listening room.';
  var UNOWNED_MODE = 'Previews are 30 seconds. Full tracks unlock after purchase.';
  var OWNED_MODE = 'You own this release. Full tracks and MP3 downloads are unlocked.';

  var page = (document.body && document.body.dataset.page) || 'catalog';
  var releaseId = (document.body && document.body.dataset.releaseId) || '';
  var releaseById = new Map(DATA.releases.map(function (r) { return [r.id, r]; }));
  var release = releaseId ? releaseById.get(releaseId) : null;

  var state = {
    loaded: false,
    authenticated: false,
    email: '',
    owned: new Set(),
    entitlements: [],
    apiError: false,
    checkoutUnavailable: false,
    lastAt: 0
  };
  var statePromise = null;
  var playerApi = null;
  var checkoutBusy = false;

  // ── tiny DOM + format helpers ────────────────────────────────────────────
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function escHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

  function fmtTime(seconds) {
    var s = Number(seconds);
    if (!isFinite(s) || s < 0) s = 0;
    s = Math.floor(s);
    var m = Math.floor(s / 60);
    var r = s % 60;
    var h = Math.floor(m / 60);
    m = m % 60;
    if (h > 0) return h + ':' + String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
    return m + ':' + String(r).padStart(2, '0');
  }

  function fmtMoney(cents, currency) {
    if (typeof cents !== 'number' || !isFinite(cents)) return '';
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency || DATA.currency || 'USD' }).format(cents / 100);
    } catch (e) {
      return '$' + (cents / 100).toFixed(2);
    }
  }

  function fmtDate(value) {
    if (!value) return '';
    var d = new Date(value);
    if (isNaN(d.getTime())) return '';
    try {
      return new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric' }).format(d);
    } catch (e) {
      return '';
    }
  }

  function isOwned(id) { return state.owned.has(id); }

  // ── fetch ────────────────────────────────────────────────────────────────
  async function jsonFetch(url, options) {
    var opts = options || {};
    var headers = Object.assign({ Accept: 'application/json' }, opts.headers || {});
    if (opts.body !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    var res = await fetch(url, Object.assign({ credentials: 'same-origin' }, opts, { headers: headers }));
    var data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    return { res: res, data: data };
  }

  function sameOriginDevLink(value) {
    if (typeof value !== 'string' || !value) return null;
    try {
      var u = new URL(value, location.href);
      var local = function (h) { return h === 'localhost' || h === '127.0.0.1'; };
      if (u.origin === location.origin) return u.href;
      if (u.protocol === 'http:' && local(u.hostname) && local(location.hostname)) return u.href;
    } catch (e) { /* not a URL */ }
    return null;
  }

  function safeCheckoutUrl(value) {
    if (typeof value !== 'string' || !value) return null;
    try {
      var u = new URL(value, location.href);
      if (u.protocol === 'https:') return u.href;
      if (u.protocol === 'http:' && u.origin === location.origin) return u.href;
    } catch (e) { /* not a URL */ }
    return null;
  }

  // ── status helpers ───────────────────────────────────────────────────────
  function setActionStatus(el, message, tone, action) {
    if (!el) return;
    var textEl = el.querySelector('[data-status-text]');
    if (textEl) textEl.textContent = message; else el.textContent = message;
    el.dataset.tone = tone || 'info';
    el.hidden = false;
    el.setAttribute('role', tone === 'error' ? 'alert' : 'status');
    var btn = el.querySelector('[data-status-action]');
    if (btn) {
      if (action && action.label && typeof action.run === 'function') {
        btn.hidden = false;
        btn.textContent = action.label;
        btn.onclick = function (ev) { ev.preventDefault(); action.run(); };
      } else {
        btn.hidden = true;
        btn.onclick = null;
        btn.textContent = '';
      }
    }
  }

  function clearActionStatus(el) {
    if (!el) return;
    el.hidden = true;
    delete el.dataset.tone;
    el.setAttribute('role', 'status');
    var textEl = el.querySelector('[data-status-text]');
    if (textEl) textEl.textContent = '';
    var btn = el.querySelector('[data-status-action]');
    if (btn) { btn.hidden = true; btn.onclick = null; btn.textContent = ''; }
  }

  // ── dialogs: native modal, backdrop click, focus return, scroll lock ─────
  function syncScrollLock() {
    var open = !!document.querySelector('dialog[open]');
    document.documentElement.classList.toggle('has-modal', open);
  }

  function openDialog(dialog, returnTo, focusTarget) {
    if (!dialog || typeof dialog.showModal !== 'function' || dialog.open) return;
    dialog._returnTo = returnTo || document.activeElement;
    dialog.showModal();
    syncScrollLock();
    var target = focusTarget || dialog.querySelector('[data-close]');
    if (target && typeof target.focus === 'function') {
      try { target.focus({ preventScroll: true }); } catch (e) { target.focus(); }
    }
  }

  function bindDialogs() {
    $$('dialog').forEach(function (dialog) {
      $$('[data-close]', dialog).forEach(function (btn) {
        btn.addEventListener('click', function () { dialog.close(); });
      });
      dialog.addEventListener('click', function (ev) {
        if (ev.target === dialog) dialog.close();
      });
      dialog.addEventListener('close', function () {
        syncScrollLock();
        var back = dialog._returnTo;
        dialog._returnTo = null;
        if (!back || !back.isConnected || typeof back.focus !== 'function' || back.disabled) return;
        if (back.closest('[hidden]')) return;
        try { back.focus({ preventScroll: true }); } catch (e) { back.focus(); }
      });
    });
  }

  // ── sign-in forms (dialog + account inline) ──────────────────────────────
  function bindSignInForms() {
    $$('[data-signin-form]').forEach(function (form) {
      var input = form.querySelector('input[type="email"]');
      var submit = form.querySelector('[data-signin-submit]');
      var status = form.querySelector('[data-signin-status]');
      var dev = form.querySelector('[data-signin-dev]');
      if (!input || !submit || !status) return;
      var restingLabel = submit.textContent;
      submit.dataset.resting = restingLabel;
      var sending = false;

      form.addEventListener('submit', async function (ev) {
        ev.preventDefault();
        if (sending) return;
        var email = (input.value || '').trim();
        if (!email || !form.checkValidity()) { form.reportValidity(); return; }
        sending = true;
        submit.disabled = true;
        form.setAttribute('aria-busy', 'true');
        submit.textContent = 'Sending\u2026';
        setActionStatus(status, 'Sending your sign-in link\u2026', 'info');
        if (dev) { dev.hidden = true; dev.replaceChildren(); }
        try {
          var out = await jsonFetch(API.magic, {
            method: 'POST',
            body: JSON.stringify({ email: email, next: location.pathname })
          });
          if (out.res.ok) {
            setActionStatus(status, 'Check your email. We sent a one-time sign-in link to ' + email + '.', 'success');
            var safe = sameOriginDevLink(out.data && out.data.devLink);
            if (dev && safe) {
              var a = document.createElement('a');
              a.href = safe;
              a.textContent = 'Open local dev sign-in link';
              dev.replaceChildren(a);
              dev.hidden = false;
            }
            submit.textContent = 'Send another link';
          } else if (out.res.status === 400) {
            setActionStatus(status, 'That email doesn\u2019t look right. Check it and try again.', 'error');
            submit.textContent = restingLabel;
          } else if (out.res.status === 429) {
            setActionStatus(status, 'Too many sign-in requests. Wait a few minutes, then try again.', 'error');
            submit.textContent = restingLabel;
          } else {
            setActionStatus(status, 'We couldn\u2019t send the link just now. Try again in a moment.', 'error');
            submit.textContent = restingLabel;
          }
        } catch (e) {
          setActionStatus(status, 'We couldn\u2019t reach the server. Check your connection and try again.', 'error');
          submit.textContent = restingLabel;
        } finally {
          sending = false;
          submit.disabled = false;
          form.removeAttribute('aria-busy');
        }
      });
    });
  }

  function openSignIn(trigger) {
    var dialog = $('#signin-dialog');
    if (!dialog) return;
    var opener = trigger || document.activeElement;
    $$('dialog[open]').forEach(function (d) { if (d !== dialog) d.close(); });
    openDialog(dialog, opener, $('input[type="email"]', dialog));
  }

  // ── account state ────────────────────────────────────────────────────────
  async function fetchState(preserveOnError) {
    try {
      var s = await jsonFetch(API.session);
      if (!s.res.ok) throw new Error('session ' + s.res.status);
      var authed = !!(s.data && s.data.authenticated);
      state.authenticated = authed;
      state.email = authed ? String(s.data.email || '') : '';
      state.owned = new Set();
      state.entitlements = [];
      if (authed) {
        var me = await jsonFetch(API.me);
        if (me.res.ok && me.data && me.data.authenticated) {
          state.email = String(me.data.email || state.email);
          state.owned = new Set(Array.isArray(me.data.owned) ? me.data.owned : []);
          state.entitlements = Array.isArray(me.data.entitlements) ? me.data.entitlements : [];
        } else if (me.res.status === 401 || me.res.status === 403) {
          state.authenticated = false;
          state.email = '';
        } else {
          throw new Error('me ' + me.res.status);
        }
      }
      state.apiError = false;
    } catch (e) {
      state.lastAt = Date.now();
      if (preserveOnError) return state;
      state.apiError = true;
      state.authenticated = false;
      state.email = '';
      state.owned = new Set();
      state.entitlements = [];
    }
    state.loaded = true;
    state.lastAt = Date.now();
    applyState();
    return state;
  }

  function refreshState(preserveOnError) {
    if (!statePromise) {
      statePromise = fetchState(preserveOnError).finally(function () { statePromise = null; });
    }
    return statePromise;
  }

  async function refreshAfterPurchase() {
    try {
      var me = await jsonFetch(API.me);
      if (me.res.ok && me.data && me.data.authenticated) {
        state.authenticated = true;
        state.email = String(me.data.email || state.email);
        state.owned = new Set(Array.isArray(me.data.owned) ? me.data.owned : []);
        state.entitlements = Array.isArray(me.data.entitlements) ? me.data.entitlements : [];
        state.apiError = false;
        state.loaded = true;
        state.lastAt = Date.now();
        applyState();
        return true;
      }
    } catch (e) { /* handled by the verify loop */ }
    return false;
  }

  function applyState() {
    if (page === 'release') updateReleaseUI();
    else if (page === 'catalog') updateCatalogUI();
    else if (page === 'account') updateAccountUI();
  }

  // ═════════════════════════════════════════════════════════════════════════
  // RELEASE PAGE
  // ═════════════════════════════════════════════════════════════════════════
  function initReleasePage() {
    playerApi = initReleasePlayer();
    bindReleaseControls();
    refreshState(false).then(function () {
      return handleReleaseQuery();
    });
  }

  function initReleasePlayer() {
    var audio = $('#player-audio');
    var listenDialog = $('#listen-dialog');
    var list = $('#track-list');
    if (!audio || !listenDialog || !list || !release) return null;

    var rows = $$('.track', list);
    var playToggle = $('#play-toggle');
    var prevBtn = $('#prev-track');
    var nextBtn = $('#next-track');
    var seek = $('#seek');
    var timeCurrent = $('#time-current');
    var timeTotal = $('#time-total');
    var nowTitle = $('#now-title');
    var listenStatus = $('#listen-status');

    var current = -1;
    var loadedMode = null;
    var playing = false;
    var wantPlay = false;
    var seekHeld = false;
    var fallbackTried = false;

    var ownedNow = function () { return isOwned(release.id); };
    var desiredMode = function () { return ownedNow() ? 'full' : 'preview'; };
    var trackAt = function (i) { return release.tracks[i] || null; };
    var srcFor = function (i, mode) {
      var t = trackAt(i);
      if (!t) return '';
      return mode === 'full' ? API.track(release.id, t.id) : t.preview;
    };

    function updateSeekFill(cur, dur) {
      var pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;
      seek.style.setProperty('--seek-fill', pct.toFixed(2) + '%');
    }

    function render() {
      var t = trackAt(current);
      var modeNow = loadedMode || desiredMode();
      var previewing = modeNow === 'preview';
      var owned = ownedNow();

      playToggle.dataset.playing = playing ? 'true' : 'false';
      playToggle.setAttribute('aria-label', t
        ? (playing ? 'Pause ' + t.title : 'Play ' + t.title + (previewing ? ', 30-second preview' : ''))
        : 'Play');
      prevBtn.disabled = current <= 0;
      nextBtn.disabled = current < 0 || current >= release.tracks.length - 1;
      nowTitle.textContent = t ? (t.title + (previewing ? ' \u00b7 30-second preview' : '')) : 'Choose a track';

      list.classList.toggle('tracks--owned', owned);
      rows.forEach(function (li, i) {
        var tr = trackAt(i);
        if (!tr) return;
        var rowCurrent = i === current;
        var rowPlaying = rowCurrent && playing;
        var rowPreview = rowCurrent ? previewing : (desiredMode() === 'preview');
        li.classList.toggle('is-current', rowCurrent);
        if (rowCurrent) li.setAttribute('aria-current', 'true'); else li.removeAttribute('aria-current');

        var btn = li.querySelector('[data-track-play]');
        if (btn) {
          btn.dataset.playing = rowPlaying ? 'true' : 'false';
          btn.setAttribute('aria-label', rowPlaying
            ? 'Pause ' + tr.title
            : 'Play ' + tr.title + (rowPreview ? ', 30-second preview' : ''));
        }
        var st = li.querySelector('[data-track-state]');
        if (st) { st.textContent = rowPlaying ? 'Playing \u00b7 ' : ''; st.hidden = !rowPlaying; }
        var lock = li.querySelector('[data-track-lock]');
        if (lock) lock.hidden = owned;
        var full = li.querySelector('[data-track-full]');
        if (full) full.hidden = !owned;

        var dl = li.querySelector('[data-track-download]');
        if (dl) {
          if (owned) {
            dl.hidden = false;
            dl.href = srcFor(i, 'full') + '?download=1';
          } else {
            dl.hidden = true;
            dl.removeAttribute('href');
          }
        }
      });

      var dur = isFinite(audio.duration) ? audio.duration : 0;
      var cur = isFinite(audio.currentTime) ? audio.currentTime : 0;
      var hasTrack = current >= 0 && trackAt(current);
      seek.disabled = !(hasTrack && dur > 0);
      if (!seekHeld) {
        seek.max = dur > 0 ? String(dur) : '100';
        seek.value = dur > 0 ? String(Math.min(cur, dur)) : '0';
        updateSeekFill(cur, dur);
        timeCurrent.textContent = fmtTime(cur);
        timeTotal.textContent = dur > 0 ? fmtTime(dur) : '0:00';
        seek.setAttribute('aria-valuetext', fmtTime(cur) + ' of ' + (dur > 0 ? fmtTime(dur) : '0:00'));
      }
    }

    function startPlayback() {
      if (current < 0) return;
      if (audio.ended) {
        try { audio.currentTime = 0; } catch (e) { /* ignore */ }
      }
      var p;
      try { p = audio.play(); } catch (e) { p = null; }
      if (p && typeof p.catch === 'function') {
        p.catch(function (err) {
          if (err && err.name === 'AbortError') return;
          playing = false;
          render();
          setActionStatus(listenStatus, 'Playback didn\u2019t start. Press play to try again.', 'error');
        });
      }
    }

    function load(index, autoplay) {
      var t = trackAt(index);
      if (!t) return;
      var mode = desiredMode();
      if (current === index && loadedMode === mode && audio.getAttribute('src')) {
        wantPlay = !!autoplay;
        render();
        if (autoplay) startPlayback();
        return;
      }
      var sameTrack = current === index && !!loadedMode && loadedMode !== mode;
      var resumeAt = sameTrack && isFinite(audio.currentTime) ? audio.currentTime : 0;
      current = index;
      loadedMode = mode;
      fallbackTried = false;
      wantPlay = !!autoplay;
      clearActionStatus(listenStatus);
      audio.pause();
      if (resumeAt > 0) {
        var onMeta = function () {
          try { audio.currentTime = resumeAt; } catch (e) { /* ignore */ }
          audio.removeEventListener('loadedmetadata', onMeta);
        };
        audio.addEventListener('loadedmetadata', onMeta);
      }
      audio.preload = 'metadata';
      audio.src = srcFor(index, mode);
      audio.load();
      render();
      if (autoplay) startPlayback();
    }

    function toggle() {
      if (current < 0) { load(0, true); return; }
      if (!audio.paused) { wantPlay = false; audio.pause(); return; }
      clearActionStatus(listenStatus);
      if (loadedMode !== desiredMode()) { load(current, true); return; }
      wantPlay = true;
      startPlayback();
    }

    playToggle.addEventListener('click', toggle);
    prevBtn.addEventListener('click', function () {
      if (current <= 0) {
        try { audio.currentTime = 0; } catch (e) { /* ignore */ }
        return;
      }
      if (audio.currentTime > 3) {
        try { audio.currentTime = 0; } catch (e) { /* ignore */ }
        return;
      }
      load(current - 1, true);
    });
    nextBtn.addEventListener('click', function () {
      if (current < release.tracks.length - 1) load(current + 1, true);
    });
    rows.forEach(function (li, i) {
      var btn = li.querySelector('[data-track-play]');
      if (btn) {
        btn.addEventListener('click', function () {
          if (i === current) toggle(); else load(i, true);
        });
      }
    });

    seek.addEventListener('input', function () {
      seekHeld = true;
      var dur = isFinite(audio.duration) ? audio.duration : 0;
      var val = Number(seek.value);
      if (dur > 0) {
        try { audio.currentTime = Math.max(0, Math.min(dur, val)); } catch (e) { /* ignore */ }
      }
      updateSeekFill(val, dur);
      timeCurrent.textContent = fmtTime(val);
      seek.setAttribute('aria-valuetext', fmtTime(val) + ' of ' + (dur > 0 ? fmtTime(dur) : '0:00'));
    });
    seek.addEventListener('change', function () { seekHeld = false; render(); });
    seek.addEventListener('blur', function () { seekHeld = false; render(); });

    audio.addEventListener('play', function () { playing = true; render(); });
    audio.addEventListener('pause', function () { playing = false; render(); });
    audio.addEventListener('timeupdate', function () { render(); });
    audio.addEventListener('loadedmetadata', function () { render(); });
    audio.addEventListener('durationchange', function () { render(); });
    audio.addEventListener('ended', function () {
      if (current >= 0 && current < release.tracks.length - 1) {
        load(current + 1, true);
      } else {
        playing = false;
        wantPlay = false;
        render();
      }
    });
    audio.addEventListener('error', function () {
      if (current < 0) return;
      if (audio.error && audio.error.code === 1) return; // aborted by a src change
      var t = trackAt(current);
      if (!t) return;
      if (loadedMode === 'full' && ownedNow() && !fallbackTried) {
        fallbackTried = true;
        loadedMode = 'preview';
        audio.src = srcFor(current, 'preview');
        audio.load();
        render();
        setActionStatus(listenStatus, 'The full-track stream didn\u2019t respond, so this one is playing the 30-second preview.', 'info');
        if (wantPlay) startPlayback();
        return;
      }
      playing = false;
      render();
      setActionStatus(listenStatus, 'This track couldn\u2019t play. Check your connection and try again.', 'error', {
        label: 'Retry',
        run: function () { load(current, true); }
      });
    });

    listenDialog.addEventListener('close', function () {
      wantPlay = false;
      if (!audio.paused) audio.pause();
    });

    render();

    return {
      open: function () {
        clearActionStatus(listenStatus);
        if (current < 0) load(0, false);
        else if (loadedMode !== desiredMode()) load(current, false);
        else render();
      },
      close: function () {
        wantPlay = false;
        if (!audio.paused) audio.pause();
      },
      syncOwned: function () {
        render();
      }
    };
  }

  var buyButton = null;
  var coverButton = null;
  var previewButton = null;
  var coverDialog = null;
  var coverBuy = null;
  var coverPreview = null;
  var coverNote = null;
  var coverStatus = null;
  var listenDialogEl = null;

  function bindReleaseControls() {
    buyButton = $('#buy-button');
    coverButton = $('#cover-button');
    previewButton = $('#preview-button');
    coverDialog = $('#cover-dialog');
    coverBuy = $('#cover-buy');
    coverPreview = $('#cover-preview');
    coverNote = $('#cover-note');
    coverStatus = $('#cover-status');
    listenDialogEl = $('#listen-dialog');

    if (coverButton && coverDialog) {
      coverButton.addEventListener('click', function () {
        openDialog(coverDialog, coverButton, coverDialog.querySelector('[data-close]'));
      });
    }
    if (buyButton) {
      buyButton.addEventListener('click', function () { handleBuy(buyButton); });
    }
    if (previewButton) {
      previewButton.addEventListener('click', function () { openListen(previewButton); });
    }
    if (coverPreview) {
      coverPreview.addEventListener('click', function () { openListen(coverButton || previewButton); });
    }
    if (coverBuy) {
      coverBuy.addEventListener('click', function () { handleBuy(coverButton || buyButton); });
    }
  }

  function updateBuyButton(owned) {
    if (!buyButton || checkoutBusy) return;
    buyButton.disabled = false;
    delete buyButton.dataset.mode;
    if (owned) {
      buyButton.textContent = 'Listen & download';
      buyButton.dataset.mode = 'owned';
    } else if (!state.authenticated) {
      buyButton.textContent = 'Sign in to buy';
      buyButton.dataset.mode = 'signin';
    } else if (state.checkoutUnavailable) {
      buyButton.textContent = 'Checkout opens soon';
      buyButton.disabled = true;
      buyButton.dataset.mode = 'unavailable';
    } else if (release.pricingMode === 'pwyw') {
      buyButton.textContent = 'Pay what you want';
      buyButton.dataset.mode = 'pwyw';
    } else {
      buyButton.innerHTML = 'Buy \u2014 <span class="btn__price">' + escHtml(release.priceLabel) + '</span>';
      buyButton.dataset.mode = 'fixed';
    }
  }

  function updateCoverActions(owned) {
    if (!coverPreview || !coverBuy || !release) return;
    if (checkoutBusy) return;
    if (owned) {
      coverPreview.textContent = 'Listen & download';
      coverPreview.disabled = false;
      coverBuy.hidden = true;
      if (coverNote) coverNote.textContent = OWNED_NOTE;
      return;
    }
    coverPreview.textContent = 'Preview the tracks';
    coverPreview.disabled = false;
    coverBuy.hidden = false;
    if (coverNote) coverNote.textContent = release.promptNote || DATA.promptNote || '';
    if (!state.authenticated) {
      coverBuy.disabled = false;
      coverBuy.textContent = 'Sign in to buy';
    } else if (state.checkoutUnavailable) {
      coverBuy.disabled = true;
      coverBuy.textContent = 'Checkout opens soon';
    } else if (release.pricingMode === 'pwyw') {
      coverBuy.disabled = false;
      coverBuy.textContent = 'Pay what you want';
    } else {
      coverBuy.disabled = false;
      coverBuy.innerHTML = 'Buy \u2014 <span class="btn__price">' + escHtml(release.priceLabel) + '</span>';
    }
  }

  function updateListenMode(owned) {
    var modeEl = $('#listen-mode');
    if (modeEl) modeEl.textContent = owned ? OWNED_MODE : UNOWNED_MODE;
  }

  function updateReleaseUI() {
    if (!release) return;
    var owned = isOwned(release.id);
    $$('.sleeve[data-release-id]').forEach(function (el) {
      el.classList.toggle('is-owned', owned);
    });
    $$('[data-page-track-tag]').forEach(function (el) {
      el.textContent = owned ? 'Full track' : '30s preview';
    });
    var chip = $('#owned-chip');
    if (chip) chip.hidden = !owned;
    updateBuyButton(owned);
    updateCoverActions(owned);
    updateListenMode(owned);
    if (playerApi) playerApi.syncOwned();
  }

  function releaseStatusEl() {
    if (coverDialog && coverDialog.open && coverStatus) return coverStatus;
    return $('#purchase-status');
  }

  function notifyRelease(message, tone, action) {
    setActionStatus(releaseStatusEl(), message, tone, action);
  }

  function openListen(trigger) {
    if (!listenDialogEl || !release) return;
    var opener = trigger || coverButton || previewButton || document.activeElement;
    if (coverDialog && coverDialog.open) coverDialog.close();
    openDialog(listenDialogEl, opener, listenDialogEl.querySelector('[data-track-play]'));
    if (playerApi) playerApi.open();
  }

  async function handleBuy(trigger) {
    if (!release) return;
    if (!state.loaded || state.apiError) await refreshState(false);
    if (isOwned(release.id)) { openListen(trigger || buyButton); return; }
    if (!state.authenticated) { openSignIn(trigger || buyButton); return; }
    if (state.checkoutUnavailable) {
      notifyRelease('Checkout opens soon. Paying by card isn\u2019t switched on for this release yet \u2014 preview the tracks in the meantime.', 'info');
      return;
    }
    startCheckout(trigger || buyButton);
  }

  function setCheckoutBusy(busy) {
    checkoutBusy = busy;
    if (buyButton) {
      buyButton.disabled = busy;
      if (busy) buyButton.textContent = 'Opening checkout\u2026';
    }
    if (coverBuy) coverBuy.disabled = busy;
  }

  async function startCheckout(trigger) {
    if (!release || checkoutBusy) return;
    if (!state.authenticated) { openSignIn(trigger || buyButton); return; }
    setCheckoutBusy(true);
    notifyRelease('Taking you to secure checkout\u2026', 'info');
    try {
      var out = await jsonFetch(API.checkout, {
        method: 'POST',
        body: JSON.stringify({ releaseId: release.id })
      });

      if (out.res.ok) {
        var url = safeCheckoutUrl(out.data && out.data.url);
        if (url) {
          window.location.assign(url);
          return;
        }
        notifyRelease('Checkout returned an unexpected link. Try again in a moment.', 'error', {
          label: 'Retry',
          run: function () { startCheckout(trigger || buyButton); }
        });
        return;
      }

      if (out.res.status === 401) {
        state.authenticated = false;
        state.email = '';
        state.owned = new Set();
        state.entitlements = [];
        if (coverDialog && coverDialog.open) coverDialog.close();
        updateReleaseUI();
        openSignIn(trigger || buyButton);
        return;
      }

      if (out.res.status === 503 && out.data && out.data.code === 'checkout_not_configured') {
        state.checkoutUnavailable = true;
        if (coverDialog && coverDialog.open) coverDialog.close();
        updateReleaseUI();
        notifyRelease('Checkout opens soon. Paying by card isn\u2019t switched on for this release yet \u2014 preview the tracks in the meantime.', 'info');
        return;
      }

      notifyRelease(
        out.res.status === 503
          ? 'Checkout opens soon. Try again in a moment.'
          : 'Checkout couldn\u2019t start. Try again in a moment.',
        'error',
        { label: 'Retry', run: function () { startCheckout(trigger || buyButton); } }
      );
    } catch (e) {
      notifyRelease('We couldn\u2019t reach checkout. Check your connection and try again.', 'error', {
        label: 'Retry',
        run: function () { startCheckout(trigger || buyButton); }
      });
    } finally {
      setCheckoutBusy(false);
      updateReleaseUI();
    }
  }

  async function verifyPurchase(sessionId) {
    if (!sessionId || !/^cs_[A-Za-z0-9_]+$/.test(sessionId)) {
      notifyRelease('We couldn\u2019t find a payment to verify. If you were charged, sign in to your account or check your email for the receipt.', 'error', {
        label: 'Open account',
        run: function () { window.location.assign('/music/account/'); }
      });
      return;
    }
    var delays = [1200, 2000, 3200, 4500];
    var attempt = 0;
    notifyRelease('Payment received. Unlocking your release\u2026', 'info');

    while (attempt <= delays.length) {
      var out;
      try {
        out = await jsonFetch(API.verify + '?session_id=' + encodeURIComponent(sessionId));
      } catch (e) {
        notifyRelease('We couldn\u2019t reach the server to confirm your payment. Nothing is lost \u2014 retry the check.', 'error', {
          label: 'Retry',
          run: function () { verifyPurchase(sessionId); }
        });
        return;
      }

      if (out.res.status === 401 || out.res.status === 403) {
        notifyRelease('Sign in with the email you paid with to unlock this release.', 'error', {
          label: 'Sign in',
          run: function () { openSignIn(buyButton || null); }
        });
        return;
      }

      if (out.res.ok && out.data) {
        var status = out.data.status;
        if (status === 'paid') {
          await refreshAfterPurchase();
          if (isOwned(release.id)) {
            notifyRelease('Unlocked. The wrap is off \u2014 full tracks and MP3 downloads are ready.', 'success');
            return;
          }
          if (attempt < delays.length) {
            notifyRelease('Payment received. Waiting for your release to unlock\u2026', 'info');
            await sleep(delays[attempt++]);
            continue;
          }
          notifyRelease('Payment received, but your release isn\u2019t unlocked yet. This can take a moment.', 'error', {
            label: 'Retry',
            run: function () { verifyPurchase(sessionId); }
          });
          return;
        }
        if (status === 'pending') {
          if (attempt < delays.length) {
            notifyRelease('Payment received. Waiting for Stripe to confirm \u2014 this can take a moment\u2026', 'info');
            await sleep(delays[attempt++]);
            continue;
          }
          notifyRelease('Payment is still confirming. This can take a moment. Retry the check when you\u2019re ready.', 'error', {
            label: 'Retry',
            run: function () { verifyPurchase(sessionId); }
          });
          return;
        }
        if (status === 'not_found') {
          notifyRelease('We couldn\u2019t find that payment. If you were charged, check your email for the receipt or retry.', 'error', {
            label: 'Retry',
            run: function () { verifyPurchase(sessionId); }
          });
          return;
        }
        notifyRelease('The payment check returned something unexpected. Retry, or open your account.', 'error', {
          label: 'Retry',
          run: function () { verifyPurchase(sessionId); }
        });
        return;
      }

      if (attempt < delays.length) {
        await sleep(delays[attempt++]);
        continue;
      }
      notifyRelease('We couldn\u2019t confirm your payment right now. Retry in a moment.', 'error', {
        label: 'Retry',
        run: function () { verifyPurchase(sessionId); }
      });
      return;
    }
  }

  async function handleReleaseQuery() {
    if (!release) return;
    var params = new URLSearchParams(location.search);
    var purchase = params.get('purchase');
    var sessionId = params.get('session_id') || '';
    var signin = params.get('signin');
    var listen = params.get('listen');
    if (purchase || sessionId || signin || listen) {
      history.replaceState(null, '', location.pathname);
    }

    if (purchase === 'cancelled') {
      notifyRelease('Checkout cancelled. Nothing was charged.', 'muted');
    }
    if (purchase === 'success') {
      await verifyPurchase(sessionId);
    }
    if (signin === 'expired') {
      notifyRelease('That sign-in link expired or was already used. Request a new one to continue.', 'error');
      openSignIn(buyButton || null);
    }
    if (listen === '1' || listen === 'true') {
      if (purchase === 'success') {
        if (isOwned(release.id)) openListen(previewButton || buyButton);
      } else {
        openListen(previewButton || buyButton);
      }
    }
  }

  // ═════════════════════════════════════════════════════════════════════════
  // CATALOG PAGE
  // ═════════════════════════════════════════════════════════════════════════
  function initCatalogPage() {
    refreshState(false).then(function () {
      return handleCatalogQuery();
    });
  }

  function updateCatalogUI() {
    $$('[data-owned-for]').forEach(function (el) {
      el.hidden = !state.owned.has(el.dataset.ownedFor);
    });
    $$('.sleeve[data-release-id]').forEach(function (el) {
      el.classList.toggle('is-owned', state.owned.has(el.dataset.releaseId));
    });
    var guest = $('#catalog-signin-guest');
    var member = $('#catalog-signin-member');
    var email = $('#catalog-email');
    if (guest && member) {
      if (state.authenticated) {
        guest.hidden = true;
        member.hidden = false;
        if (email) email.textContent = state.email;
      } else {
        guest.hidden = false;
        member.hidden = true;
        if (email) email.textContent = '';
      }
    }
  }

  async function handleCatalogQuery() {
    var params = new URLSearchParams(location.search);
    var signin = params.get('signin');
    var error = params.get('error');
    if (signin || error) history.replaceState(null, '', location.pathname);
    if (signin === 'expired' || error) {
      var notice = $('#page-notice');
      setActionStatus(
        notice,
        signin === 'expired' || error === 'link_expired'
          ? 'That sign-in link expired or was already used. Request a new one to continue.'
          : 'That sign-in link didn\u2019t work. Request a new one to continue.',
        'error'
      );
      openSignIn($('#catalog-signin-guest .inline-link'));
    }
  }

  // ═════════════════════════════════════════════════════════════════════════
  // ACCOUNT PAGE
  // ═════════════════════════════════════════════════════════════════════════
  function initAccountPage() {
    var signout = $('#signout-button');
    if (signout) signout.addEventListener('click', signOut);
    refreshState(false).then(function () {
      return handleAccountQuery();
    });
  }

  function showAccountNotice(message, tone, action) {
    var notice = $('#account-notice');
    if (!notice) return;
    notice.dataset.kind = 'local';
    setActionStatus(notice, message, tone, action);
  }

  async function retryAccount() {
    var loading = $('#account-loading');
    if (loading) loading.hidden = false;
    var notice = $('#account-notice');
    if (notice) { clearActionStatus(notice); delete notice.dataset.kind; }
    await refreshState(false);
  }

  function updateAccountUI() {
    var loading = $('#account-loading');
    var guest = $('#account-guest');
    var member = $('#account-member');
    var notice = $('#account-notice');
    if (loading) loading.hidden = true;

    if (state.apiError) {
      if (guest) guest.hidden = false;
      if (member) member.hidden = true;
      if (notice) notice.dataset.kind = 'api';
      setActionStatus(notice, 'We couldn\u2019t reach the account service just now. Check your connection and try again.', 'error', {
        label: 'Retry',
        run: function () { retryAccount(); }
      });
      return;
    }

    if (notice && notice.dataset.kind === 'api') { clearActionStatus(notice); delete notice.dataset.kind; }

    if (state.authenticated) {
      if (guest) guest.hidden = true;
      if (member) member.hidden = false;
      var emailEl = $('#account-member-email');
      if (emailEl) emailEl.textContent = state.email;
      renderLibrary();
    } else {
      if (member) member.hidden = true;
      if (guest) guest.hidden = false;
      var list = $('#owned-list');
      if (list) list.replaceChildren();
      var empty = $('#owned-empty');
      if (empty) empty.hidden = true;
    }
  }

  async function signOut() {
    var btn = $('#signout-button');
    if (!btn || btn.disabled) return;
    var label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Signing out\u2026';
    try {
      var out = await jsonFetch(API.logout, { method: 'POST', body: '{}' });
      if (!out.res.ok) throw new Error('logout ' + out.res.status);
      state.authenticated = false;
      state.email = '';
      state.owned = new Set();
      state.entitlements = [];
      updateAccountUI();
      showAccountNotice('Signed out. Sign back in any time to reach your masters.', 'success');
      var input = $('#account-email');
      if (input && !$('#account-guest').hidden) {
        try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
      }
    } catch (e) {
      showAccountNotice('We couldn\u2019t sign you out just now. Try again.', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  }

  function libraryItemHtml(r, ent) {
    var ownedDate = ent ? fmtDate(ent.paidAt) : '';
    var paid = ent ? fmtMoney(ent.amountCents, ent.currency || DATA.currency) : '';
    var byline = [r.artistName, r.typeLabel + ' \u00b7 ' + r.year, ownedDate ? 'Owned ' + ownedDate : '', paid]
      .filter(Boolean).join(' \u00b7 ');
    var tracks = (r.tracks || []).map(function (t) {
      return '<li class="library-track">' +
        '<span class="library-track__num" aria-hidden="true">' + escHtml(t.indexLabel) + '</span>' +
        '<span class="library-track__title">' + escHtml(t.title) + '</span>' +
        '<span class="library-track__dur">' + escHtml(t.durationLabel) + '</span>' +
        '<a class="library-track__dl" href="' + escHtml(API.track(r.id, t.id)) + '?download=1" aria-label="Download ' + escHtml(t.title) + ' (MP3)">' +
        ICON_DOWNLOAD + '<span>Download</span></a>' +
        '</li>';
    }).join('');

    return '<article class="library-item">' +
      '<div class="library-item__cover">' +
        '<a class="sleeve is-owned" href="' + escHtml(r.url) + '" tabindex="-1" aria-hidden="true" data-release-id="' + escHtml(r.id) + '">' +
          '<span class="sleeve__wrap">' +
            '<img class="sleeve__art" src="' + escHtml(r.cover) + '" alt="" width="600" height="600" loading="lazy" decoding="async">' +
            '<span class="sleeve__plastic" aria-hidden="true"></span>' +
            '<span class="sleeve__crimp" aria-hidden="true"></span>' +
            '<span class="sleeve__seal" aria-hidden="true">SEALED</span>' +
          '</span>' +
        '</a>' +
      '</div>' +
      '<div class="library-item__body">' +
        '<p class="meta-line"><span>' + escHtml(r.typeLabel) + '</span><span class="dot" aria-hidden="true">\u00b7</span><span>' + escHtml(r.year) + '</span> ' +
          '<span class="owned-chip">' + ICON_CHECK + '<span>Owned</span></span></p>' +
        '<h3 class="library-item__title"><a href="' + escHtml(r.url) + '">' + escHtml(r.title) + '</a></h3>' +
        '<p class="library-item__byline">' + escHtml(byline) + '</p>' +
        (tracks ? '<ul class="library-tracks">' + tracks + '</ul>' : '') +
        '<div class="library-item__actions">' +
          '<a class="btn btn--ghost btn--sm" href="' + escHtml(r.url) + '?listen=1">Listen to the full tracks</a>' +
        '</div>' +
      '</div>' +
    '</article>';
  }

  function extraItemHtml(id, ent) {
    var title = (ent && ent.productName) || id;
    return '<article class="library-item library-item--bare">' +
      '<div class="library-item__body">' +
        '<p class="meta-line">OWNED</p>' +
        '<h3 class="library-item__title">' + escHtml(title) + '</h3>' +
        '<p class="library-item__note">This release is in your account but isn\u2019t in the current catalog. Check your receipt for details.</p>' +
      '</div>' +
    '</article>';
  }

  function renderLibrary() {
    var list = $('#owned-list');
    var empty = $('#owned-empty');
    if (!list || !empty) return;

    var entByRelease = new Map();
    (state.entitlements || []).forEach(function (e) {
      if (e && e.releaseId) entByRelease.set(e.releaseId, e);
    });
    var known = DATA.releases.filter(function (r) { return state.owned.has(r.id); });
    var knownIds = new Set(DATA.releases.map(function (r) { return r.id; }));
    var extraIds = Array.from(state.owned).filter(function (id) { return !knownIds.has(id); });

    if (!known.length && !extraIds.length) {
      list.replaceChildren();
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    var html = known.map(function (r) { return libraryItemHtml(r, entByRelease.get(r.id)); }).join('') +
      extraIds.map(function (id) { return extraItemHtml(id, entByRelease.get(id)); }).join('');
    list.innerHTML = html;
  }

  async function handleAccountQuery() {
    var params = new URLSearchParams(location.search);
    var error = params.get('error');
    var signin = params.get('signin');
    if (error || signin) history.replaceState(null, '', location.pathname);
    if (!error && !signin) return;
    var expired = error === 'link_expired' || signin === 'expired';
    showAccountNotice(
      expired
        ? 'That sign-in link expired or was already used. Request a new one below.'
        : 'That sign-in link didn\u2019t work. Request a new one below.',
      'error'
    );
    var guest = $('#account-guest');
    var input = $('#account-email');
    if (input && guest && !guest.hidden) {
      try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
    }
  }

  // ── visibility refresh: pick up a sign-in that happened in another tab ────
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') return;
    if (!state.loaded || state.apiError) return;
    if (page !== 'release' && page !== 'catalog' && page !== 'account') return;
    if (Date.now() - (state.lastAt || 0) < 20000) return;
    refreshState(true).catch(function () { /* keep the last known state */ });
  });

  // ── boot ─────────────────────────────────────────────────────────────────
  bindDialogs();
  bindSignInForms();

  if (page === 'release') {
    if (release) initReleasePage();
  } else if (page === 'catalog') {
    initCatalogPage();
  } else if (page === 'account') {
    initAccountPage();
  }
})();
