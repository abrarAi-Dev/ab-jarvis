# AB Jarvis Roadmap

Goal: one personal assistant that follows AB across Windows PC, Mac, and phone,
with futuristic and daily-useful features. Free tools only, no purchases.
Privacy first: nothing syncs or connects without AB's approval, and every
device gets its own permissions.

Corrected goal (AB, Dec 17, 2026): one fixed main PC that AB carries
everywhere is the brain. All his devices connect to that PC wherever they
are on Wi-Fi, awake or asleep (commands queue on the main PC and deliver
on wake). Jarvis agent mode follows the Skydive / Agent Mode pattern
(talk, it acts on the main PC) with free tools only: allowlisted safe
actions and AB-defined routines today; free-form screen clicking needs a
vision model and is not claimed.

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

### Phase 1b — Supabase free sync (chosen by AB Dec 14, 2026; client built)

AB chose the **Supabase free tier** over Firebase free tier and local-only.
The sync client, database schema, and setup guide are built:

- [`supabase/schema.sql`](supabase/schema.sql) — one `jarvis_state` row per
  user (whole Jarvis state as JSON), Row Level Security so a signed-in user
  can only read/write their own row. Idempotent; safe to re-run.
- [`SYNC-SETUP.md`](SYNC-SETUP.md) — exact free steps AB does himself.
- Client (plain `fetch`, no libraries): paste Project URL + anon/publishable
  key + email, sign in with a 6-digit email code, pull on load, debounced
  auto-push after local changes, Sync now, sign out. Conflict rule is
  last-write-wins with an on-screen warning when both sides changed.
  Sync settings/tokens stay in each browser's localStorage and are excluded
  from JSON exports. The app refuses a pasted service_role/secret key.

**Sync is not active yet.** Creating the Supabase account/project, running
the schema, and signing in on each device are AB's steps (no account was
created for him, no purchases). Until then Jarvis remains fully local-only
with export/import. Free-tier caveats (project pausing on inactivity, email
rate limits) are documented in SYNC-SETUP.md to verify in the dashboard.

Standing rules still apply: free tier only, no card, export/delete-my-data
always available, and confidential work data stays out until AB explicitly
allows a category. Per-device permission toggles are still a local record;
server-enforced per-category permissions are a later refinement if wanted.

## Phase 2 — Local Wi-Fi hub (approved by AB Dec 15, 2026; built and wired in-app)

AB approved: one home computer runs a local server on home Wi-Fi, phone and
laptops connect by local address or QR, data stays home, offline capable,
PIN pairing, device revoke, encrypted local traffic where feasible, simple
Windows and macOS start, no purchases, security first. The live PWA and
optional Supabase sync stay intact.

Built in `hub/` (zero-dependency Node.js, no npm install):

- `hub/server.js` serves the Jarvis app from the parent folder (allowlist of
  app files only, no directory traversal) plus a local state API:
  `GET/PUT /api/state` in `hub/data/state.json` (gitignored, atomic writes,
  2 MB JSON limit), `POST /api/pair` with the 6-digit PIN shown in the
  terminal (fresh PIN every start, rate-limited), random per-device tokens
  stored only as SHA-256 hashes in `hub/data/devices.json`,
  `GET /api/devices` and `POST /api/devices/revoke` behind the admin PIN or
  a paired token. Binds 0.0.0.0:8787 (PORT/HOST env override), prints LAN
  URLs, uses a locally installed `qrencode` for a QR code if present and
  never an external QR service. Security headers on every response.
- `--https` flag: self-signed certificate via openssl for encrypted local
  traffic, with the honest browser-warning note. Default HTTP on trusted
  home Wi-Fi with PIN plus token. Never port-forward or expose to internet.
- Start scripts: `hub/start-windows.bat`, `hub/start-mac.command`,
  `hub/start-linux.sh`, each checking for free Node.js with install guidance.
- `hub/README.md` has AB's exact steps. `.gitignore` covers `hub/data/`.
- Verified Dec 15, 2026: syntax check, app page and health 200, wrong PIN
  401, pair 200, PUT/GET state with token, no-token 401, device list gated,
  traversal paths 404, revoke then token rejected 401, pairing rate limit
  429, HTTPS mode health 200. Test data cleaned up. Not pushed yet.
- In-app wiring done Dec 15, 2026 (AB approved): Jarvis section 11
  "Local hub" with address (auto-filled with the hub origin when served
  by the hub), PIN, and device name fields, Connect/pair, Sync with hub
  now, and Disconnect (revokes itself on the hub, clears the local
  token). Hub address/token/meta live in separate localStorage keys,
  never in state or exports; cleanState strips hub fields on import and
  apply. Pairing pulls first, edits push debounced, manual sync is
  pull-then-push, last-write-wins with a visible conflict note, and an
  unreachable hub keeps edits local and dirty for the next retry. An
  https page (GitHub Pages) detects the mixed-content block against an
  http hub and guides AB to open Jarvis from the hub address. The hub
  sends CORS plus private-network preflight headers so a Jarvis page
  from another origin can pair; PIN/token still guard every API call.
  Service worker cache ab-jarvis-v6, API paths never cached. Existing
  IDs, features, and Supabase sync preserved. Not pushed yet.

### Phase 2b — Anywhere mesh + agent commands (approved by AB Dec 17, 2026; built)

The main PC AB carries is the brain; every device connects to it from
anywhere, awake or asleep:

- Presence: paired devices heartbeat every 45s while Jarvis is open;
  `GET /api/devices` reports `lastSeenAt` + `online` (seen within 90s)
  and the main PC itself. Stored in `hub/data/devices.json` (token
  hashes only, as before).
