# AB Jarvis

Original browser assistant by Abrar Shariff Mohammed, built to follow AB
across Windows PC, Mac, and phone in phases. Free tools only, privacy first.

Live page: https://abrarai-dev.github.io/ab-jarvis/
(v1 verified live Dec 13, 2026 evening)

## What works now (Phase 1, local-first PWA)

- Morning lines and a spoken morning brief from your saved Jarvis data
- Tasks, reminders, notes / content ideas
- Money tracker (manual entries only, no bank connection)
- Health reminders
- Home / commute / office modes
- Voice commands where the browser supports them (best in Chrome/Edge),
  typed commands everywhere, and speech output
- Device registry with per-device permission toggles (a local record of the
  permissions you intend — devices are not connected or synced yet)
- Export / import JSON to carry the same data between Windows, Mac, and phone
- Installable PWA with an offline app shell (manifest + service worker)

Everything is stored in that browser's localStorage. Nothing is uploaded.

## Not connected yet

Calendar, email summary, files search, and smart home are placeholders in
the app, clearly marked not connected. Automatic account sync, Windows/macOS
companion apps, and the phone voice-call interface are planned in
[ROADMAP.md](ROADMAP.md). A real phone-number call would need an approved
provider and a cost check first — no purchases by default.

## Run it locally

Serve this folder with any static file server, for example:

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000/ . All paths are relative, so the same files
work at a domain root or under a GitHub Pages subpath such as `/ab-jarvis/`.

Credits: concept found via Luke Builds AI.
