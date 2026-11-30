# IDEA ERP Lite PWA

This folder contains a standalone, installable browser version of the IDEA ERP Lite Android app. It uses the same Google Apps Script `/exec` endpoint and action names as the Android client; backend files and the Android project are unchanged.

## Run and deploy

Serve this folder from an HTTPS origin (or `localhost` during development). Service workers and PWA installation require HTTPS. For local preview, run any static file server with this folder as its document root and open `index.html`.

Set `API_URL` in `site-config.js` to the existing Apps Script web app deployment if that deployment changes. The browser client sends JSON as `text/plain;charset=UTF-8`, matching the existing web integration pattern and avoiding a JSON preflight request.

The shell and static assets are available offline after the first successful load. Login, reports, libraries, summaries, task schedules, and administrative actions still require a network connection to Apps Script. API responses and session data are not cached by the service worker; the session token is kept in `sessionStorage` and clears when the browser session ends.