- Command queue: `POST /api/commands` (target `main-pc` or a paired
  device), `GET /api/commands/pending` on wake/poll,
  `POST /api/commands/:id/ack`, history via `GET /api/commands`.
  Persisted in `hub/data/commands.json`, payload and history capped,
  commands expire after 7 days, statuses queued/delivered/done/failed.
  A sleeping device receives everything when it wakes; nothing acts on
  a sleeping device before then (hardware truth, stated plainly).
- Agent actions on the main PC, allowlist only: `open_url` (https only,
  no credentials in URL), `open_routine` (routines AB defines locally in
  gitignored `hub/routines.local.json`, example in `hub/routines.json`;
  steps are open_url/notify or a local program run with an argument
  array and no shell), `notify`, `system_status`. Unknown/sensitive
  actions rejected; no arbitrary shell from the network. Executions
  logged to capped `hub/data/agent-log.json`.
  `JARVIS_AGENT_DRY_RUN=1` records instead of launching (used in tests).
- Jarvis section 12 "Agent": target picker from presence, typed/voice
  command, quick actions (main PC status, open portfolio, open Jarvis),
  presence list, command history, heartbeat + pending poll loops while
  paired. Incoming `open_url` waits for AB's tap, never auto-opens;
  incoming `notify` shows and speaks. Existing IDs, Supabase sync, and
  hub sync preserved. Service worker cache ab-jarvis-v7.
- Anywhere reach: `hub/ANYWHERE-MESH.md` — free Tailscale personal plan
  on main PC (Windows/Mac), iPhone, and other laptops; same account,
  MagicDNS name, hub address `http://<main-pc-name>:8787` in Jarvis from
  anywhere; keep the main PC awake/plugged in; sleep queue behavior;
  honest Wake-on-LAN limits; security rules and troubleshooting.
  Never port-forward; Tailscale's private network is the only anywhere
  path.
- Honest limits: iPhone can send commands and receive notes/links on
  tap, it cannot be remote-controlled. Skydive-style screen watching
  and clicking needs a vision model (the paid part of such products);
  not claimed. First real anywhere test is AB's devices on Tailscale.

### Phase 2c — Voice ears (approved by AB Dec 17, 2026; built)

AB's idea: combine the Agent voice section with his Meta glasses /
Bluetooth headphones, or a single-ear Bluetooth device, so calling
"Jarvis" (or one tap) brings Jarvis into the ear ready for a task,
like the Meta glasses assistant. Built free on the main PC:

- `hub/voice/` Python companion: openWakeWord `hey_jarvis` wake
  detection fully offline (no API key), mic capture from the system
  default input (Meta glasses/headset when selected), chime + spoken
  "Yes, AB?" via OS TTS (Windows SAPI / macOS say), records one
  command until silence or 8s.
- Local transcription, pluggable and honest: Vosk small English model
  (optional one-time ~40 MB download) recommended, whisper.cpp
  supported, or none (recording saved, AB types the command). No
  audio leaves the PC; nothing is faked.
- Parsed commands reuse the exact Agent allowlist (system status,
  open https page, AB-defined routine, notify) and go to the hub API
  as a paired device with a locally stored token in gitignored
  `hub/voice/config.json`. Unknown phrases are refused out loud.
- Mute three ways: say "Jarvis stop listening" (Enter resumes),
  config `enabled: false`, or Ctrl+C. Window prints LISTENING/MUTED;
  log keeps events and labels, never audio.
- `hub/VOICE-EARS.md`: pair Meta glasses to Windows/Mac as a headset
  (fold arms, hold capture 5s, Bluetooth pair, set default input +
  output), any earbud/headphones the same, setup/start scripts,
  troubleshooting, Bluetooth range limit (near the main PC; phone +
  Tailscale mesh away from it). Random earbuds cannot really be
  reprogrammed and do not need to be: they are ears, the wake word
  lives on the PC. Programmable earpiece dev kits (e.g. QuickComm,
  about $200) noted as a paid later option, AB approval first.
- Honest limit: code- and parser-verified here; first real test is
  AB's glasses + mic on his main PC. Not Skydive screen control.

Later Phase 2 companion ideas (not built): a small desktop companion so
Jarvis can do things a browser tab cannot:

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
  devices). These toggles are currently a local record; the sync backend
  enforces per-user access (RLS), and per-category enforcement can be added
  later if AB wants it.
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

## Design reference (AB, Dec 14, 2026)

- Sean - UX Designer reel (facebook.com/reel/2352198528958880): premium
  Claude-built portfolio website showcase. Pattern applied to Jarvis on
  Dec 14, 2026 (AB: "Do for both", Jarvis and portfolio): cinematic hero
  with the morning lines, glass cards, refined gold/navy palette, numbered
  sections, reveal-on-scroll, polished controls, reduced-motion support.
  Pattern only; none of the creator's assets/text/branding were used. All
  existing IDs, sync, modes, voice, and localStorage behavior preserved;
  service worker cache bumped to ab-jarvis-v4. Pushed live Dec 14, 2026
  (commit 65dd91f).
- Marcelo Design X reel (facebook.com/reel/1768135230901687, "STOP designing
  the same boring hero sections"), shared by AB Dec 14, 2026: pattern applied
  to the Jarvis hero only, making it distinctive and editorial with oversized
  stacked typography, an asymmetric offset layout, a vertical side label, and
  the orb and morning-lines panel layered behind/over the type. Pattern only;
  none of the creator's assets/text/branding were used. Every ID, feature,
  sync behavior, and app.js logic preserved; service worker cache bumped to
  ab-jarvis-v5. Built locally, not yet pushed.
