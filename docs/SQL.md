# GRIND — Supabase migrations

Schema changes ship as standalone SQL snippets in [docs/sql/](sql/). Apply each by pasting into the Supabase dashboard's SQL editor and running. All scripts are idempotent (`if not exists` / `add column if not exists`).

> **Production-critical:** After pulling code that references new RPCs, always
> apply the matching SQL file **before** (or immediately with) the app deploy.
> Migration **20** hardens stats/badges/session writes and **revokes** direct
> client mutations the old code relied on — the app and SQL must ship together.

`docs/sql/` is the only source of truth. There is deliberately no
`supabase/migrations/` mirror (it was incomplete and had drifted, so
`supabase db push` would have built a partial schema).

## Tracking what has been applied

Run [00-migration-tracking.sql](sql/00-migration-tracking.sql) first. It creates
`grind_migrations` (locked down by RLS; the app cannot read or write it), and
every file from 02 onward ends with
`insert into public.grind_migrations (version) values ('NN-name') on conflict (version) do nothing;`
so pasting a migration records it. Copy that line into every new migration —
`npm test` fails if a file is missing it.

- **See what a project has:** `select version, applied_at from grind_migrations order by version;`
- **Find gaps:** `npm run migrations:check` lists every `docs/sql` file with no row.
  It reads the table with the service-role key (`NEXT_PUBLIC_SUPABASE_URL` and
  `SUPABASE_SERVICE_ROLE_KEY` in `.env.local`).
- **First time on an existing project:** the tracker starts empty, so every
  earlier migration looks missing. Verify the project by hand first (the sanity
  checks below, and the migration 22/23 gap the mobile audit found), apply any
  that are really missing, then run `npm run migrations:check -- --backfill` and
  paste the printed `insert` once. Do not backfill a file you have not confirmed.
- `10-parts/` and `11-parts/` are split-paste fallbacks of 10 and 11; only the
  main `10`/`11` files record themselves, so insert those two rows by hand if you
  applied the parts instead.

