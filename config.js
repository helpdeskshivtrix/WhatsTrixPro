/* WhatsTrix settings you may want to change. Edit here, commit, then bump VERSION in sw.js. */
window.WT_CONFIG = {
  // Address of your push server (see push-server/README.md), for example 'https://whatstrix-push.onrender.com'.
  // Leave empty to keep background push off. Messages and calls still work while the app is open.
  PUSH_URL: '',

  // Access code. Empty = the current time as HHMM (24 h) on the device clock, for example 1250 at 12:50.
  // Put a fixed code between the quotes (for example '1250') to use that instead.
  ACCESS_FIXED: '',

  // Where the "credit" link on the start-up screen goes.
  CREDIT_URL: 'https://helpdeskshivtrix.github.io/HomePage/',

  // Cloudflare Worker + D1 backend API endpoint for auth, 45-day retention & auto-sync.
  CF_API_URL: 'https://whatstrixpro.helpdesk-shivtrix-co-in.workers.dev/api'
};
