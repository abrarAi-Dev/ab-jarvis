# AB Jarvis local Wi-Fi hub (Phase 2)

One computer at home runs Jarvis for the whole house. Phone and laptops on
the same home Wi-Fi open it by local address. Data stays on that computer.
No internet, no account, no purchases. It works offline as long as the
home Wi-Fi router is on.

The live web version (https://abrarai-dev.github.io/ab-jarvis/) and the
optional Supabase sync stay exactly as they are. The hub is a separate,
private way to run Jarvis at home.

## What you need

- One Windows PC or Mac that stays at home, connected to home Wi-Fi.
- Node.js (free) on that computer: https://nodejs.org , LTS version.
  The start scripts check for it and tell you if it is missing.
- Phone or laptop on the same home Wi-Fi.

## Start the hub

On the home computer, open the `ab-jarvis` folder, then:

- Windows: double-click `hub\start-windows.bat`.
  If Windows Firewall asks, allow Node.js on **Private** networks only.
- Mac: double-click `hub/start-mac.command`.
  First time, macOS may block it: right-click the file, choose Open,
  then Open again. That is normal for an unsigned free script.
- Linux: run `bash hub/start-linux.sh`.

Keep that window open while using Jarvis. Stop the hub anytime with
Ctrl+C in that window, or just close it.

## Open Jarvis on the phone

The hub window prints lines like:

```
Open Jarvis on phone / other laptop (same home Wi-Fi):
  http://192.168.1.20:8787/
Pairing PIN for new devices: 123456
```

1. On the phone, join the same home Wi-Fi.
2. Type that address into the phone browser exactly as printed.
   If the free `qrencode` tool is installed on the computer, the hub also
   prints a QR code the phone camera can scan. Typing works either way.
3. Jarvis opens. Add it to the home screen if you want an app icon.

The address can change if the router gives the computer a new one.
If the phone cannot connect, look at the hub window again and use the
address it prints now.

## Pairing and devices (security)

- The hub API (reading and saving Jarvis state on the hub) requires
  pairing. A new device pairs with the 6-digit PIN shown in the hub
  window: `POST /api/pair` with `{"pin": "123456", "deviceName": "AB phone"}`.
  It receives its own random token. Only a hash of the token is stored.
- A fresh PIN is generated every time the hub starts, so pairing only
  works while you can see the hub window. Paired devices stay paired
  across restarts.
- Wrong PIN tries are rate-limited: 5 failures from one device locks
  pairing for 10 minutes.
- List paired devices: `GET /api/devices` with header
  `X-Jarvis-Pin: <current PIN>` or a paired device token.
- Revoke a lost or old device: `POST /api/devices/revoke` with
  `{"pin": "<current PIN>", "deviceId": "<id from the list>"}`.
  Its token stops working immediately.

Honest status: the hub server, pairing, state API, and revoke are built
and tested. The in-app "connect to local hub" button inside Jarvis is
the next step, so today the hub serves the app at home and the API is
ready, while the app itself still saves in each browser (and Supabase
sync still works if you signed in). Nothing existing was changed or
broken to add the hub.

## Where data lives, backup, delete

- Jarvis state: `hub/data/state.json` on the home computer.
- Paired devices (token hashes only): `hub/data/devices.json`.
- Back up by copying the `hub/data/` folder somewhere safe.
- Delete everything by stopping the hub and deleting `hub/data/`.
- `hub/data/` is gitignored. It is never committed or pushed.

## Encrypted local traffic (optional HTTPS)

Default is plain HTTP on your trusted home Wi-Fi. The API still needs
the PIN and token, but traffic itself is not encrypted.

For encryption, start with HTTPS:

- Windows: `node hub\server.js --https`
- Mac/Linux: `node hub/server.js --https`

The hub creates a self-signed certificate in `hub/data/` (needs the free
`openssl` tool, already present on Mac and most Linux; on Windows use
Git Bash or install OpenSSL free). Browsers will warn "not private"
because the certificate is self-made, not from a public authority.
On your own home network that warning is expected: choose Advanced,
then Proceed. Traffic is encrypted after that.

## Security rules, always

- Home Wi-Fi only. Never port-forward the hub, never expose it to the
  internet, never run it on public or office Wi-Fi you do not control.
- Only pair your own devices. Revoke any device you lose or sell.
- The PIN is shown only in the hub window. Do not share screenshots of it.
- Keep confidential work data out of Jarvis, same as always.

## Offline behavior

The hub needs no internet. If the internet is down but home Wi-Fi is up,
Jarvis still opens on every device at home. If the home computer sleeps
or the hub is stopped, devices cannot reach it until it starts again;
the live web version and each browser's saved copy still work.

## Options

- Different port: `PORT=8788 node hub/server.js`
  (Windows Command Prompt: `set PORT=8788` then `node hub\server.js`).
- Health check: open `http://<address>:8787/api/health`.
