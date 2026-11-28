-- Tests for public.mz_plan_workouts (20261128100000_plan_workouts.sql). Runs after meal_plan.sql
-- (same users / members). NEVER run this against the real project.
\set ON_ERROR_STOP 1
\ir ../migrations/20261128100000_plan_workouts.sql
\ir ../migrations/20261128100000_plan_workouts.sql

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
insert into public.mz_plan_workouts (id, user_id, date, type, duration_min, intensity, muscles)
  values ('22222222-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000d1', '2026-12-01', 'strength', 60, 'moderate', '{legs,back}');
do $$
declare a constant uuid := '00000000-0000-0000-0000-0000000000d1';
begin
  -- "עשיתי" again = an update of the same row
  insert into public.mz_plan_workouts as w (id, user_id, date, type, duration_min, done_at, updated_at)
    values ('22222222-0000-0000-0000-0000000000a1', a, '2026-12-01', 'strength', 60, now(), now() + interval '1 second')
    on conflict (id) do update set done_at = excluded.done_at, updated_at = excluded.updated_at;
  if (select count(*) from public.mz_plan_workouts where user_id = a) <> 1 then raise exception 'duplicate planned workout'; end if;
  if (select done_at from public.mz_plan_workouts where user_id = a) is null then raise exception 'done not recorded'; end if;
  begin
    insert into public.mz_plan_workouts (id, user_id, date, type, duration_min) values (gen_random_uuid(), a, '2026-12-01', 'yoga-x', 30);
    raise exception 'unknown type accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.mz_plan_workouts (id, user_id, date, type) values (gen_random_uuid(), a, '2026-12-01', 'run');
    raise exception 'workout without time or distance accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.mz_plan_workouts (id, user_id, date, type, duration_min) values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000d2', '2026-12-01', 'run', 30);
    raise exception 'wrote another user''s planned workout';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d2', false);
do $$ declare n int; begin
  if (select count(*) from public.mz_plan_workouts) <> 0 then raise exception 'B sees A''s planned workouts'; end if;
  update public.mz_plan_workouts set duration_min = 1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'B updated A''s planned workout'; end if;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d3', false);
do $$ begin
  begin
    insert into public.mz_plan_workouts (id, user_id, date, type, duration_min) values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000d3', '2026-12-01', 'run', 30);
    raise exception 'non-member could write';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set role anon;
do $$ begin
  begin
    perform 1 from public.mz_plan_workouts;
    raise exception 'anon could read';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

do $$ begin raise notice 'plan workouts checks passed'; end $$;
