/* Hide the donation section when the visitor chose "No thanks" on the form.
   Loaded in the head so the section is hidden before first paint. */
(function () {
  'use strict';
  try {
    var donate = new URLSearchParams(window.location.search).get('donate');
    if (donate === '0' || donate === 'no') {
      document.documentElement.setAttribute('data-donate', 'no');
    }
  } catch (error) { /* default: show the optional donation section */ }
})();
