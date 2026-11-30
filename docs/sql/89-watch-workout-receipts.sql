begin;

alter table public.user_profiles
  add column if not exists watch_step_lbs numeric(4,1) not null default 5 check (watch_step_lbs between 0.1 and 100),
  add column if not exists watch_step_kg numeric(4,1) not null default 2.5 check (watch_step_kg between 0.1 and 100);
alter table public.exercises
  add column if not exists watch_step_lbs numeric(4,1) check (watch_step_lbs between 0.1 and 100),
  add column if not exists watch_step_kg numeric(4,1) check (watch_step_kg between 0.1 and 100);
alter table public.session_logs drop constraint if exists session_logs_rest_seconds_range;
alter table public.session_logs add constraint session_logs_rest_seconds_range check (rest_seconds between 0 and 86400);
alter table public.watch_telemetry drop constraint if exists watch_telemetry_kind_check;
alter table public.watch_telemetry add constraint watch_telemetry_kind_check
  check (kind in ('unclean_exit', 'session', 'workout_sync'));

create table if not exists public.watch_workout_receipts (
  session_id uuid primary key references public.sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid references public.watch_devices(id) on delete set null,
  workout_id text not null,
  set_count integer not null check (set_count > 0),
  received_at timestamptz not null default clock_timestamp(),
  delivery text not null check (delivery in ('foreground', 'background')),
  actual_rest boolean not null default false,
  hr_trace_status text not null default 'unknown' check (hr_trace_status in ('unknown', 'pending', 'stored'))
);
create index if not exists watch_workout_receipts_device_latest
  on public.watch_workout_receipts (device_id, received_at desc, session_id desc);
alter table public.watch_workout_receipts enable row level security;
revoke all on public.watch_workout_receipts from public, anon, authenticated;
grant select on public.watch_workout_receipts to authenticated;
grant select on public.watch_workout_receipts to service_role;
drop policy if exists watch_workout_receipts_owner on public.watch_workout_receipts;
create policy watch_workout_receipts_owner on public.watch_workout_receipts for select to authenticated
  using (user_id = (select auth.uid()));

-- The sets and their first receipt commit together, so an HTTP retry cannot
-- move the receipt time or replace its count with a partial batch's count.
create or replace function public.watch_ingest_workout_receipt(
  p_user uuid, p_device uuid, p_session jsonb, p_delivery text,
  p_expected_count integer default null, p_actual_rest boolean default false, p_hr_expected boolean default false
)
returns json language plpgsql security definer set search_path = '' as $$
declare
  v_result json;
  v_sid uuid := (p_session->>'id')::uuid;
  v_session public.sessions%rowtype;
  v_count integer;
begin
  if not exists (select 1 from public.watch_devices where id = p_device and user_id = p_user and revoked_at is null) then
    raise exception 'WATCH_DEVICE_UNAVAILABLE' using errcode = '42501';
  end if;
  v_result := public.watch_ingest_saved_session(p_user, p_session, p_expected_count);
  if v_result->'session'->>'status' = 'completed' and p_session->>'ended_at' is not null
      and (v_result->'session'->>'completed_now' = 'true'
        or coalesce(json_array_length(v_result->'sets'->'rejected'), 0) = 0) then
    select * into v_session from public.sessions where id = v_sid and user_id = p_user and source = 'watch';
    if found then
      select count(*) into v_count from public.session_logs
        where session_id = v_sid and source = 'watch';
      if v_count > 0 then
        insert into public.watch_workout_receipts as r
          (session_id, user_id, device_id, workout_id, set_count, delivery, actual_rest, hr_trace_status)
        values (v_sid, p_user, p_device, v_session.day_type, v_count, p_delivery, p_actual_rest,
          case when v_session.hr_trace is not null then 'stored' when p_hr_expected then 'pending' else 'unknown' end)
        on conflict (session_id) do update set hr_trace_status = excluded.hr_trace_status
          where r.hr_trace_status = 'unknown' and excluded.hr_trace_status <> 'unknown' and r.device_id = p_device;
      end if;
    end if;
  end if;
  return v_result;
end;
$$;
revoke all on function public.watch_ingest_workout_receipt(uuid, uuid, jsonb, text, integer, boolean, boolean) from public, anon, authenticated;
grant execute on function public.watch_ingest_workout_receipt(uuid, uuid, jsonb, text, integer, boolean, boolean) to service_role;

create or replace function public.watch_confirm_receipt_heart_rate()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then return new; end if;
  update public.watch_workout_receipts set hr_trace_status = 'stored'
    where session_id = new.id and user_id = new.user_id and hr_trace_status <> 'stored';
  return new;
end;
$$;
revoke all on function public.watch_confirm_receipt_heart_rate() from public, anon, authenticated;
drop trigger if exists watch_confirm_receipt_heart_rate on public.sessions;
create trigger watch_confirm_receipt_heart_rate after update of hr_trace on public.sessions
  for each row when (new.hr_trace is not null and old.hr_trace is distinct from new.hr_trace
    and cardinality(array_remove(new.hr_trace, null)) > 0)
  execute function public.watch_confirm_receipt_heart_rate();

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
               'last_reps', previous.reps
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

insert into public.grind_migrations (version) values ('89-watch-workout-receipts') on conflict (version) do nothing;
