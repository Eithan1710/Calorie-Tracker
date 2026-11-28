-- מאזן — daily meal planner (additive, safe to re-run).
--
-- mz_meal_plan_items: what a member plans to eat on a day, per meal. Kept apart from the food log
-- (mz_food_entries): a planned item never counts as eaten until the member taps "אכלתי".
--
-- "אכלתי" logs the item into mz_food_entries with the SAME id as the plan item. The food log's
-- primary key makes that idempotent everywhere: a double tap, a retry or a second device can only
-- upsert that one row, never add a second one. eaten_at records when it was marked.
--
-- Same access rules as the rest of the app: members only, own rows only (RLS). Deletes are soft
-- (deleted_at) so they reach the member's other devices through the regular sync.

create table if not exists public.mz_meal_plan_items (
  id          uuid primary key,
  user_id     uuid not null references auth.users (id) on delete cascade default auth.uid(),
  date        date not null,
  meal        text not null check (meal in ('breakfast', 'lunch', 'dinner', 'snack')),
  title       text not null check (char_length(title) between 1 and 200),
  emoji       text not null default '🍽️',
  items       jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and octet_length(items::text) <= 65536),
  calories    numeric(7, 1) not null check (calories between 0 and 20000),
  protein_g   numeric(6, 1) not null default 0 check (protein_g between 0 and 2000),
  fat_g       numeric(6, 1) not null default 0 check (fat_g between 0 and 2000),
  carbs_g     numeric(6, 1) not null default 0 check (carbs_g between 0 and 3000),
  confidence  numeric(3, 2),
  provider    text,
  raw_text    text check (raw_text is null or char_length(raw_text) <= 2000),
  eaten_at    timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index if not exists mz_meal_plan_items_user_date on public.mz_meal_plan_items (user_id, date);
create index if not exists mz_meal_plan_items_user_updated on public.mz_meal_plan_items (user_id, updated_at);

revoke all on public.mz_meal_plan_items from anon;
grant select, insert, update, delete on public.mz_meal_plan_items to authenticated;
alter table public.mz_meal_plan_items enable row level security;

drop policy if exists mz_meal_plan_select_own on public.mz_meal_plan_items;
drop policy if exists mz_meal_plan_insert_own on public.mz_meal_plan_items;
drop policy if exists mz_meal_plan_update_own on public.mz_meal_plan_items;
drop policy if exists mz_meal_plan_delete_own on public.mz_meal_plan_items;
create policy mz_meal_plan_select_own on public.mz_meal_plan_items for select to authenticated
  using ((select auth.uid()) = user_id and (select public.mz_is_member()));
create policy mz_meal_plan_insert_own on public.mz_meal_plan_items for insert to authenticated
  with check ((select auth.uid()) = user_id and (select public.mz_is_member()));
create policy mz_meal_plan_update_own on public.mz_meal_plan_items for update to authenticated
  using ((select auth.uid()) = user_id and (select public.mz_is_member()))
  with check ((select auth.uid()) = user_id and (select public.mz_is_member()));
create policy mz_meal_plan_delete_own on public.mz_meal_plan_items for delete to authenticated
  using ((select auth.uid()) = user_id and (select public.mz_is_member()));

drop trigger if exists mz_meal_plan_touch on public.mz_meal_plan_items;
create trigger mz_meal_plan_touch before update on public.mz_meal_plan_items
  for each row execute function public.mz_touch_updated_at();
