interface ExercisePlan {
  id: string
  name: string
  sets_target: number
  reps_target: string
  weight_target: number | null
}

interface LoggedSet {
  set_number: number
  weight: number | null
  reps: number | null
  is_skipped: boolean
}

export interface LoadSuggestion {
  exercise: ExercisePlan
  weight: number
  reps: number[]
  range: string
}

const SAME = 0.05

/** "8-12" → [8, 12]; "12" or "10 each" → [12, 12]; timed or unparseable targets → null. */
export function repGoal(target: string): [number, number] | null {
  if (/\b(sec|secs|second|seconds|min|mins|minute|minutes|s)\b/i.test(target)) return null
  const range = /^\s*(\d+)\s*[-–—]\s*(\d+)\s*(?:each|reps?)?\s*$/i.exec(target)
  if (range) {
    const lo = Number(range[1]), hi = Number(range[2])
    return lo >= 1 && hi > lo ? [lo, hi] : null
  }
  const fixed = /^\s*(\d+)\s*(?:each|reps?)?\s*$/i.exec(target)
  if (!fixed || Number(fixed[1]) < 1) return null
  return [Number(fixed[1]), Number(fixed[1])]
}

/**
 * The session's working load and its reps, or null when the session doesn't
 * show the plan done at one load. Lighter sets before the first set at the
 * top load are a ramp-up (85, 100, 100) and don't block it, as long as at
 * least two sets were done at the top load; a lighter set after it is a
 * drop and does.
 */
function topLoad(exercise: ExercisePlan, rows: LoggedSet[]): { weight: number; reps: number[] } | null {
  const sets = [...rows].sort((a, b) => a.set_number - b.set_number)
  if (sets.length < exercise.sets_target) return null
  if (sets.some(set => set.is_skipped || set.weight == null || set.reps == null)) return null
  const weight = Math.max(...sets.map(set => set.weight as number))
  if (!(weight > 0)) return null
  const first = sets.findIndex(set => Math.abs((set.weight as number) - weight) <= SAME)
  const top = sets.slice(first)
  if (top.some(set => Math.abs((set.weight as number) - weight) > SAME)) return null
  if (first > 0 && top.length < 2) return null
  return { weight, reps: top.map(set => set.reps as number) }
}

/**
 * Double progression: suggest more weight once every working set at the
 * session's load reaches the top of the rep range. A fixed target ("3x12")
 * has no headroom to read, so it needs the target hit at the same load in
 * two sessions in a row (`previous` is the session before `rows`).
 */
export function getLoadSuggestion(
  exercise: ExercisePlan,
  rows: LoggedSet[],
  previous?: LoggedSet[] | null,
): LoadSuggestion | null {
  const goal = repGoal(exercise.reps_target)
  if (!goal) return null
  const now = topLoad(exercise, rows)
  if (!now || now.reps.some(reps => reps < goal[1])) return null
  if (exercise.weight_target != null && Math.abs(exercise.weight_target - now.weight) > SAME) return null
  if (goal[0] === goal[1]) {
    const before = previous ? topLoad(exercise, previous) : null
    if (!before || Math.abs(before.weight - now.weight) > SAME || before.reps.some(reps => reps < goal[1])) return null
  }
  return {
    exercise,
    weight: now.weight,
    reps: now.reps,
    range: goal[0] === goal[1] ? `${goal[0]}` : `${goal[0]}–${goal[1]}`,
  }
}
