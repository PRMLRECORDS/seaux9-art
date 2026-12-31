/* SEAUX9 / Level 99 tap page.
   The page is only a start screen. TAP TO START runs the loading sequence,
   then navigates to the full-page 9Squad HeyForm. No scrolling, no embed. */
(function () {
  'use strict';

  var FAN_FORM = 'https://forms.prmlrecords.com/form/L4hFRO8K';

  function cleanCode(value) {
    var code = String(value || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
    return code || 'level99';
  }

  var params = new URLSearchParams(window.location.search);
  var source = cleanCode(params.get('src') || params.get('nfc') || 'level99');
  var formUrl = FAN_FORM + '?source=nfc_tap&nfc=' + encodeURIComponent(source);

  /* Count the tap if a device code was supplied. No personal data is stored. */
  if (source !== 'level99' && typeof window.fetch === 'function') {
    try {
      window.fetch('/api/seaux9/tap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ src: source }),
        keepalive: true
      }).catch(function () {});
    } catch (error) { /* best effort */ }
  }

  var startHome = document.getElementById('start-home');
  var startBoot = document.getElementById('start-boot');
  var startButton = document.getElementById('start-btn');
  var bootFill = document.getElementById('boot-fill');
  var bootProgress = document.getElementById('boot-progress');
  var bootStatus = document.getElementById('boot-status');
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var started = false;

  if (!startHome || !startBoot || !startButton) return;

  var stages = [
    'Booting the frequency...',
    'Tuning the room...',
    'But first. Tell us who you are.',
    'Opening your Level 99 form...'
  ];

  function goToForm() {
    window.location.assign(formUrl);
  }

  function runBoot() {
    var duration = reduce ? 700 : 2400;
    var startedAt = (window.performance && window.performance.now) ? window.performance.now() : Date.now();
    startHome.hidden = true;
    startBoot.hidden = false;
    if (bootProgress) bootProgress.setAttribute('aria-valuenow', '0');
    if (bootFill) bootFill.style.width = '0%';
    if (bootStatus) bootStatus.textContent = stages[0];

    function frame(now) {
      var current = now || Date.now();
      var progress = Math.max(0, Math.min(1, (current - startedAt) / duration));
      var pct = Math.round(progress * 100);
      if (bootFill) bootFill.style.width = pct + '%';
      if (bootProgress) bootProgress.setAttribute('aria-valuenow', String(pct));
      if (bootStatus) bootStatus.textContent = stages[Math.min(stages.length - 1, Math.floor(progress * stages.length))];
      if (progress < 1) {
        window.requestAnimationFrame(frame);
      } else {
        window.setTimeout(goToForm, 180);
      }
    }

    window.requestAnimationFrame(frame);
  }

  startButton.addEventListener('click', function () {
    if (started) return;
    started = true;
    startButton.disabled = true;
    runBoot();
  });
})();
