# AB Jarvis sync setup (Supabase, free tier)

Phase 1b sync is built into Jarvis, but it stays **off** until you create your
own free Supabase project and connect it. Nobody creates an account for you,
and no keys or passwords are stored in this repo. You do these steps yourself,
once, then sign in on each device (Windows PC, Mac, phone).

Jarvis keeps working fully without sync. Sync only makes the same data appear
on every device automatically.

## Step 1 — Create the free Supabase project (you do this)

1. Go to https://supabase.com and sign up / sign in (free plan, no card).
2. Create a new project. Any name, e.g. `ab-jarvis`. Pick a region near you
   and set a database password (save it in your password manager; Jarvis
   never needs it).
3. Wait for the project to finish setting up.

## Step 2 — Create the Jarvis table

1. In the Supabase dashboard, open **SQL Editor**.
2. Open [`supabase/schema.sql`](supabase/schema.sql) from this repo, copy the
   whole file, paste it into the SQL Editor, and click **Run**.
3. It should succeed with no errors. Running it again later is safe and does
   not delete your data.

This creates one table, `jarvis_state`, with Row Level Security so only your
signed-in account can read or write your row.

## Step 3 — Copy the Project URL and the anon / publishable key

1. In the dashboard go to **Project Settings → API** (in newer dashboards:
   **Settings → API Keys**).
2. Copy the **Project URL** (looks like `https://abcdefgh.supabase.co`).
3. Copy the **anon** key (newer dashboards call it the **publishable** key,
   starting with `sb_publishable_`).
4. **Never** copy the `service_role` / secret key into Jarvis. That key
   bypasses all security rules. Jarvis will refuse it if pasted by mistake.
   The anon/publishable key is safe to use in a browser app because Row
   Level Security still protects your data.

## Step 4 — Allow the Jarvis page in Auth settings

1. In the dashboard go to **Authentication → URL Configuration**.
2. Set **Site URL** to:

   ```
   https://abrarai-dev.github.io/ab-jarvis/
   ```

3. Add the same address under **Redirect URLs** if the dashboard asks for a
   list.
4. Email sign-in is on by default. Jarvis uses a 6-digit email code, so no
   password is needed. (Supabase may also send a magic link in the same
   email; the code is the one to type into Jarvis.)

## Step 5 — Connect Jarvis on the first device

1. Open https://abrarai-dev.github.io/ab-jarvis/ and scroll to
   **Sync — Supabase (Phase 1b)**.
2. Paste the **Project URL** and **anon / publishable key**, enter your
   **email**, and tap **Save settings**. These are stored only in that
   browser on that device — never in the repo and never in JSON exports.
3. Tap **Send sign-in code**, check your email, type the 6-digit code, and
   tap **Verify code**.
4. Tap **Sync now**. The first sync uploads this device's Jarvis data.

## Step 6 — Repeat on Windows, Mac, and phone

On each other device: open the Jarvis page, paste the same Project URL and
anon key, enter the same email, save, sign in with a fresh code, then
**Sync now**. That device will pull the synced data down.

After that, changes save locally first and auto-sync a few seconds later
while you are signed in. **Sync now** forces it immediately. If two devices
changed data while apart, the newest change wins and Jarvis tells you a
conflict happened — it does not silently merge.

## Free-tier caveats (verify in your dashboard)

Free plans change over time, so treat these as things to check, not promises:

- Free projects may **pause after a period of inactivity** (historically
  about a week without API activity). If sync suddenly fails, open the
  Supabase dashboard and resume/unpause the project, then tap **Sync now**.
  Your local Jarvis data is never lost when a project pauses.
- Free tiers have storage, bandwidth, and email sending limits. Jarvis data
  is tiny JSON, and sign-in codes are occasional, so normal personal use
  should stay far below them — check **Project Settings → Usage** if unsure.
- Built-in email sending on free projects is rate-limited and meant for
  testing. If codes stop arriving, wait a while and try again, and check
  spam. A custom SMTP setup is a later option, only if you ever want it.
- No card and no purchase are needed for any of this. If Supabase ever asks
  for payment to keep syncing, stop and reassess — Jarvis still works
  local-only with export/import.

## Privacy notes

- Synced data is exactly what Jarvis shows: tasks, reminders, notes, money
  entries, health reminders, device list, mode, and speech setting.
- Sync settings and sign-in tokens stay in each browser's local storage.
  They are **excluded from JSON exports**.
- Keep confidential work details out of Jarvis until you decide what may
  sync. Syncing sends your Jarvis data to your own Supabase project.
- To disconnect a device, tap **Sign out** in Jarvis. To delete synced data
  entirely, delete the row (or the project) in the Supabase dashboard.
