# AB Jarvis

Original browser assistant by Abrar Shariff Mohammed, built to follow AB
across Windows PC, Mac, and phone in phases. Free tools only, privacy first.

Live page: https://abrarai-dev.github.io/ab-jarvis/
(v1 verified live Dec 13, 2026 evening)

## What works now (Phase 1 + 1b, local-first PWA)

- Morning lines and a spoken morning brief from your saved Jarvis data
- Tasks, reminders, notes / content ideas
- Money tracker (manual entries only, no bank connection)
- Health reminders
- Home / commute / office modes
- Voice commands where the browser supports them (best in Chrome/Edge),
  typed commands everywhere, and speech output
- Device registry with per-device permission toggles (a local record of the
  permissions you intend for each device)
- **Supabase sync (Phase 1b, built, off until you connect it):** email-code
  sign-in, pull on load, debounced auto-push after changes, Sync now, and
  last-write-wins conflict reporting. AB chose Supabase free tier on
  Dec 14, 2026. Creating the Supabase account/project is AB's own step —
  see [SYNC-SETUP.md](SYNC-SETUP.md) and
  [`supabase/schema.sql`](supabase/schema.sql). Until that setup is done,
  sync is not active and nothing is uploaded.
- Export / import JSON to carry the same data between Windows, Mac, and
  phone (exports never include sync settings or tokens)
- Installable PWA with an offline app shell (manifest + service worker)

Everything is stored in that browser's localStorage first. Data uploads only
to AB's own Supabase project, only after he connects sync and signs in.

## Not connected yet

Calendar, email summary, files search, and smart home are placeholders in
the app, clearly marked not connected. Windows/macOS companion apps and the
phone voice-call interface are planned in [ROADMAP.md](ROADMAP.md). A real phone-number call would need an approved
provider and a cost check first — no purchases by default.

## Main PC hub + anywhere mesh + agent (Phase 2/2b, built Dec 15–17, 2026)

AB's fixed main PC, the one he carries everywhere, is the brain. It runs
the Jarvis hub; phone and other laptops connect on the same Wi-Fi at home
or from anywhere through his private Tailscale network. Data stays on the
main PC. PIN pairing, per-device tokens, device revoke, presence
(online/last seen), a command queue for sleeping devices (delivered on
wake, kept 7 days), and allowlisted agent actions on the main PC
(open https page, AB-defined routine, notify, system status — never
arbitrary shell) are built in. Exact steps: [hub/README.md](hub/README.md)
and [hub/ANYWHERE-MESH.md](hub/ANYWHERE-MESH.md). The live page and
optional Supabase sync above stay unchanged. Pair each device inside
Jarvis in the Main PC hub section with the PIN from the hub window, then
use the Agent section to send commands. Voice ears (built Dec 17, 2026):
say "Hey Jarvis" through Meta glasses / a Bluetooth headset paired to the
main PC and Jarvis answers in your ears, fully offline wake word and
local transcription, allowlisted actions only. Guide:
[hub/VOICE-EARS.md](hub/VOICE-EARS.md).

## Run it locally

Serve this folder with any static file server, for example:

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000/ . All paths are relative, so the same files
work at a domain root or under a GitHub Pages subpath such as `/ab-jarvis/`.

Credits: concept found via Luke Builds AI.
