-- AB Jarvis Phase 1b: Supabase sync schema.
-- Run this once in your own Supabase project: Dashboard -> SQL Editor -> paste -> Run.
-- Safe to run again: it does not delete existing Jarvis data.
--
-- Design: one row per user. The whole Jarvis state (tasks, reminders, notes,
-- money, health, devices) is stored as JSON in `data`. Row Level Security
-- makes sure a signed-in user can only ever read or write their own row.

create table if not exists public.jarvis_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.jarvis_state enable row level security;

-- Recreate the policies each run so re-running this file stays clean.
drop policy if exists "jarvis_state_select_own" on public.jarvis_state;
drop policy if exists "jarvis_state_insert_own" on public.jarvis_state;
drop policy if exists "jarvis_state_update_own" on public.jarvis_state;

create policy "jarvis_state_select_own"
  on public.jarvis_state
  for select
  to authenticated
  using (auth.uid() = user_id);

create policy "jarvis_state_insert_own"
  on public.jarvis_state
  for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "jarvis_state_update_own"
  on public.jarvis_state
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- No delete policy on purpose: Jarvis never deletes the synced row.
-- To wipe synced data, delete the row yourself in the Supabase dashboard
-- (Table Editor -> jarvis_state), or delete the whole project.
