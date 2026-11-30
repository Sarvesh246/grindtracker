export interface Exercise {
  id: string
  name: string
  day_type: string
  sets_target: number
  reps_target: string
  /** Canonical lbs. The weight to prefill a fresh set with when a live workout
   *  starts — set by the user when adding/editing the exercise, independent of
   *  what was actually lifted last session (see docs/sql/25). Null = fall back
   *  to last session's weight (get_exercise_last_weights), same as before. */
  weight_target: number | null
  sort_order: number
  active: boolean
  /** Rest the plan calls for after a working set (seconds). Null = use the
   *  user's default. A rest picked on the timer still wins (restPref.ts). */
  rest_seconds?: number | null
  watch_step_lbs?: number | null
  watch_step_kg?: number | null
  created_at: string
}

export interface Session {
  id: string
  user_id: string
  day_type: string
  started_at: string
  completed_at: string | null
  /** Authoritative streak/calendar day (YYYY-MM-DD), set server-side on complete. */
  local_date?: string | null
  /** Local wall-clock hour (0–23) at live complete; null for past-logged sessions. */
  start_hour?: number | null
  xp_earned: number
  note: string | null
  created_at: string
}

export interface SessionLog {
  id: string
  session_id: string
  exercise_id: string
  set_number: number
  weight: number | null
  reps: number | null
  is_pr: boolean
  is_warmup?: boolean
  is_skipped?: boolean
  note?: string | null
  /** Optional RPE 1–10 (docs/sql/29). */
  rpe?: number | null
  created_at: string
}

export interface UserStats {
  id: string
  user_id: string
  xp_total: number
  level: number
  current_streak: number
  longest_streak: number
  last_workout_date: string | null
  total_workouts: number
  created_at: string
  updated_at: string
}

export interface UserBadge {
  id: string
  user_id: string
  badge_id: string
  earned_at: string
}

export interface UserProfile {
  id: string
  username: string
  display_name: string
  avatar_url: string | null
  created_at: string
  /** Null until first-run setup finishes (migration 32). */
  setup_completed_at?: string | null
}

export interface Friendship {
  id: string
  requester_id: string
  addressee_id: string
  status: 'pending' | 'accepted'
  created_at: string
}

export interface LeaderboardEntry {
  user_id: string
  username: string
  display_name: string
  avatar_url: string | null
  xp_total: number
  level: number
  current_streak: number
  total_workouts: number
  best_lift: number
}

/** Shape returned by the `get_friend_profile` RPC (docs/sql/19-friend-profile.sql). */
export interface FriendProfile {
  user_id: string
  username: string
  display_name: string
  avatar_url: string | null
  joined_at: string
  xp_total: number
  level: number
  current_streak: number
  longest_streak: number
  total_workouts: number
  total_prs: number
  total_sets: number
  days_active: number
  badge_ids: string[]
}

export type DayCategory = 'push' | 'pull' | 'legs' | 'other'

export interface UserDayCategory {
  user_id: string
  day_key: string
  category: DayCategory
  created_at: string
}

/** Optional per-day color override (`user_day_colors`, migration 49). */
export interface UserDayColor {
  user_id: string
  day_key: string
  /** Canonical `#rrggbb`. */
  color: string
}

export type FeedbackCategory = 'bug' | 'feature' | 'improvement' | 'other'

export interface Feedback {
  id: string
  user_id: string
  /** Identity snapshot taken at submit time — survives username changes. */
  username: string | null
  email: string | null
  category: FeedbackCategory
  message: string
  /** Object paths in the private `feedback-images` bucket, not URLs. */
  image_paths: string[]
  is_anonymous: boolean
  is_read: boolean
  is_starred: boolean
  created_at: string
}

export interface UserRotation {
  user_id: string
  mode: 'auto' | 'manual'
  sequence: string[]
  current_index: number
  /** Day at `current_index` when written (migration `54`); see resolveRotationIndex. */
  current_day?: string | null
  updated_at: string
}

/** One calendar date's progress-photo entry (docs/sql/21-progress-photos.sql). */
export interface ProgressPhotoGroup {
  id: string
  user_id: string
  taken_date: string
  /** Snapshot label at save time, e.g. 'push'/'pull'/'legs'/custom, or null = None/N/A. */
  day_type: string | null
  note: string | null
  created_at: string
}

/** An individual photo within a ProgressPhotoGroup. */
export interface ProgressPhoto {
  id: string
  group_id: string
  /** Object path in the private `progress-photos` bucket, not a URL. */
  storage_path: string
  sort_order: number
  created_at: string
}

/** Per-user Web Push preferences (docs/sql/27-web-push.sql). */
export interface NotificationPrefs {
  user_id: string
  enabled: boolean
  rest_complete: boolean
  rest_warning_10s: boolean
  workout_status: boolean
  streak_reminder: boolean
  streak_reminder_hour: number
  timezone: string
  updated_at?: string
}

/** Shape returned by the `complete_session` RPC (docs/sql/11-server-side-xp.sql). */
export interface CompleteSessionResult {
  xp_earned: number
  xp_total: number
  prev_level: number
  level: number
  leveled_up: boolean
  current_streak: number
  longest_streak: number
  last_workout_date: string | null
  total_workouts: number
  pr_count: number
  pr_exercises: { name: string; weight: number; reps: number }[]
}
