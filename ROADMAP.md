# AB Jarvis Roadmap

Goal: one personal assistant that follows AB across Windows PC, Mac, and phone,
with futuristic and daily-useful features. Free tools only, no purchases.
Privacy first: nothing syncs or connects without AB's approval, and every
device gets its own permissions.

Status: v1 live page https://abrarai-dev.github.io/ab-jarvis/ was verified
live on Dec 13, 2026 evening, after an earlier 404 while Pages was still
coming up.

## Phase 1 — Local-first web app / PWA (built)

One web app that runs in any modern browser on Windows, macOS, and phone,
and can be installed as a PWA (manifest + service worker, offline app shell).

Working now, stored only in that browser's localStorage:

- Morning lines and a spoken morning brief (from saved Jarvis data only)
- Tasks, reminders, notes / content ideas
- Money tracker (manual entries only, no bank connection)
- Health reminders
- Home / commute / office modes
- Voice commands where the browser supports speech recognition
  (best in Chrome/Edge; typed commands always work) and speech output
- Device registry with per-device permission toggles
  (a local record of intended permissions — devices are not connected yet)
- Export / import JSON to move the same data between Windows, Mac, and phone
  by hand today

Not connected yet, shown as placeholders in the app: calendar, email summary,
files search, smart home. No fake data is presented as real.

### Phase 1b — Automatic sync account (needs AB approval to create)

To make Windows, Mac, and phone update each other automatically, Jarvis needs
a small sync backend. Free options to evaluate together before creating
anything:

- **Supabase free tier** — Postgres + auth + row-level security. Good fit:
  one row per item, per-user access rules, realtime updates.
- **Firebase free tier (Spark)** — Firestore + auth, realtime sync built in.
  Watch free-tier read/write limits.
- **Local-only alternative** — keep export/import, or sync the JSON file
  through a folder AB already trusts. No new account at all.

Rules whichever is chosen: AB approves the account creation, free tier only,
no card required, per-device permission checks enforced on the server (not
just hidden in the UI), export/delete-my-data always available, and
confidential work data stays out until AB explicitly allows a category.

## Phase 2 — Windows / macOS companion

A small desktop companion so Jarvis can do things a browser tab cannot:

- Approach: wrap the same web UI (e.g. Tauri or Electron, both free/open
  source; Tauri gives much smaller installers) so Windows and Mac share one
  codebase with the PWA.
- Native abilities, each behind its own permission prompt:
  - Background reminders / notifications
  - Files search only inside folders AB picks, one folder at a time
  - Global hotkey to summon Jarvis; start-on-login optional
  - Calendar/email summaries only after AB connects those accounts and
    approves read-only access
- Unsigned builds will trigger SmartScreen (Windows) / Gatekeeper (macOS)
  warnings; code-signing certificates cost money, so they stay out unless
  AB approves a purchase later.

## Phase 3 — Phone voice call interface

- Step 1 (free): a browser/PWA "call Jarvis" screen — tap, talk, Jarvis
  answers out loud, like a call but inside the app. Works over data/Wi-Fi,
  no phone number involved.
- Step 2 (only with approval): a real phone number AB can dial. Telephony
  providers (e.g. Twilio and similar) charge per minute and for the number,
  so this needs a provider choice, a written cost check, and AB's explicit
  approval before anything is bought or connected. No purchases by default.
- Reminder rule (AB, Dec 13, 2026): remind AB about a real phone-number
  call to Jarvis only after Jarvis is fully built and in regular use, when
  it is worth checking provider and cost. Not now, and no provider purchase
  without his approval.

## Later

- Smart home: only devices AB names, one approval per device/service.
- Smarter briefs: calendar + email + tasks combined, once those connections
  are approved.
- Content ideas pipeline: capture by voice anywhere, review in one list.

## Privacy and permissions model

- Local-first: data lives on the device until AB turns sync on.
- Per-device permissions: tasks, reminders, notes, money, health, voice can
  each be allowed or denied per device (money defaults to off for new
  devices). In Phase 1 these toggles are a local record; from Phase 1b they
  must be enforced by the sync backend.
- Least access: read-only where possible, folder-by-folder for files,
  account-by-account for calendar/email.
- No confidential council/member/donor/youth data in Jarvis, and no
  credentials stored in the app or repo, ever.
- AB can export everything as JSON and delete local data by clearing the
  browser storage for the site.

## Google Voice idea (AB, Dec 13, 2026) — investigated, parked

- AB asked whether Jarvis could connect to the Google Voice number on his
  Abrar Shariff Mohammed Gmail account for direct calls and messaging.
- Finding: Google Voice has no public developer API for programmable
  calls or SMS on a personal account. It is a user-facing app/website, so
  Jarvis cannot officially place/answer calls or send/receive texts
  through it.
- Free official routes that do exist: call forwarding to linked numbers
  or voicemail, custom voicemail greetings/screening, voicemail
  transcripts by email, and missed-call email alerts. Those could feed
  Jarvis summaries later (e.g. voicemail transcript emails), but they do
  not make Jarvis answer the call live.
- Browser automation of voice.google.com to fake an API is not used:
  it risks account restrictions and breaks easily. Account safety first.
- Real programmable calling/messaging stays in Phase 3 Step 2: compare
  providers (Twilio and similar), written cost check, AB approval before
  any purchase. Reminder rule above still applies: only raise it after
  Jarvis is fully built and in regular use, when it is worth the cost.
