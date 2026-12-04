-- מאזן — fitness phases over time (additive, safe to re-run).
--
-- mz_profiles.goal_periods  the phases so far, oldest first: [{"start":"2026-12-02","phase":"gain",
--   "band":{"min":-300,"max":-150}}, …]. Each day is judged by the band in force on it, and the
--   statistics are shown per phase. null = no earlier phase (every day uses the current target).
-- Row-level security on mz_profiles is unchanged (own row only).
alter table public.mz_profiles add column if not exists goal_periods jsonb;

do $$ begin
  alter table public.mz_profiles add constraint mz_profiles_goal_periods_array
    check (goal_periods is null or (jsonb_typeof(goal_periods) = 'array' and jsonb_array_length(goal_periods) <= 100));
exception when duplicate_object then null;
end $$;
