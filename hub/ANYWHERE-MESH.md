# AB Jarvis anywhere mesh — main PC brain, every device connected

The goal (AB, Dec 17, 2026): one fixed main PC that AB carries everywhere
is the brain. Every other device connects to that PC wherever it is on
Wi-Fi, awake or asleep. Jarvis agent commands run on the main PC; commands
for a sleeping device wait on the main PC and arrive when it wakes.

At home this already works over Wi-Fi (see [README.md](README.md)). This
guide adds the anywhere part with **Tailscale**, free for personal use:
a private network only AB's own devices can join. No port forwarding,
nothing exposed to the public internet, no purchases.

## How it fits together

- **Main PC** (Windows or Mac AB carries): runs the Jarvis hub
  (`hub/start-windows.bat` or `hub/start-mac.command`) and Tailscale.
  It holds all Jarvis data, the device list, and the command queue.
- **Phone, other laptops, tablet**: Tailscale app + Jarvis in the browser,
  paired once with the PIN from the hub window.
- Each device gets a private Tailscale name like `ab-main-pc`. From any
  Wi-Fi or mobile data, Jarvis reaches the hub at
  `http://ab-main-pc:8787` (use the exact MagicDNS name Tailscale shows).
  Tailscale traffic is encrypted end to end, so plain HTTP inside it is
  fine; the hub PIN/token still guard every call.
- Devices heartbeat to the main PC every 45 seconds while Jarvis is open.
  The Agent section shows who is online and who was last seen when.
- A command sent to a sleeping device is queued on the main PC for up to
  7 days and delivered the moment that device wakes and Jarvis polls.
  Nothing can act on a truly sleeping device before it wakes — that is a
  hardware truth, not a Jarvis limit. The queue is how we respect it.

## One-time setup (free, about 15 minutes)

### 1. Tailscale on the main PC

1. Go to https://tailscale.com and create a free personal account
   (sign in with Google, Microsoft, Apple, or GitHub — AB's choice).
   Personal plan is free for up to 100 devices. Do not add a card;
   if a screen asks for payment, you are on the wrong plan.
2. Install Tailscale on the main PC (Windows or Mac download from the
   same site) and sign in with that account.
3. In the Tailscale admin page, turn on **MagicDNS** (DNS settings)
   if it is not already on. Note the main PC's name, for example
   `ab-main-pc`. Rename the device there to something clear if you like.
4. Keep the main PC awake while you want Jarvis reachable: plugged in,
   sleep set to Never while plugged in (Windows: Settings, System,
   Power; Mac: Settings, Battery / Lock Screen). A sleeping main PC
   cannot answer — it is the brain. Locking the screen is fine.

### 2. Tailscale on phone and other laptops

1. Install the free Tailscale app on the iPhone (App Store) and on each
   other laptop. Sign in with the **same** account on every device.
2. Turn the Tailscale connection on. Leave it on; it only carries
   traffic between your own devices and sips battery.
3. Test: on the phone, with the hub running on the main PC, open
   `http://<main-pc-name>:8787` in the browser. Jarvis should load
   even on a different Wi-Fi or mobile data.

### 3. Pair each device with the hub (once per device)

1. Start the hub on the main PC. The window prints addresses and the
   6-digit pairing PIN.
2. On the device, open Jarvis from the hub address
   (`http://<main-pc-name>:8787` from anywhere, or the Wi-Fi address
   at home). Section 11 already has the address filled in.
3. Type the PIN, check the device name, tap **Connect / pair with hub**.
4. Done. Sync, presence, and agent commands now work from anywhere
   that device has internet. Pairing itself needs the PIN, so a new
   device can only join while AB can see the main PC screen.

## Using agent commands

In Jarvis section 12, **Agent — main PC & devices**:

- Pick **Send to**: the main PC, or any paired device (online, or
  asleep/offline with queueing).
- Type or speak: `system status`, `open portfolio`, `open jarvis`,
  `open https://…`, `routine morning-start`, `notify drink water`.
- Quick buttons cover status and opening the portfolio/Jarvis on the
  main PC.
- The Devices list shows online now / last seen. Command history shows
  queued, delivered, done, or failed, with the result.
- A note sent to this device appears and is spoken. A link sent to this
  device waits for AB's tap — nothing ever auto-opens.

The main PC only runs allowlisted actions: open an https page, run a
routine AB defined locally on that PC, show a note in the hub window, or
report status. Unknown or sensitive actions are rejected. There is no
way to send an arbitrary shell command over the network.

### Routines on the main PC

Copy `hub/routines.json` to `hub/routines.local.json` on the main PC
(gitignored, never pushed) and edit in your own routines: open pages,
show notes, or launch programs already installed there (argument array,
no shell). Send `routine <name>` from any paired device. Example
routines `morning-start` and `say-hello` ship in the example file.

## Sleep, wake, and honest limits

- **Sleeping target device**: commands queue on the main PC and deliver
  on wake. Jarvis must be open (or reopened) on that device to poll.
- **Sleeping main PC**: nothing answers until it wakes. Keep it awake
  and plugged in when you want the mesh live. Data and queued commands
  are safe on its disk either way.
- **Wake-on-LAN**: some Windows PCs can be woken over wired Ethernet on
  the same home network if the BIOS and Windows settings allow it. It
  generally does not work over Wi-Fi, across the internet, or for a
  laptop with the lid closed. Jarvis does not claim it; if AB's main PC
  supports it at home, it is a bonus, never a promise.
- **iPhone**: can send commands, receive notes, and open links on tap.
  It cannot be remote-controlled (no clicking/typing inside other apps)
  — Apple does not allow that for anyone.
- **Screen-clicking agent (Skydive-style)**: watching the screen and
  clicking/typing freely needs a vision model. That is the paid part of
  products like Skydive. Jarvis agent mode today is reliable approved
  actions and routines, free. Screen control is not claimed.

## Security rules, always

- Never port-forward the hub. Anywhere access is Tailscale only.
- Only AB's devices in the Tailscale account. Remove a lost device from
  Tailscale **and** revoke it in Jarvis (Disconnect, or the revoke API
  in [README.md](README.md)).
- The pairing PIN appears only in the hub window. Do not share it.
- Keep the main PC locked when unattended; it is the brain.
- Keep confidential work data out of Jarvis, same as always.

## Troubleshooting

- **Phone cannot reach `http://<main-pc-name>:8787`**: check Tailscale
  is connected on both devices, the hub window is open on the main PC,
  and the main PC is awake. Try the Tailscale IP (100.x.x.x) shown in
  the app instead of the name: `http://100.x.x.x:8787`.
- **Jarvis says mixed content blocked**: you opened the live https page.
  Open Jarvis from the hub address instead; pairing and agent commands
  live there. Supabase sync still works from the live page.
- **Device shows offline but is awake**: open Jarvis on it (heartbeat
  runs while Jarvis is open), check its Tailscale is on.
- **Command stuck queued**: the target is asleep/offline or Jarvis is
  closed there. It delivers on wake, expires after 7 days.
- **Routine not found**: the name must match `hub/routines.local.json`
  on the main PC exactly.
