-- מאזן — planned workouts in the meal planner (additive, safe to re-run).
--
-- mz_plan_workouts: workouts a member plans for a day. They count only in the planner's EXPECTED
-- burn; the day's actual burn never sees them. "עשיתי" logs one into mz_exercises with the SAME id,
-- so marking it again (double tap, retry, another device) can only rewrite that one workout.
-- Members only, own rows only (RLS); soft deletes, like every other table.

create table if not exists public.mz_plan_workouts (
  id             uuid primary key,
  user_id        uuid not null references auth.users (id) on delete cascade default auth.uid(),
  date           date not null,
  type           text not null check (type in ('run', 'walk', 'strength', 'cycling', 'swimming', 'dance', 'climbing', 'other')),
  duration_min   numeric(5, 1) check (duration_min is null or duration_min between 1 and 1440),
  distance_km    numeric(6, 2) check (distance_km is null or distance_km between 0.1 and 500),
  intensity      text check (intensity is null or intensity in ('low', 'moderate', 'high')),
  rest           text check (rest is null or rest in ('standard', 'short')),
  muscles        text[] not null default '{}',
  volume_kg      numeric(8, 0) check (volume_kg is null or volume_kg between 0 and 200000),
  -- the workout won't be in Apple Health (no watch / phone left aside): once done, its estimate is added
  outside_health boolean not null default false,
  done_at        timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  check (duration_min is not null or distance_km is not null)
);
create index if not exists mz_plan_workouts_user_date on public.mz_plan_workouts (user_id, date);
create index if not exists mz_plan_workouts_user_updated on public.mz_plan_workouts (user_id, updated_at);

revoke all on public.mz_plan_workouts from anon;
grant select, insert, update, delete on public.mz_plan_workouts to authenticated;
alter table public.mz_plan_workouts enable row level security;

drop policy if exists mz_plan_workouts_select_own on public.mz_plan_workouts;
drop policy if exists mz_plan_workouts_insert_own on public.mz_plan_workouts;
drop policy if exists mz_plan_workouts_update_own on public.mz_plan_workouts;
drop policy if exists mz_plan_workouts_delete_own on public.mz_plan_workouts;
create policy mz_plan_workouts_select_own on public.mz_plan_workouts for select to authenticated
  using ((select auth.uid()) = user_id and (select public.mz_is_member()));
create policy mz_plan_workouts_insert_own on public.mz_plan_workouts for insert to authenticated
  with check ((select auth.uid()) = user_id and (select public.mz_is_member()));
create policy mz_plan_workouts_update_own on public.mz_plan_workouts for update to authenticated
  using ((select auth.uid()) = user_id and (select public.mz_is_member()))
  with check ((select auth.uid()) = user_id and (select public.mz_is_member()));
create policy mz_plan_workouts_delete_own on public.mz_plan_workouts for delete to authenticated
  using ((select auth.uid()) = user_id and (select public.mz_is_member()));

drop trigger if exists mz_plan_workouts_touch on public.mz_plan_workouts;
create trigger mz_plan_workouts_touch before update on public.mz_plan_workouts
  for each row execute function public.mz_touch_updated_at();
