# AB Jarvis voice ears — "Hey Jarvis" through your glasses

AB's idea (Dec 17, 2026): talk to Jarvis through the Meta glasses or a
Bluetooth headset, wake it by name like the glasses assistant, one tap
or one phrase and Jarvis is ready. This is that, built free on the main
PC. The glasses/headset are just ears and mouth; the main PC does the
thinking; the hub runs the approved action.

How it works:

1. The listener on the main PC hears the default microphone.
2. Wake-word detection (`hey_jarvis`, openWakeWord) runs fully offline
   on the PC. No audio leaves the PC, ever.
3. Jarvis says "Yes, AB?" in your ears, records one command (up to
   8 seconds, stops on silence), transcribes it locally, and sends
   only the parsed command to the hub agent API.
4. Only the same allowlisted actions as the Agent section can run:
   system status, open an https page, an AB-defined routine, notify.
   Anything else is refused out loud, never sent.

## Step 1 — Pair the glasses/headset with the main PC

Meta glasses (they pair to a laptop as a plain Bluetooth headset for
calls and audio; camera and Meta AI stay on the phone):

1. Set the glasses up in the Meta AI app on the phone first.
2. Turn the glasses on, fold both arms closed, press and hold the
   capture button for 5 seconds, release when the LED pulses white
   fast. That is pairing mode.
3. Windows: Settings, Bluetooth & devices, Add device, Bluetooth,
   pick the glasses. If they do not appear, set Bluetooth devices
   discovery to Advanced and retry.
4. Mac: System Settings, Bluetooth, Connect on the glasses.
5. Set the glasses as BOTH default output (speakers) and default
   input (microphone): Windows Settings, System, Sound; Mac System
   Settings, Sound, Output and Input. This step is the one people
   miss: replies must land in your ears, and Jarvis must hear the
   glasses mic, not the laptop mic.

Any Bluetooth earbud or headphones: same idea. Pair normally, then
set them as default input and output. A random single-ear earbud
works fine as ears; its call button and built-in software are not
needed, because the wake word lives on the PC. (Locked earbud
firmware cannot really be reprogrammed, and we do not need it to be.)

Test the mic before anything else: Windows Sound settings show an
input level bar; Mac Sound, Input shows a level meter. Speak and
watch it move. Also run the listener with `--list-devices` to see
what Python sees.

## Step 2 — Install the listener (once, free)

Needs free Python 3 from python.org (Windows: tick "Add python.exe
to PATH"). Then, in the `ab-jarvis` folder:

- Windows: double-click `hub\voice\setup-windows.bat`
- Mac: double-click `hub/voice/setup-mac.command` (first time,
  right-click, Open, Open). macOS will ask for microphone permission
  for Terminal; allow it.
- Linux: `bash hub/voice/setup-linux.sh`

Setup creates a local venv, installs the offline wake-word stack,
downloads the `hey_jarvis` model once, and offers the free Vosk
small English model (about 40 MB) for local speech-to-text. Accept
Vosk unless you plan to wire whisper.cpp yourself. Those one-time
downloads are the only network steps; after setup everything is
local. No account, no API key, no card.

Prefer whisper.cpp? Set `"stt": "whispercpp"` in
`hub/voice/config.json` and point `whisperCppBinary` and
`whisperCppModelPath` at your local build/model. Set `"stt": "none"`
to skip transcription: Jarvis saves the recording and asks you to
type the command in the terminal instead. Nothing is faked either way.

## Step 3 — Pair the ears with the hub (once)

1. Start the hub (`hub\start-windows.bat` or
   `hub/start-mac.command`) and note the 6-digit PIN.
2. Run the start script with `--pair`:
   Windows `hub\voice\start-windows.bat --pair`,
   Mac `./hub/voice/start-mac.command --pair`.
3. Confirm the hub address (default `http://127.0.0.1:8787`, same PC)
   and type the PIN. The token saves into `hub/voice/config.json`,
   which is gitignored. Never share or commit that file. Revoke it
   anytime from the hub device list, like any paired device.

## Step 4 — Use it

Run the start script with no arguments. The window prints
`LISTENING for 'Hey Jarvis'`. Then, wearing the glasses:

- "Hey Jarvis" … "Yes, AB?" … "system status"
- "Hey Jarvis" … "open portfolio"
- "Hey Jarvis" … "routine morning-start"
- "Hey Jarvis" … "notify buy milk on the way home"
- "Hey Jarvis" … "stop listening" — mutes; press Enter in the
  listener window to resume.

Mute/pause, three ways: say "Jarvis stop listening", set
`"enabled": false` in `config.json`, or Ctrl+C in the window.
The window always shows LISTENING or MUTED, and
`hub/voice/logs/voice.log` records events and command labels,
never audio. Command recordings are deleted after transcription
unless `keepRecordings` is true.

Test without a mic anytime:
`start-windows.bat --simulate "system status"` (add `--dry-run`
to see the parsed command without sending it).

## Honest limits

- Bluetooth range: the glasses/headset must stay near the main PC,
  roughly the same room to nearby rooms. Away from the PC, your
  phone over the Tailscale mesh is the Jarvis remote
  (see ANYWHERE-MESH.md).
- The main PC must be awake with the hub and listener windows open.
- Wake-word accuracy depends on mic quality and room noise. If it
  triggers too easily or too rarely, adjust `wakeThreshold` in
  config.json (higher = stricter; try 0.6 or 0.4).
- Vosk small-model transcription is good for short commands, not
  dictation. Unrecognized commands are refused, never guessed into
  an action.
- This is not Skydive screen control. Jarvis hears commands and
  runs approved actions; it does not watch or click your screen.
- Programmable earpiece hardware (for example the QuickComm
  Earpiece dev kit, about $200) exists for a future push-to-talk
  earpiece pointed at your own backend. Paid, so it waits for AB's
  budget and approval; the glasses route above is free today.
