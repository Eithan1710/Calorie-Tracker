-- Tests for 20261204000000_goal_periods.sql on a plain Postgres. NEVER run against the real project.
create table if not exists public.mz_profiles (user_id uuid primary key);
insert into public.mz_profiles (user_id) values ('00000000-0000-0000-0000-0000000000b1') on conflict do nothing;
\ir ../migrations/20261204000000_goal_periods.sql
\ir ../migrations/20261204000000_goal_periods.sql
do $$
declare u constant uuid := '00000000-0000-0000-0000-0000000000b1';
begin
  if (select goal_periods from public.mz_profiles where user_id = u) is not null then raise exception '1: default should be null'; end if;
  update public.mz_profiles set goal_periods = '[{"start":"2026-12-02","phase":"gain","band":{"min":-300,"max":-150}}]' where user_id = u;
  if (select goal_periods->0->>'phase' from public.mz_profiles where user_id = u) <> 'gain' then raise exception '2: not saved'; end if;
  begin
    update public.mz_profiles set goal_periods = '{"x":1}' where user_id = u;
    raise exception '3: an object should be refused';
  exception when check_violation then null;
  end;
  raise notice 'goal_periods checks passed';
end $$;
