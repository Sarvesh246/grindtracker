import { getLoadSuggestion, type LoadSuggestion } from '@/lib/utils/loadProgression'

type PreviousLog = {
  exercise_id: string
  set_number: number
  weight: number | null
  reps: number | null
  is_skipped: boolean
  is_warmup: boolean
}
import { performance as serverClock } from 'node:perf_hooks'
import { cookies } from 'next/headers'
import { enabledDayKeys } from '@/lib/utils/dayKeys'
import { createClient, getAuthUser } from '@/lib/supabase/server'
import { readWithRetry } from '@/lib/supabase/readWithRetry'
import { redirect } from 'next/navigation'
import HomeDashboard from './HomeDashboard'
import type { UserRotation } from '@/lib/types'
import { effectiveSequence, nextDay as nextDayFromRotation, resolveRotationIndex } from '@/lib/utils/rotation'
import { isAdminEmail } from '@/lib/utils/admin'
import {
  DEMO_IDENTITY,
  DEMO_TOTAL_PRS,
  DEMO_LAST_SESSION_LOGS,
  demoHomeStats,
  demoLastSession,
  demoCompletedLocalDates,
} from '@/lib/demoMode/fakeData'

export default async function HomePage() {
  const renderStart = serverClock.now()
  const supabase = await createClient()

  const user = await getAuthUser()
  if (!user) redirect('/login')
  const authMS = serverClock.now() - renderStart
  const initialStart = serverClock.now()
  // Stamped before the reads, so the dashboard can tell a render it is being
  // shown hours later (service-worker replay, restored PWA) from a live one.
  // A server component runs once per request; the per-request clock is the point.
  // eslint-disable-next-line react-hooks/purity
  const renderedAt = Date.now()

  // Parallelize independent dashboard reads. History uses bounded SQL aggregates
  // (docs/sql/20-production-hardening.sql) instead of fetching every session row.
  //
  // The reads that decide "is this a returning user" go through `readWithRetry`.
  // Every result here is destructured as `{ data }` with the error dropped, so
  // one transient failure among a dozen parallel reads used to render an
  // established account its first-run dashboard (welcome hero, level 0, streak
  // 0) — indistinguishable from a genuinely empty account, and "fixed" only by
  // reopening the app. Retry first; then refuse to render the empty state (see
  // `statsUnavailable` / `restDataUnavailable` below).
  const [
    { data: profile },
    { data: stats },
    { data: activeRows },
    { data: lastSession },
    { data: dayTypeRows },
    { data: rotationRow },
    { data: flexRows },
    { data: history },
    { count: totalPRs },
    { data: restDayRows, error: restDayError },
    { data: restDateRows, error: restDateError },
    { data: restCancelRows, error: restCancelError },
  ] = await Promise.all([
    supabase.from('user_profiles').select('display_name, username').eq('id', user.id).maybeSingle(),
    // Every account is seeded a `user_stats` row at signup and the client has no
    // delete privilege on it (migration `11-server-side-xp.sql`), so a null row
    // is ALWAYS a failed read — never a new user. Retry it like an error.
    readWithRetry(
      'home:user_stats',
      () => supabase.from('user_stats').select('*').eq('user_id', user.id).maybeSingle(),
      // Three attempts, not the default two: this is the one read whose absence
      // changes what kind of account the dashboard thinks it's rendering, and
      // the client-side recovery in HomeDashboard is a fallback, not a plan.
      { attempts: 3, failed: r => r.error != null || r.data == null },
    ),
    supabase
      .from('sessions')
      .select('id, day_type, started_at')
      .eq('user_id', user.id)
      .is('completed_at', null)
      .order('started_at', { ascending: false })
      .limit(10),
    readWithRetry('home:last_session', () =>
      supabase
        .from('sessions')
        .select('*')
        .eq('user_id', user.id)
        .not('completed_at', 'is', null)
        .order('completed_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ),
    // Empty here means "no days configured", which drives `hasDays` and the
    // "set up your first day" copy — worth a retry before believing it.
    readWithRetry('home:exercise_days', () => supabase.from('exercises').select('day_type, active')),
    supabase.from('user_rotation').select('*').eq('user_id', user.id).maybeSingle(),
    supabase.from('user_flex_days').select('day_key').eq('user_id', user.id),
    readWithRetry('home:history', () => supabase.rpc('grind_home_history', { p_lookback_days: 90 })),
    supabase
      .from('session_logs')
      .select('sessions!inner(user_id)', { count: 'exact', head: true })
      .eq('is_pr', true)
      .eq('sessions.user_id', user.id),
    // Rest days decide whether a gap since the last workout broke the streak.
    // A failed read here reads as "no rest days configured", which is exactly
    // the input that makes the client zero a perfectly good streak.
    readWithRetry('home:rest_days', () =>
      supabase
        .from('user_rest_days')
        .select('day_of_week, effective_from, effective_until')
        .eq('user_id', user.id),
    ),
    readWithRetry('home:rest_dates', () =>
      supabase.from('user_rest_dates').select('rest_date').eq('user_id', user.id),
    ),
    readWithRetry('home:rest_cancels', () =>
      supabase.from('user_rest_cancels').select('rest_date').eq('user_id', user.id),
    ),
  ])

  const initialReadMS = serverClock.now() - initialStart
  const followupStart = serverClock.now()

  const demoModePref = (await cookies()).get('grind_demo_mode_pref')?.value
  const demoMode = demoModePref === 'on' && isAdminEmail(user.email)

  // Stats row missing after the retry above = the read failed, full stop. The
  // dashboard renders an explicit "couldn't load" state for this instead of
  // level 0 / streak 0 / "log your first session", which is what an existing
  // user actually saw when one read blipped.
  const statsUnavailable = !demoMode && !stats
  // Same idea for the rest-day reads: without them the client can't tell a
  // covered gap from a broken streak, so it must not zero the streak.
  const restDataUnavailable =
    !demoMode && (restDayError != null || restDateError != null || restCancelError != null)

  const fullName = ((user.user_metadata?.full_name as string) || profile?.display_name || '').trim()
  const firstName = demoMode
    ? DEMO_IDENTITY.displayName.split(/\s+/)[0]
    : fullName.split(/\s+/)[0] || profile?.username || 'there'

  // Working-set count only (skip markers never count toward save eligibility).
  // Fetch every open session (cap 10) so overnight orphans aren't hidden when
  // another day-type session is also incomplete.
  //
  // One `in()` query instead of one count per open session (was a sequential
  // N+1 of up to 10 round trips on the home render's critical path), started
  // now so it overlaps the last-session and next-day reads below.
  const openIds = (activeRows ?? []).map(r => r.id)
  const activeCountsPromise = openIds.length
    ? supabase
        .from('session_logs')
        .select('session_id')
        .in('session_id', openIds)
        .eq('is_skipped', false)
        .eq('is_warmup', false)
        .not('weight', 'is', null)
    : Promise.resolve({ data: [] as { session_id: string }[] })
  const lastLogsPromise = lastSession
    ? supabase
        .from('session_logs')
        .select('weight, reps, is_warmup, is_skipped, exercise_id, set_number, created_at, exercises(name, day_type, active, sets_target, reps_target, weight_target)')
        .eq('session_id', lastSession.id)
        .order('created_at', { ascending: true })
    : Promise.resolve({ data: null })
  // The same day's session before it: a fixed rep target ("3x12") only earns
  // more weight once it's been hit at one load twice in a row.
  const previousLogsPromise = lastSession && !demoMode
    ? (async () => {
        const { data: prior } = await supabase
          .from('sessions')
          .select('id')
          .eq('user_id', user.id)
          .eq('day_type', lastSession.day_type)
          .not('completed_at', 'is', null)
          .lt('completed_at', lastSession.completed_at)
          .order('completed_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        if (!prior) return [] as PreviousLog[]
        const { data } = await supabase
          .from('session_logs')
          .select('exercise_id, set_number, weight, reps, is_skipped, is_warmup')
          .eq('session_id', prior.id)
        return (data ?? []) as PreviousLog[]
      })().catch(() => [] as PreviousLog[])
    : Promise.resolve([] as PreviousLog[])

  let lastSessionLogs: { exercise_name: string; weight: number | null; sets: number; reps: number | null }[] = []
  const loadSuggestions: LoadSuggestion[] = []
  if (lastSession) {
    const { data: logs } = await lastLogsPromise

    if (logs) {
      type LogRow = {
        exercise_name: string
        weight: number | null
        sets: number
        reps: number | null
        firstLoggedAt: string
      }
      const byExercise: Record<string, LogRow> = {}
      const workingSets = new Map<string, Parameters<typeof getLoadSuggestion>[1]>()
      const exercisePlans = new Map<string, Parameters<typeof getLoadSuggestion>[0]>()
      for (const log of logs) {
        const exercises = log.exercises as unknown as
          (Parameters<typeof getLoadSuggestion>[0] & { day_type: string; active: boolean }) | null
        const exercise = Array.isArray(exercises) ? exercises[0] : exercises
        const name = exercise?.name ?? 'Unknown'
        if (!demoMode && !log.is_warmup && exercise?.active && exercise.day_type === lastSession.day_type) {
          const rows = workingSets.get(log.exercise_id) ?? []
          rows.push(log)
          workingSets.set(log.exercise_id, rows)
          exercisePlans.set(log.exercise_id, { ...exercise, id: log.exercise_id })
        }
        if (!byExercise[log.exercise_id]) {
          byExercise[log.exercise_id] = {
            exercise_name: name,
            weight: null,
            sets: 0,
            reps: null,
            firstLoggedAt: log.created_at,
          }
        }
        // Working sets only — skip markers and warm-ups never count toward
        // the Last Workout set tally (same filter as activeSession.loggedSets).
        if (log.is_warmup || log.is_skipped || log.weight === null) continue
        const entry = byExercise[log.exercise_id]
        entry.sets += 1
        if (entry.weight === null || log.weight > entry.weight) {
          entry.weight = log.weight
          entry.reps = log.reps
        }
      }
      const previousSets = new Map<string, PreviousLog[]>()
      for (const log of await previousLogsPromise) {
        if (log.is_warmup) continue
        previousSets.set(log.exercise_id, [...(previousSets.get(log.exercise_id) ?? []), log])
      }
      for (const [id, exercise] of exercisePlans) {
        const suggestion = getLoadSuggestion(exercise, workingSets.get(id) ?? [], previousSets.get(id))
        if (suggestion) loadSuggestions.push(suggestion)
      }

      // Drop exercises that only had skips/warm-ups (sets === 0).
      lastSessionLogs = Object.values(byExercise)
        .filter(row => row.sets > 0)
        .sort((a, b) => a.firstLoggedAt.localeCompare(b.firstLoggedAt))
        .map(({ firstLoggedAt: _, ...row }) => row)
    }
  }

  const dayKeys = enabledDayKeys(dayTypeRows ?? [])
  const rotation = (rotationRow as UserRotation | null)
  const flexDays = new Set((flexRows ?? []).map(r => r.day_key))
  const seq = effectiveSequence(rotation, dayKeys, flexDays)
  // Same resolver Log's UP NEXT, skip and finish use (rotation.ts), so a skip
  // sticks and a sequence change can't leave the suggestion a slot off.
  const resolvedRotationIndex = resolveRotationIndex(
    seq,
    rotation,
    lastSession?.completed_at
      ? { day: lastSession.day_type, completedAt: lastSession.completed_at }
      : null,
  )
  const nextDay = nextDayFromRotation(seq, resolvedRotationIndex) ?? dayKeys.sort()[0] ?? 'push'

  // grind_home_history backs "This Week"/"This Month" counts, the overdue-day
  // nudge, and last-trained-per-day — a silently blank result here is
  // indistinguishable from a genuinely brand-new account, so it goes through
  // `readWithRetry` above, which retries and reports the failure rather than
  // letting an empty result pass as if there were nothing to show.
  const historyPayload = (history ?? {}) as {
    last_trained_by_day?: Record<string, string | null>
    recent_local_dates?: string[]
  }
  const lastTrainedByDay: Record<string, string | null> = {}
  for (const key of dayKeys) lastTrainedByDay[key] = null
  const rpcLast = historyPayload.last_trained_by_day ?? {}
  for (const [k, v] of Object.entries(rpcLast)) {
    if (k in lastTrainedByDay || dayKeys.includes(k)) lastTrainedByDay[k] = v
  }

  const [{ data: nextDayExercises }, { data: activeCountRows }] = await Promise.all([
    supabase
      .from('exercises')
      .select('name')
      .eq('day_type', nextDay)
      .eq('active', true)
      .order('sort_order', { ascending: true }),
    activeCountsPromise,
  ])

  if (process.env.GRIND_PROFILE_HOME === '1') {
    console.info('[grind] Home timings', {
      authMs: Math.round(authMS), parallelReadsMs: Math.round(initialReadMS),
      followupMs: Math.round(serverClock.now() - followupStart),
      activeSessions: openIds.length,
    })
  }

  const loggedBySession = new Map<string, number>()
  for (const r of activeCountRows ?? []) {
    loggedBySession.set(r.session_id, (loggedBySession.get(r.session_id) ?? 0) + 1)
  }
  const activeSessions = (activeRows ?? []).map(row => ({
    id: row.id as string,
    day_type: row.day_type as string,
    started_at: row.started_at as string,
    loggedSets: loggedBySession.get(row.id) ?? 0,
  }))

  // completedAt stays as local_date strings so week/month bucketing is timezone-safe.
  const completedLocalDates = historyPayload.recent_local_dates ?? []

  // Demo Mode fabricates level/streak/workout numbers, the last-session band,
  // and recent activity — never the real ones. Day/rotation/exercise
  // structure (nextDay, rotationSeq, lastTrainedByDay, rest days) stays real:
  // it's app configuration, not personal identity or performance data.
  // activeSessions is forced empty so the resume banner (and its real writes,
  // see HomeDashboard.handleSaveActive/handleExitActive) never renders.
  return (
    <HomeDashboard
      stats={demoMode ? demoHomeStats() : stats}
      userId={user.id}
      renderedAt={renderedAt}
      statsUnavailable={statsUnavailable}
      restDataUnavailable={restDataUnavailable}
      recurringRestDays={(restDayRows ?? [])
        .filter(r => r.effective_until == null)
        .map(r => r.day_of_week)}
      restDates={(restDateRows ?? []).map(r => r.rest_date)}
      restCancels={(restCancelRows ?? []).map(r => r.rest_date)}
      restIntervals={(restDayRows ?? []).map(r => ({
        dayOfWeek: r.day_of_week as number,
        effectiveFrom: (r.effective_from as string) || '1970-01-01',
        effectiveUntil: (r.effective_until as string | null) ?? null,
      }))}
      activeSessions={demoMode ? [] : activeSessions}
      lastSession={demoMode ? demoLastSession() : (lastSession ?? null)}
      lastSessionLogs={demoMode ? DEMO_LAST_SESSION_LOGS : lastSessionLogs}
      loadSuggestions={loadSuggestions}
      nextDay={nextDay}
      nextDayExercises={(nextDayExercises ?? []).map(e => e.name)}
      hasDays={dayKeys.length > 0}
      rotationSeq={seq}
      rotationIndex={resolvedRotationIndex}
      lastTrainedByDay={lastTrainedByDay}
      firstName={firstName}
      completedAt={demoMode ? demoCompletedLocalDates() : completedLocalDates}
      totalPRs={demoMode ? DEMO_TOTAL_PRS : (totalPRs ?? 0)}
    />
  )
}
