-- Exercises the rep counter can't count yet, so the watch stops making the
-- lifter wait for it. On presses and lateral raises the final check ran for up
-- to 3.5 s after every set and never once produced a count (0 of 38 sets,
-- 2026-11-21 to 12-04), so every set ended in a pause and then manual entry.
--
-- An exercise is "quiet" when its last 9 rep lab sets recorded by the current
-- counter (app_version on or after p_algo, the counter's ALGO_VERSION) hold at
-- least 6 with motion, and none of them got a count at finish. /today marks
-- those `auto: 0`; the watch then opens review straight away with manual reps
-- but keeps recording the motion for the lab. Bumping ALGO_VERSION (a new
-- counter) makes every exercise earn its quiet flag again, so a better counter
-- is never kept from trying. Idempotent.

begin;

create or replace function public.watch_rep_quiet(p_user uuid, p_algo text)
returns setof text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select r.exercise_id
    from (
      select s.exercise_id, s.auto_reps,
             row_number() over (partition by s.exercise_id order by s.started_at desc nulls last, s.created_at desc) as n
        from public.rep_lab_sets s
       where s.user_id = p_user
         and s.exercise_id is not null
         and s.app_version >= p_algo
         and coalesce(array_length(s.motion_x, 1), 0) > 0
    ) r
   where r.n <= 9
   group by r.exercise_id
  having count(*) >= 6 and count(r.auto_reps) = 0;
$$;

revoke all on function public.watch_rep_quiet(uuid, text) from public, anon, authenticated;
grant execute on function public.watch_rep_quiet(uuid, text) to service_role;

commit;

insert into public.grind_migrations (version) values ('91-watch-rep-quiet') on conflict (version) do nothing;
