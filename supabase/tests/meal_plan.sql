-- Tests for public.mz_meal_plan_items (20261128000000_meal_plan.sql) on a plain Postgres.
-- Runs after local_stubs.sql (mz_members, mz_is_member, roles). NEVER run this against the real project.
\set ON_ERROR_STOP 1
create table if not exists auth.users (id uuid primary key);
create or replace function public.mz_touch_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.updated_at is null or new.updated_at < old.updated_at then new.updated_at := now(); end if;
  return new;
end $$;
insert into auth.users values ('00000000-0000-0000-0000-0000000000d1'), ('00000000-0000-0000-0000-0000000000d2'), ('00000000-0000-0000-0000-0000000000d3')
  on conflict do nothing;
insert into public.mz_members (user_id, username) values ('00000000-0000-0000-0000-0000000000d1', 'plan-a'), ('00000000-0000-0000-0000-0000000000d2', 'plan-b')
  on conflict do nothing;
\ir ../migrations/20261128000000_meal_plan.sql
\ir ../migrations/20261128000000_meal_plan.sql

-- member A plans two items for a future day
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
insert into public.mz_meal_plan_items (id, user_id, date, meal, title, items, calories, protein_g, fat_g, carbs_g)
  values ('11111111-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000d1', '2026-12-01', 'lunch', 'חזה עוף ואורז', '[{"name":"חזה עוף","grams":150}]', 420, 45, 8, 40),
         ('11111111-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000d1', '2026-12-01', 'snack', 'תפוח', '[]', 78, 0.5, 0.3, 17.1);
do $$
declare a constant uuid := '00000000-0000-0000-0000-0000000000d1';
begin
  -- the app's upsert on the same id is an update (an edit or a repeated "אכלתי"), never a second row
  insert into public.mz_meal_plan_items as p (id, user_id, date, meal, title, items, calories, protein_g, fat_g, carbs_g, eaten_at, updated_at)
    values ('11111111-0000-0000-0000-0000000000a2', a, '2026-12-01', 'snack', 'תפוח', '[]', 78, 0.5, 0.3, 17.1, now(), now() + interval '1 second')
    on conflict (id) do update set eaten_at = excluded.eaten_at, updated_at = excluded.updated_at;
  insert into public.mz_meal_plan_items as p (id, user_id, date, meal, title, items, calories, protein_g, fat_g, carbs_g, eaten_at, updated_at)
    values ('11111111-0000-0000-0000-0000000000a2', a, '2026-12-01', 'snack', 'תפוח', '[]', 78, 0.5, 0.3, 17.1, now(), now() + interval '2 second')
    on conflict (id) do update set eaten_at = excluded.eaten_at, updated_at = excluded.updated_at;
  if (select count(*) from public.mz_meal_plan_items where user_id = a) <> 2 then raise exception 'duplicate plan rows'; end if;
  if (select eaten_at from public.mz_meal_plan_items where id = '11111111-0000-0000-0000-0000000000a2') is null then raise exception 'eaten not recorded'; end if;
  -- invalid values are refused
  begin
    insert into public.mz_meal_plan_items (id, user_id, date, meal, title, calories) values (gen_random_uuid(), a, '2026-12-01', 'brunch', 'x', 10);
    raise exception 'unknown meal accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.mz_meal_plan_items (id, user_id, date, meal, title, calories) values (gen_random_uuid(), a, '2026-12-01', 'lunch', 'x', -5);
    raise exception 'negative calories accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.mz_meal_plan_items (id, user_id, date, meal, title, items, calories) values (gen_random_uuid(), a, '2026-12-01', 'lunch', 'x', '{"a":1}', 5);
    raise exception 'items as an object accepted';
  exception when check_violation then null;
  end;
  -- writing a row for someone else is refused
  begin
    insert into public.mz_meal_plan_items (id, user_id, date, meal, title, calories) values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000d2', '2026-12-01', 'lunch', 'x', 5);
    raise exception 'wrote another user''s plan';
  exception when insufficient_privilege then null;
  end;
  -- soft delete keeps the row (it reaches other devices through sync)
  update public.mz_meal_plan_items set deleted_at = now() where id = '11111111-0000-0000-0000-0000000000a1';
  if (select deleted_at from public.mz_meal_plan_items where id = '11111111-0000-0000-0000-0000000000a1') is null then raise exception 'soft delete lost'; end if;
end $$;

-- member B sees nothing of A and cannot change it
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d2', false);
do $$ declare n int; begin
  if (select count(*) from public.mz_meal_plan_items) <> 0 then raise exception 'B sees A''s plan'; end if;
  update public.mz_meal_plan_items set calories = 1 where date = '2026-12-01';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'B updated A''s plan'; end if;
  delete from public.mz_meal_plan_items where date = '2026-12-01';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'B deleted A''s plan'; end if;
end $$;

-- signed in but not a member: no access
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d3', false);
do $$ begin
  begin
    insert into public.mz_meal_plan_items (id, user_id, date, meal, title, calories) values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000d3', '2026-12-01', 'lunch', 'x', 5);
    raise exception 'non-member could write';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set role anon;
do $$ begin
  begin
    perform 1 from public.mz_meal_plan_items;
    raise exception 'anon could read';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

do $$ begin
  if (select count(*) from public.mz_meal_plan_items where user_id = '00000000-0000-0000-0000-0000000000d1') <> 2 then raise exception 'A''s rows changed'; end if;
  raise notice 'meal plan checks passed';
end $$;
