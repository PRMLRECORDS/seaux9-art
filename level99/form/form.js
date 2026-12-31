/* Full-viewport 9Squad form host.
   The HeyForm page fills the screen. Each visit gets a random token that is
   passed into the form as the hidden `session` field. HeyForm's webhook tells
   the Worker when that token is submitted; this page polls for it, then goes
   to the Level 99 page with the visitor's donate choice. */
(function () {
  'use strict';

  var FAN_FORM = 'https://forms.prmlrecords.com/form/L4hFRO8K';
  var WELCOME = 'https://seaux9.art/level99/welcome/';
  var POLL_MS = 1200;
  var POLL_LIMIT_MS = 20 * 60 * 1000;

  function cleanCode(value) {
    var code = String(value || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
    return code || 'level99';
  }

  function makeToken() {
    var bytes = new Uint8Array(16);
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      window.crypto.getRandomValues(bytes);
    } else {
      for (var i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    var out = '';
    for (var j = 0; j < bytes.length; j += 1) out += bytes[j].toString(16).padStart(2, '0');
    return out;
  }

  var params = new URLSearchParams(window.location.search);
  var source = cleanCode(params.get('src') || params.get('nfc') || 'level99');
  var token = makeToken();
  var formUrl = FAN_FORM + '?source=nfc_tap&nfc=' + encodeURIComponent(source) + '&session=' + token;
  var statusUrl = '/api/seaux9/form-status?token=' + token;

  var frame = document.getElementById('fan-form');
  var loading = document.getElementById('form-loading');
  var fallback = document.getElementById('form-fallback');
  var direct = document.getElementById('form-direct-link');

  function hideLoading() {
    if (loading) loading.classList.add('is-hidden');
    if (fallback) fallback.hidden = true;
  }

  function welcomeUrl(donate) {
    if (donate === true) return WELCOME + '?donate=1';
    if (donate === false) return WELCOME + '?donate=0';
    return WELCOME;
  }

  var finished = false;
  var startedAt = Date.now();
  var timer = null;

  function finish(donate) {
    if (finished) return;
    finished = true;
    if (timer) window.clearTimeout(timer);
    window.location.replace(welcomeUrl(donate));
  }

  function poll() {
    if (finished) return;
    if (Date.now() - startedAt > POLL_LIMIT_MS) return;
    window.fetch(statusUrl, { cache: 'no-store', headers: { accept: 'application/json' } })
      .then(function (response) { return response.ok ? response.json() : null; })
      .then(function (data) {
        if (data && data.done === true) {
          finish(data.donate);
          return;
        }
        if (!finished) timer = window.setTimeout(poll, POLL_MS);
      })
      .catch(function () {
        if (!finished) timer = window.setTimeout(poll, POLL_MS * 2);
      });
  }

  if (frame) {
    if (frame.getAttribute('src') !== formUrl) frame.setAttribute('src', formUrl);
    frame.addEventListener('load', function () {
      hideLoading();
      poll();
    });
    window.setTimeout(function () {
      if (loading && !loading.classList.contains('is-hidden') && fallback) fallback.hidden = false;
    }, 12000);
  }
  if (direct) direct.setAttribute('href', formUrl);

  /* A backgrounded tab throttles timers; check as soon as it is visible again. */
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && !finished && timer) {
      window.clearTimeout(timer);
      poll();
    }
  });
})();
