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

  /* Game start screen: start -> boot -> welcome -> 9Squad form. */
  var startScreen = document.getElementById('start-screen');
  if (startScreen) {
    var startHome = document.getElementById('start-home');
    var startBoot = document.getElementById('start-boot');
    var startWelcome = document.getElementById('start-welcome');
    var startButton = document.getElementById('start-btn');
    var enterButton = document.getElementById('enter-btn');
    var replayButton = document.getElementById('replay-btn');
    var bootFill = document.getElementById('boot-fill');
    var bootProgress = document.getElementById('boot-progress');
    var bootStatus = document.getElementById('boot-status');
    var pageRegions = document.querySelectorAll('.l99-head, main, .l99-foot, .skip-link');
    var bootTimer = 0;
    var bootStages = [
      'Booting the frequency...',
      'Syncing the 9Squad...',
      'Tuning the room...',
      'Level 99 is ready.'
    ];

    function setPageInert(state) {
      Array.prototype.forEach.call(pageRegions, function (region) {
        if (state) region.setAttribute('inert', '');
        else region.removeAttribute('inert');
      });
    }

    function showStart() {
      startHome.hidden = false;
      startBoot.hidden = true;
      startWelcome.hidden = true;
      startScreen.hidden = false;
      document.body.classList.add('l99-locked');
      setPageInert(true);
      document.documentElement.style.scrollBehavior = 'auto';
      window.scrollTo(0, 0);
      if (startButton) startButton.focus();
    }

    function hideStart() {
      startScreen.hidden = true;
      document.body.classList.remove('l99-locked');
      setPageInert(false);
      document.documentElement.style.scrollBehavior = '';
    }

    function goToForm(instant) {
      hideStart();
      var join = document.getElementById('join');
      var heading = document.getElementById('join-title');
      if (join) join.scrollIntoView({ behavior: instant || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'auto' : 'smooth', block: 'start' });
      if (heading) {
        window.setTimeout(function () {
          try { heading.focus({ preventScroll: true }); } catch (error) { heading.focus(); }
        }, instant ? 0 : 450);
      }
    }

    function finishBoot() {
      startBoot.hidden = true;
      startWelcome.hidden = false;
      if (bootFill) bootFill.style.width = '100%';
      if (enterButton) enterButton.focus();
    }

    function runBoot() {
      var duration = reduce ? 260 : 1600;
      var started = window.performance && window.performance.now ? window.performance.now() : Date.now();
      if (bootProgress) bootProgress.setAttribute('aria-valuenow', '0');
      if (bootFill) bootFill.style.width = '0%';
      if (bootStatus) bootStatus.textContent = bootStages[0];

      function frame(now) {
        var current = now || Date.now();
        var progress = Math.max(0, Math.min(1, (current - started) / duration));
        var pct = Math.round(progress * 100);
        if (bootFill) bootFill.style.width = pct + '%';
        if (bootProgress) bootProgress.setAttribute('aria-valuenow', String(pct));
        if (bootStatus) bootStatus.textContent = bootStages[Math.min(bootStages.length - 1, Math.floor(progress * bootStages.length))];
        if (progress < 1) {
          bootTimer = window.requestAnimationFrame(frame);
        } else {
          finishBoot();
        }
      }

      if (startBoot) {
        window.requestAnimationFrame(frame);
      } else {
        finishBoot();
      }
    }

    if (startButton) {
      startButton.addEventListener('click', function () {
        if (bootTimer) window.cancelAnimationFrame(bootTimer);
        startHome.hidden = true;
        startBoot.hidden = false;
        startWelcome.hidden = true;
        runBoot();
      });
    }
    if (enterButton) {
      enterButton.addEventListener('click', function () { goToForm(false); });
    }
    if (replayButton) {
      replayButton.addEventListener('click', function () {
        if (bootTimer) window.cancelAnimationFrame(bootTimer);
        startWelcome.hidden = true;
        startBoot.hidden = true;
        startHome.hidden = false;
        var coin = document.querySelector('.l99-coin');
        if (coin) {
          coin.style.animation = 'none';
          void coin.offsetWidth;
          coin.style.animation = '';
        }
        if (startButton) startButton.focus();
      });
    }
    Array.prototype.forEach.call(document.querySelectorAll('[data-skip-intro]'), function (link) {
      link.addEventListener('click', function (event) {
        event.preventDefault();
        goToForm(false);
      });
    });

    var skipStart = params.get('skip') === '1' || window.location.hash === '#join';
    if (skipStart) {
      hideStart();
    } else {
      showStart();
    }
  }
})();
