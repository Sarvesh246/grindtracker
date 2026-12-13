-- Double progression on the watch. /today used to prefill the last weight
-- forever, so a lift that cleared the top of its rep range for weeks was
-- still offered at the same load. The plan now carries each exercise's
-- working sets from its last two completed sessions (`recent`, newest
-- first), and src/lib/watch/today.ts raises the prefill by the watch step
-- when src/lib/utils/loadProgression.ts says the load has been earned.
-- Idempotent: only replaces watch_today_context.

begin;

create or replace function public.watch_today_context(
  p_user uuid,
  p_local_date date default null,
  p_offset_seconds int default null
)
returns json
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_date date := grind_safe_local_date(
    coalesce(p_local_date, grind_watch_local_date(p_user, now(), p_offset_seconds)));
begin
  return json_build_object(
    'local_date', v_date,
    'is_rest_day', grind_is_rest_day(p_user, v_date),
    'exercises', coalesce((
      select json_agg(json_build_object(
               'id', e.id,
               'name', e.name,
               'day_type', e.day_type,
               'active', e.active,
               'sets_target', e.sets_target,
               'reps_target', e.reps_target,
               'weight_target', e.weight_target,
               'rest_seconds', e.rest_seconds,
               'sort_order', e.sort_order,
               'watch_step_lbs', e.watch_step_lbs,
               'watch_step_kg', e.watch_step_kg,
               'last_weight', previous.weight,
               'last_reps', previous.reps,
               'recent', recent.sessions
             ) order by e.day_type, e.sort_order, e.created_at)
        from public.exercises e
        left join lateral (
          select sl.weight, sl.reps
            from public.session_logs sl
            join public.sessions s on s.id = sl.session_id
           where sl.exercise_id = e.id and s.user_id = p_user
             and s.completed_at is not null
             and sl.is_warmup = false and sl.is_skipped = false and sl.weight is not null
           order by s.completed_at desc, s.id desc, sl.set_number desc
           limit 1
        ) previous on true
        left join lateral (
          -- Working sets (skip markers included: a skipped set blocks a raise)
          -- of the two latest completed sessions with this exercise.
          select json_agg(sets order by last.completed_at desc, last.id desc) as sessions
            from (
              select s.id, s.completed_at
                from public.sessions s
               where s.user_id = p_user and s.completed_at is not null
                 and exists (
                   select 1 from public.session_logs x
                    where x.session_id = s.id and x.exercise_id = e.id and x.is_warmup = false)
               order by s.completed_at desc, s.id desc
               limit 2
            ) last
            cross join lateral (
              select json_agg(json_build_object(
                       'set_number', sl.set_number,
                       'weight', sl.weight,
                       'reps', sl.reps,
                       'is_skipped', sl.is_skipped
                     ) order by sl.set_number) as sets
                from public.session_logs sl
               where sl.session_id = last.id and sl.exercise_id = e.id and sl.is_warmup = false
            ) per_session
        ) recent on true
       where e.user_id = p_user), '[]'::json),
    'watch_steps', (
      select json_build_object('lbs', watch_step_lbs, 'kg', watch_step_kg)
        from public.user_profiles where id = p_user),
    'rotation', (
      select row_to_json(r) from public.user_rotation r where r.user_id = p_user),
    'flex_days', coalesce((
      select json_agg(f.day_key) from public.user_flex_days f where f.user_id = p_user),
      '[]'::json),
    'last_completion', (
      select json_build_object('day', s.day_type, 'completed_at', s.completed_at)
        from public.sessions s
       where s.user_id = p_user and s.completed_at is not null
       order by s.completed_at desc
       limit 1)
  );
end;
$$;

revoke all on function public.watch_today_context(uuid, date, int) from public, anon, authenticated;
grant execute on function public.watch_today_context(uuid, date, int) to service_role;

commit;

insert into public.grind_migrations (version) values ('90-watch-load-progression') on conflict (version) do nothing;
