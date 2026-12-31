/* SEAUX9 / LEVEL 99 invite.
   Reads the NFC source code, passes it into HeyForm hidden fields, counts the
   tap, and drives the 3D tilt. No third-party scripts. */
(function () {
  'use strict';

  var FAN_FORM = 'https://forms.prmlrecords.com/form/L4hFRO8K';
  var BOOKING_FORM = 'https://forms.prmlrecords.com/form/LMX1doJX';

  function cleanCode(value) {
    var code = String(value || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
    return code || 'level99';
  }

  var params = new URLSearchParams(window.location.search);
  var source = cleanCode(params.get('src') || params.get('nfc') || 'level99');
  var query = 'source=nfc_tap&nfc=' + encodeURIComponent(source);
  var fanUrl = FAN_FORM + '?' + query;
  var bookingFallback = BOOKING_FORM + '?source=level99&nfc=' + encodeURIComponent(source);

  Array.prototype.forEach.call(document.querySelectorAll('[data-fan-link]'), function (link) {
    link.setAttribute('href', fanUrl);
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-booking-link]'), function (link) {
    link.setAttribute('href', bookingFallback);
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-invite-code]'), function (el) {
    el.textContent = source === 'level99' ? 'LEVEL 99' : source.replace(/[-_]+/g, ' ').toUpperCase();
  });

  /* Record a non-personal tap count for the private invite link. */
  if (source !== 'level99' && typeof window.fetch === 'function') {
    try {
      window.fetch('/api/seaux9/tap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ src: source }),
        keepalive: true
      }).catch(function () {});
    } catch (error) { /* counter is best effort */ }
  }

  /* Load the HeyForm with the invite code attached. */
  var frame = document.getElementById('fan-form');
  var shell = document.getElementById('form-shell');
  var loading = document.getElementById('form-loading');
  if (frame) {
    if (frame.getAttribute('src') !== fanUrl) frame.setAttribute('src', fanUrl);
    var loaded = false;
    frame.addEventListener('load', function () {
      loaded = true;
      if (shell) shell.classList.add('is-loaded');
    });
    window.setTimeout(function () {
      if (!loaded && loading) {
        loading.textContent = 'Still loading. You can open the 9Squad form in a new tab below.';
      }
    }, 12000);
  }

  /* Motion control: the ticker is the only continuous animation. */
  var motionButton = document.getElementById('motion-toggle');
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var paused = !!reduce;

  function applyMotion() {
    document.body.classList.toggle('motion-paused', paused);
    if (motionButton) {
      motionButton.setAttribute('aria-pressed', paused ? 'true' : 'false');
      motionButton.textContent = paused ? 'Play motion' : 'Pause motion';
    }
  }

  if (motionButton) {
    motionButton.hidden = false;
    applyMotion();
    motionButton.addEventListener('click', function () {
      paused = !paused;
      applyMotion();
    });
  } else if (paused) {
    document.body.classList.add('motion-paused');
  }

  /* Pointer-driven 3D tilt on the hero artwork. User driven only. */
  var zone = document.querySelector('[data-tilt-zone]');
  var finePointer = window.matchMedia && window.matchMedia('(pointer: fine)').matches;
  if (zone && finePointer) {
    var raf = 0;
    var nextX = 0;
    var nextY = 0;
    function paintTilt() {
      raf = 0;
      zone.style.setProperty('--tilt-x', nextX.toFixed(2) + 'deg');
      zone.style.setProperty('--tilt-y', nextY.toFixed(2) + 'deg');
    }
    zone.addEventListener('pointermove', function (event) {
      if (paused) return;
      var rect = zone.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var px = (event.clientX - rect.left) / rect.width - 0.5;
      var py = (event.clientY - rect.top) / rect.height - 0.5;
      nextX = Math.max(-7, Math.min(7, py * -12));
      nextY = Math.max(-10, Math.min(10, px * 16));
      if (!raf) raf = window.requestAnimationFrame(paintTilt);
    });
    zone.addEventListener('pointerleave', function () {
      nextX = 0;
      nextY = 0;
      if (!raf) raf = window.requestAnimationFrame(paintTilt);
    });
  }
})();