| File | Phase | What it adds |
| --- | --- | --- |
| [00-migration-tracking.sql](sql/00-migration-tracking.sql) | 00 | **Apply first.** `grind_migrations` table that records which files ran |
| [02-warmup-and-notes.sql](sql/02-warmup-and-notes.sql) | 2 | Warm-up/notes columns |
| [03-body-weights.sql](sql/03-body-weights.sql) | 3 | Body weights table |
| [04-session-delete-rls.sql](sql/04-session-delete-rls.sql) | 4 | Session delete RLS |
| [05-user-day-categories.sql](sql/05-user-day-categories.sql) | 5 | Day categories + leaderboard |
| [06-user-rotation.sql](sql/06-user-rotation.sql) | 6 | Workout rotation |
| [07-exercises-per-user.sql](sql/07-exercises-per-user.sql) | 7 | Per-user exercise catalog |
| [08-flex-days.sql](sql/08-flex-days.sql) | 8 | Flex days |
| [09-feedback.sql](sql/09-feedback.sql) | 9 | Feedback + admin inbox |
| [10-leaderboard-authz.sql](sql/10-leaderboard-authz.sql) | 10 | Leaderboard authz |
| [11-server-side-xp.sql](sql/11-server-side-xp.sql) | 11 | Server-derived XP/streak |
| [12-friendship-authz.sql](sql/12-friendship-authz.sql) | 12 | Friendship authz |
| [13-recompute-no-temp-table.sql](sql/13-recompute-no-temp-table.sql) | 13 | Recompute temp-table fix |
| [14-rest-days.sql](sql/14-rest-days.sql) | 14 | Rest-day streak logic |
| [15-volume-based-prs.sql](sql/15-volume-based-prs.sql) | 15 | Volume-based PRs |
| [16-badge-metrics.sql](sql/16-badge-metrics.sql) | 16 | Badge metrics RPC |
| [17-exercise-active-flag.sql](sql/17-exercise-active-flag.sql) | 17 | Exercise active flag |
| [18-skip-persistence.sql](sql/18-skip-persistence.sql) | 18 | Skip markers |
| [19-friend-profile.sql](sql/19-friend-profile.sql) | 19 | Friend profile RPC |
| [20-production-hardening.sql](sql/20-production-hardening.sql) | 20 | **Security / integrity hardening** (see below) |
| [21-progress-photos.sql](sql/21-progress-photos.sql) | 21 | Progress photos (private, self-only) |
| [22-onboarding-state.sql](sql/22-onboarding-state.sql) | 22 | Server-side onboarding "seen" state |
| [23-tooltip-skip.sql](sql/23-tooltip-skip.sql) | 23 | "Skip tips" opt-out for contextual tooltips |
| [24-exercise-last-weight.sql](sql/24-exercise-last-weight.sql) | 24 | Last-used (not all-time-best) weight per exercise |
| [25-exercise-weight-target.sql](sql/25-exercise-weight-target.sql) | 25 | Per-exercise default weight to prefill fresh sets |
| [26-friend-profile-total-sets-fix.sql](sql/26-friend-profile-total-sets-fix.sql) | 26 | Fix `get_friend_profile` total_sets to exclude skipped sets |
| [27-web-push.sql](sql/27-web-push.sql) | 27 | Web Push subscriptions, prefs, scheduled notifications + cron RPCs |
| [28-web-push-hardening.sql](sql/28-web-push-hardening.sql) | 28 | Claim CTE join, `sent_at` client lock, `upsert_push_subscription` |
| [29-complete-session-all-prs.sql](sql/29-complete-session-all-prs.sql) | 29 | Completion modal lists every PR set (not one-per-exercise) |
| [30-notification-edge-fixes.sql](sql/30-notification-edge-fixes.sql) | 30 | Streak reminder catch-up, skip open sessions, timezone safety |
| [31-is-pr-guard-rpe-delete.sql](sql/31-is-pr-guard-rpe-delete.sql) | 31 | Ignore client `is_pr`, optional `rpe`, `delete_my_grind_data` RPC |
| [32-setup-completed.sql](sql/32-setup-completed.sql) | 32 | First-run setup wizard gate (`setup_completed_at`) |
| [33-coach.sql](sql/33-coach.sql) | 33 | Coach chat log + per-user Gemini rate limits |
| [34-coach-quota-fixes.sql](sql/34-coach-quota-fixes.sql) | 34 | Refund quota for failed Coach turns + admin dev-unlimited toggle |
| [35-coach-conversations.sql](sql/35-coach-conversations.sql) | 35 | Saved Coach chats (`coach_conversations` + message link) |
| [36-coach-actions.sql](sql/36-coach-actions.sql) | 36 | Coach action proposals (confirm-before-apply mutations) |
| [37-coach-correct-weights.sql](sql/37-coach-correct-weights.sql) | 37 | In-place Coach weight corrections (preserve skips + RPE) |
| [38-schema-integrity.sql](sql/38-schema-integrity.sql) | 38 | **Paste this in Supabase.** Badge RPC no longer trusts client hour/skips; past-date UTC+1 slack; Coach recompute uses today; delete-my-data clears Coach; comeback = 14+ days |
| [39-rest-day-skip.sql](sql/39-rest-day-skip.sql) | 39 | Home Rest today, weekly rest budget, Settings `effective_from` |
| [40-integrity-followups.sql](sql/40-integrity-followups.sql) | 40 | **Paste this in Supabase.** Warm-up-only sessions cannot complete; completed session/log writes locked; rest-cancel steal rows insert-only; rotation seed `-1`; Coach assistant insert RPC |
| [41-upsert-past-session-skip.sql](sql/41-upsert-past-session-skip.sql) | 41 | **Paste this in Supabase.** Past-edit round-trips skips, warm-ups, notes, and RPE via `upsert_past_session` |
| [42-rest-today-undo.sql](sql/42-rest-today-undo.sql) | 42 | **Paste this in Supabase.** Rest-today undo must be able to clear steal rows (`user_rest_cancels` DELETE is revoked; trigger is SECURITY DEFINER) |
| [43-rest-weekday-history.sql](sql/43-rest-weekday-history.sql) | 43 | **Paste this in Supabase.** Soft-end rest weekdays (`effective_until`) so schedule changes do not erase past streak coverage |
| [44-coach-rate-limit-lock.sql](sql/44-coach-rate-limit-lock.sql) | 44 | Per-user advisory lock in `enforce_coach_rate_limit` to close a TOCTOU race that let concurrent requests exceed the burst/daily Coach quota |
| [45-start-hour-trust-server-tz.sql](sql/45-start-hour-trust-server-tz.sql) | 45 | **Paste this in Supabase.** `complete_session` prefers a server-verified `notification_prefs.timezone` hour over the client-claimed `p_start_hour`, closing the trivial early_bird/night_owl forgery path for any user with a timezone on record |
| [46-coach-proposal-execution-integrity.sql](sql/46-coach-proposal-execution-integrity.sql) | 46 | **Paste this in Supabase, deploy with the matching app change.** Tightens `coach_action_proposals` UPDATE RLS so only the service role can write `status='executed'`/`'failed'` — closes a self-forgery path where a user could PATCH their own proposal to "executed" with a fake result without the mutation ever running |
| [47-coach-action-kinds.sql](sql/47-coach-action-kinds.sql) | 47 | **Paste this in Supabase, deploy with the matching app change.** Widens `coach_action_proposals.kind` for 11 more confirm-before-apply Coach tools (body weight, finish/undo, skip, rest, exercise edit, rotation, session-log edit, notification prefs). No new RPCs. |
| [48-week-start-sunday.sql](sql/48-week-start-sunday.sql) | 48 | **Paste this in Supabase, deploy with the matching app change.** `grind_week_start` is Sunday (not Monday) so rest budget and Home “this week” share a Sun–Sat week |
| [49-user-day-colors.sql](sql/49-user-day-colors.sql) | 49 | **Paste this in Supabase, deploy with the matching app change.** Per-day color overrides (`user_day_colors`) for Log cards, calendar, and past-log pills |
| [50-delete-my-data-complete.sql](sql/50-delete-my-data-complete.sql) | 50 | **Paste this in Supabase.** `delete_my_grind_data` also wipes `progress-photos` / `feedback-images` storage objects and orphan Coach messages |
| [51-first-session-baseline-pr.sql](sql/51-first-session-baseline-pr.sql) | 51 | **Paste this in Supabase, deploy with the matching app change.** First completed session per exercise is the PR baseline (not a PR); later sessions must beat that volume. Sets `grind.allow_session_complete` so the SQL editor can recompute `is_pr` on completed logs (same GUC as `complete_session`) |
| [52-audit-fixes.sql](sql/52-audit-fixes.sql) | 52 | **Paste this in Supabase.** Full-codebase audit fixes: dedupe the +50 streak-milestone XP bonus per date (was double-paid on a flex-day milestone), `grind_safe_local_date` STABLE not IMMUTABLE, `award_earned_badges`'s weekly window aligned to `grind_week_start` (Sunday) instead of UTC Monday, `sessions.day_type` locked once a session is completed |
| [53-day-plans-rest-longer-coach-messages.sql](sql/53-day-plans-rest-longer-coach-messages.sql) | 53 | `exercises.rest_seconds` (programmed rest per exercise), Coach messages up to 12000 chars, `apply_weekly_plan` Coach action kind |
| [54-rotation-current-day.sql](sql/54-rotation-current-day.sql) | 54 | **Paste this in Supabase.** `user_rotation.current_day` anchors the up-next pointer to a day so it survives days being added/disabled/reordered. The app works without it (skips already stick), but sequence edits re-anchor only once it's applied |
| [55-coach-dev-unlimited-restore.sql](sql/55-coach-dev-unlimited-restore.sql) | 55 | **Paste this in Supabase.** Restores the admin `coach_dev_unlimited` bypass in `enforce_coach_rate_limit()` that 44 dropped when it added the advisory lock — without it the toggle only fooled the app layer and the trigger still capped the admin at 8/10 min and 15/day. Start from this file for any future redefinition of that function |
| [56-coach-set-day-enabled.sql](sql/56-coach-set-day-enabled.sql) | 56 | **Paste this in Supabase, deploy with the matching app change.** Allows the new `set_day_enabled` Coach action ("hide / show my push 2 day") by widening the `coach_action_proposals.kind` CHECK. Without it the proposal insert fails and the Coach says it couldn't save the action |
| [57-badge-expansion.sql](sql/57-badge-expansion.sql) | 57 | **Paste this in Supabase, deploy with the matching app change.** Adds 22 badges (57 total). Moves the rules into internal `grind_award_badges_for(user)` (`award_earned_badges()` wraps it), adds `sessions.started_offline` + `user_stats.data_exported_at` with their recording RPCs, and **backfills every existing account** at the end. Start from this file for any future redefinition of the badge rules |
| [58-watch-api.sql](sql/58-watch-api.sql) | 58 | **Paste this in Supabase before deploying the watch API.** Garmin watch API ([watch-api.md](watch-api.md)): `watch_devices` (hashed per-device tokens), `create_watch_device` / `revoke_watch_device` for Settings, service-role-only `watch_authenticate` / `watch_today_context` / `watch_sync_session`, and `source` / heart rate / calories / entered unit / rest columns on `sessions` and `session_logs` |
| [59-body-data.sql](sql/59-body-data.sql) | 59 | GRIND Body ([watch-api.md](watch-api.md)): heart-rate trace, zones and training effect on `sessions`; per-set `hr_peak` / `hr_end` / `hr_rest_drop_60` on `session_logs`; owner-only `daily_body` and `body_prefs`; service-role `watch_store_session_body` / `watch_upsert_daily` / `watch_body_context`; `delete_body_data()`; `delete_my_grind_data()` also wipes the new tables; `adjust_today` added to the Coach proposal kinds. Display and advice only, never stats |
| [60-today-weight-overrides.sql](sql/60-today-weight-overrides.sql) | 60 | `sessions.weight_overrides` (exercise id → lbs, today only) and `set_session_weight_overrides(session_id, overrides)`: the Coach's "lighter weights today" prefills the open workout without touching `exercises.weight_target` |
| [61-health-foundation.sql](sql/61-health-foundation.sql) | 61 | Owner-private health connections, interval samples, revision-aware sleep, transactional batch acknowledgments, collection generations, retention and expanded health deletion. Apply before the Health release; watch batch uploads remain separately disabled. |
| [62-account-storage-cleanup.sql](sql/62-account-storage-cleanup.sql) | 62 | Account deletion requires private files to be removed through the Storage API first; replaces the obsolete direct storage-table deletion. |
| [63-health-retention.sql](sql/63-health-retention.sql) | 63 | Service-role-only `health_retention_cleanup()` for the daily retention cron: raw samples older than 180 days, batch receipts older than 30 days and expired insights. Sleep and daily history are kept. |
| [64-health-import-sources.sql](sql/64-health-import-sources.sql) | 64 | Sleep import sources (`garmin_export`, `garmin_unofficial`, `apple_health`): internal `health_import_batch`, signed-in `import_health_batch` (Settings upload) and service-role `token_import_health_batch` (Shortcut / sync script). Honours pause and deletion generations; stores no credentials. |
| [65-energy-schedule.sql](sql/65-energy-schedule.sql) | 65 | GRIND Energy: `energy_schedules` (service-role writes, owner reads), `energy_checkins` (owner RLS), `notification_prefs.energy_alerts/energy_kinds/energy_lead_min`, four `energy_*` notification kinds, and the 5-minute `grind-energy` pg_cron job that posts to `/api/cron/energy` using Vault secrets `grind_app_url` + `grind_cron_secret`. See [ENERGY.md](ENERGY.md). |
| [66-rep-lab.sql](sql/66-rep-lab.sql) | 66 | Rep lab: `rep_lab_sets` (owner reads, cascades with its session, trimmed after 365 days) and service-role `watch_store_rep_lab` behind `POST /api/watch/v1/rep-lab`. Tuning data for the watch rep counter. |
| [67-watch-telemetry.sql](sql/67-watch-telemetry.sql) | 67 | Rep lab compass, heart rate and beat intervals (`rep_lab_sets.mag_x/y/z`, `hr`, `beats`; `watch_store_rep_lab` replaced) and `watch_telemetry` (owner reads, trimmed after 365 days) with service-role `watch_store_telemetry` behind `POST /api/watch/v1/telemetry`: crashes and per-workout watch vitals. |
| [68-readiness-and-tuning.sql](sql/68-readiness-and-tuning.sql) | 68 | Morning HRV checks (`readiness_checks`, service-role `watch_store_readiness` behind `POST /api/watch/v1/readiness`, wiped by `delete_health_history`), per-exercise rep counter tuning (`rep_tuning`, `watch_rep_tuning`, `rep_tuning_candidates` for `/api/cron/rep-tuning`), and `watch_body_context` replaced to carry readiness checks and working sets for lifting load. |
| [69-all-day-sync.sql](sql/69-all-day-sync.sql) | 69 | All-day watch sync: `daily_body` gains `hr_series` and the `steps_series` / `active_series` / `floors_series` running totals, `body_sync_log` records each stored snapshot with its source (app or background, kept 14 days), `watch_upsert_daily` replaced to merge them, `delete_health_history` replaced to wipe the log. |
| [70-watch-diagnostics.sql](sql/70-watch-diagnostics.sql) | 70 | Watch diagnostics: `body_sync_log` gains `taken_at`, `battery`, `charging`, `free_mem`, the raw all-day HR samples `hr_t` / `hr_v` and a `diag` jsonb (sensor probe, firmware, previous background run), kept 30 days; `sessions_hr_shape` allows 43,200 trace readings (12 h at 1 s); `watch_upsert_daily` replaced to write them. Read with `npm run watchreport`. |
| [71-respiration-and-hr-revisions.sql](sql/71-respiration-and-hr-revisions.sql) | 71 | `daily_body.resp_series` (live respiration rate at the bucket each snapshot was taken in) and `body_sync_log.hr_avg` (each snapshot's own 15-min HR averages, to see Garmin revise history); `watch_upsert_daily` replaced to write both. |
| [72-body-signals.sql](sql/72-body-signals.sql) | 72 | Body signals: `grind_clean_bb` drops impossible Body Battery jumps and `grind_refresh_bb` derives high/low/wake/latest from the cleaned series (every stored day repaired); `daily_body.temp_series`; `body_signal_labels` (owner RLS, wiped by `delete_health_history`); `watch_body_context` carries the night series and labels; `watch_queue_body_signal` + the `body_signal` notification kind and `notification_prefs.body_signal_alerts`; `watch_upsert_daily` replaced. |
| [73-watch-write-guards.sql](sql/73-watch-write-guards.sql) | 73 | `health_retention_cleanup` deletes in 5,000-row batches with a 20 s budget and returns `more`; `grind_watch_write_guard` BEFORE INSERT triggers cap new rows per user per 24 h (rep_lab_sets 600, watch_telemetry 200, readiness_checks 30, body_sync_log 400; a re-send of an existing id always passes) and skip a `body_sync_log` snapshot already logged (same `taken_at`); existing duplicates removed. |
| [74-coach-usage-log.sql](sql/74-coach-usage-log.sql) | 74 | Coach limits count `coach_usage`, an append-only log (client select-only) written by `enforce_coach_rate_limit()`; refunds are appended rows via `grind_coach_refund_usage`, service_role only; client-callable `grind_coach_refund_message` dropped. Dev-unlimited bypass kept. Apply before deploying. |
| [75-finish-books-last-set-day.sql](sql/75-finish-books-last-set-day.sql) | 75 | `complete_session` gains `p_utc_offset_minutes` and books `local_date` to the local day of the session's last logged set (verified timezone, else the sent offset, else the client's today), clamped to [UTC start day - 1, today]; `p_local_date` stays the streak's "today" and `completed_at` stays now(), so undo still works. A workout left open and saved days later no longer lands on the save day. `uncomplete_session` recomputes against the client's today. Also revokes `grind_prune_scheduled_notifications` from `authenticated` and pins `set_user_rotation_updated_at`'s search path if that function exists. Apply before deploying. |
| [76-workout-commands.sql](sql/76-workout-commands.sql) | 76 | `session_logs.performed_at` keeps the time a set was logged independently of its insert time (trigger-preserved). |
| [77-watch-workout-batches.sql](sql/77-watch-workout-batches.sql) | 77 | Staging table for a Garmin workout that arrives in several requests, so an unfinished upload stays out of the web logger's open-session slot until its final batch. |
| [78-health-daily-samples.sql](sql/78-health-daily-samples.sql) | 78 | One usable sample per source, metric and local day, so dense streams no longer displace other sources or the oldest days in a trend. |
| [79-energy-refresh-leases.sql](sql/79-energy-refresh-leases.sql) | 79 | Energy refreshes are claimed oldest-due-first in small leases so overlapping cron runs and the invocation budget can't starve users at the end of the list. |
| [80-coach-history-cursor.sql](sql/80-coach-history-cursor.sql) | 80 | `coach_messages` index for cursor-paged history. |
| [81-workout-realtime-and-cleanup.sql](sql/81-workout-realtime-and-cleanup.sql) | 81 | Adds workout tables to the `supabase_realtime` publication so Home/Progress refresh when a workout completes on another client, plus cleanup. |
| [82-garmin-personal-sync.sql](sql/82-garmin-personal-sync.sql) | 82 | Owner-scoped Garmin Connect sync, leased ingestion, optional private datasets, and scheduled refresh. |
| [83-past-edit-keeps-watch-data.sql](sql/83-past-edit-keeps-watch-data.sql) | 83 | `upsert_past_session` keeps a workout's real start/finish and each surviving set's id, source, rest and heart-rate numbers when a finished workout is edited, so a Log → Past edit no longer detaches it from its Garmin activity. |
| [84-fitness-age.sql](sql/84-fitness-age.sql) | 84 | `fitness_profile` (birth date, sex, height) and `fitness_calibrations` (5 km / Cooper / lab / grip anchors, plus accept/reject decisions on auto-detected 5 km runs), both owner-only, for fitness age ([FITNESS-AGE-RESEARCH.md](FITNESS-AGE-RESEARCH.md)). |
| [84-watch-background-sync.sql](sql/84-watch-background-sync.sql) | 84 | A saved watch workout is immutable: `watch_ingest_saved_session` accepts retries without rewriting a completed workout the user may have edited on the phone. (Shares number 84 with fitness age; both are applied independently.) |
| [85-application-security.sql](sql/85-application-security.sql) | 85 | Application security pass: friendship participants immutable (only the addressee updates status) and tightened client privileges. Apply before deploying. |
| [86-private-profile-settings.sql](sql/86-private-profile-settings.sql) | 86 | RLS on `user_profiles` with `grind_profile_directory` for looking up other accounts. Apply after the web app uses the directory RPC. |
| [87-internal-stats-permissions.sql](sql/87-internal-stats-permissions.sql) | 87 | Stats and badge functions that take server-owned date spans are no longer callable by browser or device clients. |
| [88-session-guard-fix.sql](sql/88-session-guard-fix.sql) | 88 | **Applied 2026-11-26.** Fixes `grind_guard_session_write`, which let every REST caller through (PostgREST's `session_user` is `authenticator`, never equal to `current_user`), so anyone could insert pre-completed sessions and farm leaderboard XP. Also drops DELETE on `user_stats` and EXECUTE on trigger functions. |
| [89-watch-workout-receipts.sql](sql/89-watch-workout-receipts.sql) | 89 | Garmin workout receipts, unit-specific weight increments, previous working sets, measured rest, and workout delivery diagnostics. Apply before deploying the watch API. |
| [90-watch-load-progression.sql](sql/90-watch-load-progression.sql) | 90 | `watch_today_context` adds each exercise's working sets from its last two sessions (`recent`) so `/today` can offer the next load once it's been earned. Safe in either order: the API ignores a missing `recent`. |
| [91-watch-rep-quiet.sql](sql/91-watch-rep-quiet.sql) | 91 | `watch_rep_quiet(user, algo)`: exercises the rep counter has never counted on the current algorithm, which `/today` marks `auto: 0` so the watch skips the end-of-set wait. Service role only. |
See also [PUSH.md](PUSH.md) for VAPID keys, Vercel env, and cron setup.
See [COACH.md](COACH.md) for Gemini env, rate limits, `/api/coach/chat`, and
confirm-before-apply Coach actions (`docs/sql/36-coach-actions.sql`).

**If you already applied an older 27:** run **28** next. Fresh installs can apply the
updated **27** alone (includes the hardening) or 27 then 28 (idempotent).

## Deploying 38

`38-schema-integrity.sql` must be applied **before** (or with) the app that
calls `award_earned_badges()` with no args and `complete_session(..., p_start_hour)`.

1. Run `docs/sql/38-schema-integrity.sql` in the Supabase SQL editor.
   If a previous attempt failed with `SESSION_COMPLETION_FIELDS_FORBIDDEN`,
   the transaction rolled back — run `rollback;` if the editor says it is
   aborted, then paste the **current** 38 (the start_hour backfill now sets
   `grind.allow_session_complete`, same as `complete_session`).
2. Sanity checks:
   - `select proname, pg_get_function_identity_arguments(oid) from pg_proc where proname = 'award_earned_badges';` — includes a zero-arg overload
   - `select grind_safe_past_date(current_date + 1);` — returns UTC today or UTC+1, not rewritten further back
3. Deploy the app.

**Rest-today skip (39):** paste and run `docs/sql/39-rest-day-skip.sql` **before**
deploying the app that shows Rest today on Home / calls `toggle_rest_today`.
If schema-integrity **38** was already applied on that project, still run 39
after it (39 is numbered past 38 on purpose). The file is two transactions so
it does not deadlock against in-flight streak RPCs (`40P01` on
`user_rest_days` + `user_rest_dates`). If the SQL editor still wraps the paste
as one transaction and you get a deadlock, run each `begin`/`commit` half as
its own editor run — both halves are idempotent.

**Integrity follow-ups (40):** paste and run `docs/sql/40-integrity-followups.sql`
**after** 38 and 39, **before** (or with) the app that calls
`grind_insert_coach_assistant` and treats warm-up-only sessions as unfinished.
Sanity checks:

- Completing a session that only has `is_warmup` sets raises `NO_WORKING_SETS`
- Direct `DELETE` of a completed session is rejected by RLS
- `select proname from pg_proc where proname = 'grind_insert_coach_assistant';`

**Past-edit skip + RPE fidelity (41):** paste and run `docs/sql/41-upsert-past-session-skip.sql`
**before** (or with) the app that round-trips warm-ups, skip markers, notes, and RPE on
`/log/past` edits. Without it, skip markers and RPE are silently dropped on save.
Signature of `upsert_past_session` is unchanged; JSON row shape gains `is_skipped` and
optional `rpe`. Sanity check: saving a past edit that includes a skip-marker row
(`is_skipped: true`, null weight/reps) keeps that row after reload, and existing
RPE values survive a weight-only edit.

**Rest-today undo (42):** paste and run `docs/sql/42-rest-today-undo.sql` **before**
(or with) the app that lets Home undo Rest today. 40 already intended this
(`grind_guard_rest_date_delete` as SECURITY DEFINER); 42 re-asserts it and
clears steal rows inside `toggle_rest_today` itself. Without it, undoing a
one-off rest day can fail with permission denied on `user_rest_cancels`.

## Deploying 20

`20-production-hardening.sql` must be applied before the app that consumes it.

1. Run `docs/sql/20-production-hardening.sql` in the Supabase SQL editor.
2. Sanity checks:
   - `select * from grind_stats_drift();` — non-admin fails with `ADMIN_REQUIRED`
   - Completing with zero working sets raises `NO_WORKING_SETS`
   - Direct insert of a completed session is rejected by the session write guard
3. Deploy the app.
4. In Supabase Auth dashboard → enable **Leaked password protection** (project setting; not in SQL).

### What 20 changes

- Admin-only `grind_stats_drift`
- `complete_session` requires ≥1 non-skipped **working** set with weight+reps (warm-ups excluded as of **40**)
- Transactional `upsert_past_session` (no client delete-then-insert of logs)
- Partial unique indexes: one open session per day_type; one completed per local_date+day_type
- `start_or_resume_session` atomic open-session create
- `award_earned_badges` server-side; revoke client INSERT/UPDATE/DELETE on `user_badges` (live signature is zero-arg as of **38**)
- 10-minute window for `uncomplete_session` enforced in Postgres
- `grind_dates_connected` self-only
- `get_exercise_bests` + `grind_home_history` aggregate helpers
- Owner delete policy on `feedback-images`

## PWA / service worker note

GRIND ships a minimal service worker (`public/sw.js`) for an offline shell page
and Web Push handlers. Live set writes that fail after retries are queued in
`localStorage` (`offlineQueue.ts`) and flushed on reconnect / before finish.
Starting a session and calling `complete_session` still require connectivity.
Apply migration **27** (and **28** if needed) and set VAPID / `CRON_SECRET` /
`SUPABASE_SERVICE_ROLE_KEY` before relying on
push (see [PUSH.md](PUSH.md)). If an older 27 was already applied, run **28** as well.

## Workout integrity release

Apply migrations 76 through 81 in filename order before deploying the web
client or sideloading the Garmin build. Verify all six versions with
`npm run migrations:check`. Confirm the `grind-energy` job is active and has
recent executions in `cron.job_run_details`. After the web deploy, check
`notification_prefs.energy_refresh_last_ok_at` for opted-in users to confirm
that the HTTP worker ran and advanced its leases.
