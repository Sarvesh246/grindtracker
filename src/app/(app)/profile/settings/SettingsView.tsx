'use client'
import { Fragment, useState, useEffect, useCallback, useId, useMemo, useRef, type CSSProperties, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient, getClientUser } from '@/lib/supabase/client'
import { demoSafeClient } from '@/lib/demoMode/demoSafeSupabase'
import { useUnit } from '@/lib/contexts/UnitContext'
import { useToast } from '@/lib/contexts/ToastContext'
import { getDefaultRest, setDefaultRest, getPauseRestOnExit, setPauseRestOnExit } from '@/lib/hooks/useRestTimer'
import {
  DEFAULT_WARMUP_PERCENTS,
  MAX_WARMUP_SETS,
  clampWarmupPercent,
  formatWarmupPercentsList,
  readWarmupPercents,
  writeWarmupPercents,
} from '@/lib/utils/warmupPrefs'
import { useTheme } from '@/lib/contexts/ThemeContext'
import ThemeToggle from '@/components/ThemeToggle'
import CoachFabIcon from '@/components/coach/CoachFabIcon'
import { requestOpenCoach } from '@/lib/coach/openCoachBus'
import { isAppleMobileDevice, isIOSSafari } from '@/components/landing/installApp'
import { useMotionPref } from '@/lib/contexts/MotionContext'
import { useDemoMode } from '@/lib/contexts/DemoModeContext'
import FeedbackModal from '@/components/FeedbackModal'
import WatchDevices from './WatchDevices'
import { markAppDataStale, resetAppDataCache } from '@/lib/cache/appDataCache'
import { clearLastKnownStats } from '@/lib/cache/lastKnownStats'
import { clearOfflineCaches } from '@/lib/offline/clearOnSignOut'
import { localDateKey } from '@/lib/utils/formatting'
import {
  downloadJson,
  downloadText,
  exportFilename,
  sessionsLogsToCsv,
  type GrindExportPayload,
} from '@/lib/utils/exportData'
import { purgeWorkoutStore } from '@/lib/offline/workoutStore'
import { exportPages } from '@/lib/utils/exportPages'
import { reportError } from '@/lib/utils/reportError'
import Dialog from '@/components/ui/Dialog'
import Input from '@/components/ui/Input'
import Button from '@/components/ui/Button'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import { ChevronLeft } from '@/components/ui/Icons'
import { DEFAULT_BODY_PREFS, type BodyPrefs } from '@/lib/body/queries'
import HealthSettings from '@/components/health/HealthSettings'
import HealthImportSettings from '@/components/health/HealthImportSettings'
import { useTour, type TourStep } from '@/components/onboarding/Tour'
import { useOnboarding } from '@/lib/contexts/OnboardingContext'
import {
  cancelLocalRestFallback,
  closeGrindNotifications,
  fetchNotificationPrefs,
  getPushDeviceStatus,
  isStandalonePwa,
  saveNotificationPrefs,
  subscribeToPush,
  type NotificationPrefs,
  type PushDeviceStatus,
} from '@/lib/push'

const REST_DAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] // 0=Sun..6=Sat
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
/** Typed confirmation for wiping the account — case-insensitive. */
const DELETE_DATA_PHRASE = 'DELETE'

/** Session ids per `.in()` batch when exporting — keeps each GET URL well under
 *  the request-line limit a few thousand workouts would otherwise blow past. */
const EXPORT_ID_CHUNK = 200

const titleStyle: CSSProperties = {
  fontSize: '14px',
  color: 'var(--text-primary)',
  fontWeight: 600,
  marginBottom: '2px',
}

const hintStyle: CSSProperties = {
  fontSize: '12px',
  color: 'var(--text-muted)',
}

const dividerStyle: CSSProperties = {
  height: '1px',
  backgroundColor: 'var(--border)',
}

function Switch({
  checked,
  onClick,
  disabled,
  ariaLabel,
}: {
  checked: boolean
  onClick: () => void
  disabled?: boolean
  ariaLabel: string
}) {
  return (
    <button
      type="button"
      className="hit-44"
      data-haptic="light"
      onClick={onClick}
      disabled={disabled}
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      style={{
        width: '44px',
        height: '26px',
        flexShrink: 0,
        borderRadius: '9999px',
        border: 'none',
        position: 'relative',
        cursor: disabled ? 'wait' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        backgroundColor: checked ? 'var(--accent)' : 'var(--surface-elevated)',
        boxShadow: checked ? 'none' : 'inset 0 0 0 1px var(--border)',
        transition: 'background-color 150ms ease',
      }}
    >
      <span style={{
        position: 'absolute',
        top: '3px',
        left: '3px',
        transform: checked ? 'translateX(18px)' : 'translateX(0)',
        width: '20px',
        height: '20px',
        borderRadius: '9999px',
        backgroundColor: checked ? 'var(--on-accent)' : 'var(--text-muted)',
        transition: 'transform 150ms ease',
      }} />
    </button>
  )
}

function NavRow({
  title,
  hint,
  onClick,
  href,
  disabled,
  icon,
}: {
  title: string
  hint: string
  onClick?: () => void
  href?: string
  disabled?: boolean
  icon: ReactNode
}) {
  const body = (
    <>
      <div>
        <div style={titleStyle}>{title}</div>
        <div style={hintStyle}>{hint}</div>
      </div>
      <span style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        width: '32px', height: '32px', flexShrink: 0,
        borderRadius: '9999px',
        backgroundColor: 'var(--surface-elevated)',
        border: '1px solid var(--border)',
        color: 'var(--accent-text)',
      }}>
        {icon}
      </span>
    </>
  )

  if (href) {
    return (
      <Link
        href={href}
        data-haptic="light"
        style={{
          position: 'relative',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          gap: '12px', textDecoration: 'none',
        }}
      >
        {body}
      </Link>
    )
  }

  return (
    <button
      type="button"
      data-haptic="light"
      onClick={onClick}
      disabled={disabled}
      style={{
        position: 'relative',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        gap: '12px', width: '100%',
        background: 'transparent', border: 'none', padding: 0,
        cursor: disabled ? 'default' : 'pointer', textAlign: 'left',
        opacity: disabled ? 0.7 : 1,
      }}
    >
      {body}
    </button>
  )
}

function Section({ label, children, span, grid }: {
  label: string
  children: ReactNode
  span?: boolean
  grid?: boolean
}) {
  return (
    <section className={span ? 'settings-section settings-span' : 'settings-section'}>
      <h3 className="settings-section-title">{label}</h3>
      <div className={grid ? 'settings-card settings-card--grid' : 'settings-card'}>
        {children}
      </div>
    </section>
  )
}

function TabIcon({ children }: { children: ReactNode }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}

type SettingsTab = 'general' | 'training' | 'alerts' | 'watch' | 'account'
type DeviceStatus = PushDeviceStatus | 'loading' | 'install' | 'open-safari'

const DEVICE_STATUS_TEXT: Record<DeviceStatus, string> = {
  loading: 'Checking this device…',
  install: 'In Safari, tap Share, then Add to Home Screen. Open GRIND from its icon to set up alerts.',
  'open-safari': 'Open GRIND in Safari, then use Share and Add to Home Screen to set up alerts.',
  unsupported: 'This browser does not support push notifications.',
  blocked: 'Notifications are blocked here. Allow them in your browser or device settings.',
  setup: 'Set up push notifications to receive alerts here.',
  subscribed: 'This browser has a push subscription.',
  unavailable: 'Could not check this device’s push subscription.',
}

const SETTINGS_TABS: { id: SettingsTab; label: string; short: string; hint: string; icon: ReactNode }[] = [
  {
    id: 'general', label: 'General', short: 'General', hint: 'Theme, units and help',
    icon: <TabIcon><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></TabIcon>,
  },
  {
    id: 'training', label: 'Training', short: 'Training', hint: 'Rest and warm-ups',
    icon: <TabIcon><path d="M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11" /></TabIcon>,
  },
  {
    id: 'alerts', label: 'Notifications', short: 'Alerts', hint: 'Streak and rest reminders',
    icon: <TabIcon><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" /></TabIcon>,
  },
  {
    id: 'watch', label: 'Watch & Health', short: 'Health', hint: 'Garmin, sleep and privacy',
    icon: <TabIcon><rect x="6" y="6" width="12" height="12" rx="3" /><path d="M9 6l.6-3h4.8l.6 3M9 18l.6 3h4.8l.6-3M12 9.5V12l1.5 1" /></TabIcon>,
  },
  {
    id: 'account', label: 'Data & Account', short: 'Account', hint: 'Export, sign out, delete',
    icon: <TabIcon><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></TabIcon>,
  },
]

const isSettingsTab = (v: string | null): v is SettingsTab =>
  SETTINGS_TABS.some(t => t.id === v)

/** Where an old deep link (`/profile/settings#health`) or a tour step lives. */
const ANCHOR_TAB: Record<string, SettingsTab> = {
  'health': 'watch',
  'health-import': 'watch',
  'profile-unit': 'general',
  'profile-rest': 'training',
  'profile-rest-days': 'training',
  'profile-notifications': 'alerts',
}

interface Props {
  recurringRestDays: number[]
  isAdmin: boolean
  displayName: string
  username: string | null
  coachDevUnlimited: boolean
  garminPersonalAvailable?: boolean
  /** `?tab=` read on the server, so a deep link renders its panel first
   *  instead of flashing General and swapping after hydration. */
  initialTab?: string | null
}

export default function SettingsView({
  recurringRestDays,
  isAdmin,
  displayName,
  username,
  coachDevUnlimited,
  garminPersonalAvailable,
  initialTab = null,
}: Props) {
  const router = useRouter()
  const { demoMode, toggleDemoMode } = useDemoMode()
  const supabase = useMemo(
    () => (demoMode ? demoSafeClient(createClient()) : createClient()),
    [demoMode],
  )
  const { unit, toggleUnit } = useUnit()
  const { theme } = useTheme()
  const { prefReduceMotion, toggleReduceMotion } = useMotionPref()
  const toast = useToast()

  const [tab, setTab] = useState<SettingsTab>(() => (isSettingsTab(initialTab) ? initialTab : 'general'))
  const navRef = useRef<HTMLElement>(null)
  const navSentinelRef = useRef<HTMLDivElement>(null)
  const [pendingAnchor, setPendingAnchor] = useState<string | null>(null)

  // Opening on a deep link: `?tab=watch`, or an anchor the Health pages link
  // to (`#health`). Read after mount — the server can't see the hash.
  useEffect(() => {
    const hash = window.location.hash.slice(1)
    const fromQuery = new URLSearchParams(window.location.search).get('tab')
    const initial = ANCHOR_TAB[hash] ?? (isSettingsTab(fromQuery) ? fromQuery : null)
    if (!initial) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTab(initial)
    if (hash) setPendingAnchor(hash)
  }, [])

  // Scroll to the deep-linked card only once its panel is no longer hidden.
  useEffect(() => {
    if (!pendingAnchor) return
    document.getElementById(pendingAnchor)?.scrollIntoView({ block: 'start' })
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPendingAnchor(null)
  }, [pendingAnchor, tab])

  const selectTab = useCallback((next: SettingsTab) => {
    setTab(next)
    const url = new URL(window.location.href)
    url.hash = ''
    url.searchParams.set('tab', next)
    window.history.replaceState(window.history.state, '', url)
    // Scrolled down into a long panel? Bring the new one's top up under the
    // (sticky) tab bar instead of dropping the reader mid-way through it.
    const sentinel = navSentinelRef.current
    const nav = navRef.current
    if (!sentinel || !nav) return
    // The authenticated app scrolls in main, with window as a fallback.
    let scroller: HTMLElement | null = nav.parentElement
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) {
      scroller = scroller.parentElement
    }
    const stickyTop = parseFloat(getComputedStyle(nav).top) || 0
    const scrolled = scroller ? scroller.scrollTop : window.scrollY
    const originTop = scroller ? scroller.getBoundingClientRect().top : 0
    const restingTop = sentinel.getBoundingClientRect().top - originTop + scrolled - stickyTop
    if (scrolled > restingTop) (scroller ?? window).scrollTo({ top: restingTop })
  }, [])

  function handleTabKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']
    if (!keys.includes(e.key)) return
    e.preventDefault()
    const i = SETTINGS_TABS.findIndex(t => t.id === tab)
    const n = SETTINGS_TABS.length
    const next = e.key === 'Home' ? 0
      : e.key === 'End' ? n - 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (i - 1 + n) % n
          : (i + 1) % n
    selectTab(SETTINGS_TABS[next].id)
    document.getElementById(`settings-tab-${SETTINGS_TABS[next].id}`)?.focus()
  }

  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [deletingData, setDeletingData] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTyped, setDeleteTyped] = useState('')
  const deleteInputRef = useRef<HTMLInputElement>(null)
  const deleteDescId = useId()
  const deletePhraseOk = deleteTyped.trim().toUpperCase() === DELETE_DATA_PHRASE

  const [restMin, setRestMin] = useState(2)
  const [restSec, setRestSec] = useState(0)
  const [pauseRestOnExit, setPauseRestOnExitState] = useState(true)
  const [warmupPercents, setWarmupPercents] = useState(DEFAULT_WARMUP_PERCENTS)

  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs | null>(null)
  const [notifLoadFailed, setNotifLoadFailed] = useState(false)
  const [notifBusy, setNotifBusy] = useState(false)
  const [deviceStatus, setDeviceStatus] = useState<DeviceStatus>('loading')

  const [restDays, setRestDays] = useState<Set<number>>(new Set(recurringRestDays))
  const [savingRestDay, setSavingRestDay] = useState<number | null>(null)
  const [replayingSetup, setReplayingSetup] = useState(false)

  const [devUnlimited, setDevUnlimited] = useState(coachDevUnlimited)
  const [savingDevUnlimited, setSavingDevUnlimited] = useState(false)

  // GRIND Body switches. Null keeps the rows hidden: migration 59 not applied,
  // a failed read, or a user with no watch at all (their Settings is unchanged).
  const [bodyPrefs, setBodyPrefs] = useState<BodyPrefs | null>(null)
  const [bodyPrefsBusy, setBodyPrefsBusy] = useState(false)
  const [bodyDeleteOpen, setBodyDeleteOpen] = useState(false)
  const [bodyDeleting, setBodyDeleting] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const user = await getClientUser(supabase)
      if (!user || cancelled) return
      const [prefsRes, devicesRes, daysRes] = await Promise.all([
        supabase.from('body_prefs').select('coach_uses_body, smart_rest').eq('user_id', user.id).maybeSingle(),
        supabase.from('watch_devices').select('id').limit(1),
        supabase.from('daily_body').select('local_date').eq('user_id', user.id).limit(1),
      ])
      if (cancelled || prefsRes.error) return
      const hasWatch = !!prefsRes.data || (devicesRes.data?.length ?? 0) > 0 || (daysRes.data?.length ?? 0) > 0
      if (hasWatch) setBodyPrefs((prefsRes.data as BodyPrefs | null) ?? DEFAULT_BODY_PREFS)
    })()
    return () => { cancelled = true }
  }, [supabase])

  async function patchBodyPref(key: keyof BodyPrefs) {
    if (!bodyPrefs || bodyPrefsBusy) return
    const next = { ...bodyPrefs, [key]: !bodyPrefs[key] }
    setBodyPrefs(next)
    setBodyPrefsBusy(true)
    const user = await getClientUser(supabase)
    const { error } = user
      ? await supabase
          .from('body_prefs')
          .upsert({ user_id: user.id, ...next, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
      : { error: new Error('Not signed in') }
    setBodyPrefsBusy(false)
    if (error) {
      setBodyPrefs(bodyPrefs)
      reportError(error, { operation: 'body_prefs_upsert' })
      toast.show("Couldn't save that setting", 'error')
    }
  }

  async function confirmDeleteBodyData() {
    setBodyDeleting(true)
    const { error } = await supabase.rpc('delete_body_data')
    setBodyDeleting(false)
    if (error) {
      reportError(error, { operation: 'delete_body_data' })
      toast.show("Couldn't delete watch health data", 'error')
      return
    }
    setBodyDeleteOpen(false)
    window.dispatchEvent(new Event('grind:health-updated'))
    toast.show('Watch health data deleted')
  }

  useEffect(() => {
    const total = getDefaultRest()
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRestMin(Math.floor(total / 60))
    setRestSec(total % 60)
    setPauseRestOnExitState(getPauseRestOnExit())
    setWarmupPercents(readWarmupPercents())
  }, [])

  const loadNotificationPrefs = useCallback(() => {
    return fetchNotificationPrefs().catch(() => null).then(prefs => {
      setNotifPrefs(prefs)
      setNotifLoadFailed(!prefs)
    })
  }, [])

  const refreshDeviceStatus = useCallback(async () => {
    const needsInstall = isAppleMobileDevice() && !isStandalonePwa()
    const status = needsInstall
      ? (isIOSSafari() ? 'install' : 'open-safari')
      : await getPushDeviceStatus()
    setDeviceStatus(status)
  }, [])

  useEffect(() => {
    void loadNotificationPrefs()
  }, [loadNotificationPrefs])

  useEffect(() => {
    if (tab !== 'alerts') return
    const refresh = () => {
      if (document.visibilityState === 'visible') void refreshDeviceStatus()
    }
    refresh()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    navigator.serviceWorker?.addEventListener('controllerchange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
      navigator.serviceWorker?.removeEventListener('controllerchange', refresh)
    }
  }, [tab, refreshDeviceStatus])

  async function enableNotificationsHere() {
    if (notifBusy) return
    setNotifBusy(true)
    try {
      const result = await subscribeToPush({ enableAccount: false })
      if (!result.ok) {
        toast.show(result.error || 'Could not set up notifications here', 'error')
        return
      }
      toast.show('Notifications set up on this device')
    } catch {
      toast.show('Could not set up notifications here', 'error')
    } finally {
      await refreshDeviceStatus()
      setNotifBusy(false)
    }
  }

  async function patchNotifPref<K extends Exclude<keyof NotificationPrefs, 'user_id' | 'updated_at'>>(
    key: K,
    value: NotificationPrefs[K],
  ) {
    if (!notifPrefs || notifBusy) return
    const prev = notifPrefs
    setNotifPrefs({ ...notifPrefs, [key]: value })
    setNotifBusy(true)
    try {
      const saved = await saveNotificationPrefs({ [key]: value })
      if (!saved) throw new Error('Notification preferences were not saved')
      setNotifPrefs(saved)
      if (key === 'enabled' && value === false) {
        cancelLocalRestFallback()
        void closeGrindNotifications()
      }
    } catch {
      setNotifPrefs(prev)
      toast.show("Couldn't save notification setting", 'error')
    } finally {
      setNotifBusy(false)
    }
  }

  function commitRest(min: number, sec: number) {
    const m = Math.max(0, Math.floor(min) || 0)
    const s = Math.min(59, Math.max(0, Math.floor(sec) || 0))
    setRestMin(m)
    setRestSec(s)
    setDefaultRest(Math.max(5, m * 60 + s))
  }

  function togglePauseRestOnExit() {
    const next = !pauseRestOnExit
    setPauseRestOnExitState(next)
    setPauseRestOnExit(next)
  }

  async function toggleRestDay(dayOfWeek: number) {
    if (savingRestDay !== null) return
    const wasActive = restDays.has(dayOfWeek)
    setSavingRestDay(dayOfWeek)
    setRestDays(prev => {
      const next = new Set(prev)
      if (wasActive) next.delete(dayOfWeek); else next.add(dayOfWeek)
      return next
    })

    const user = await getClientUser(supabase)
    if (!user) { setSavingRestDay(null); return }

    const { error } = await supabase.rpc('set_rest_weekday', {
      p_day_of_week: dayOfWeek,
      p_enabled: !wasActive,
      p_local_date: localDateKey(),
    })

    setSavingRestDay(null)
    if (error) {
      setRestDays(prev => {
        const next = new Set(prev)
        if (wasActive) next.add(dayOfWeek); else next.delete(dayOfWeek)
        return next
      })
      toast.show("Couldn't save rest day", 'error')
    } else {
      toast.show(wasActive ? 'Rest day removed' : 'Rest day saved')
      markAppDataStale()
    }
  }

  async function toggleDevUnlimited() {
    if (savingDevUnlimited) return
    const next = !devUnlimited
    setSavingDevUnlimited(true)
    setDevUnlimited(next)

    const user = await getClientUser(supabase)
    if (!user) { setSavingDevUnlimited(false); return }

    const { error } = await supabase
      .from('user_profiles')
      .update({ coach_dev_unlimited: next })
      .eq('id', user.id)

    setSavingDevUnlimited(false)
    if (error) {
      setDevUnlimited(!next)
      toast.show("Couldn't save Coach dev mode", 'error')
    } else {
      toast.show(next ? 'Unlimited Coach messages on' : 'Unlimited Coach messages off')
    }
  }

  async function handleSignOut() {
    await supabase.auth.signOut()
    // A stale cache from this account must never paint for the next person
    // to sign in on this device (shared/gym computer, family tablet).
    resetAppDataCache()
    clearLastKnownStats()
    clearOfflineCaches()
    router.push('/login')
  }

  // Own Your Data badge: the download happens in the browser, so the server only
  // learns about it from this ping (57-badge-expansion.sql). Best effort — a
  // failure here must never turn a successful export into an error toast.
  function markExported() {
    void Promise.resolve(supabase.rpc('record_data_export'))
      .then(() => supabase.rpc('award_earned_badges'))
      .catch(() => {})
  }

  async function handleExportData(format: 'json' | 'csv') {
    if (exporting) return
    setExporting(true)
    try {
      const user = await getClientUser(supabase)
      if (!user) { router.push('/login'); return }

      const [sessions, exercises, bodyWeights, badges, restDayRows, restDates, stats] = await Promise.all([
        exportPages((from, to) => supabase.from('sessions').select('*', { count: 'exact' })
          .eq('user_id', user.id).order('started_at').order('id').range(from, to)),
        exportPages((from, to) => supabase.from('exercises').select('*', { count: 'exact' })
          .eq('user_id', user.id).order('id').range(from, to)),
        format === 'json' ? exportPages((from, to) => supabase.from('body_weights').select('*', { count: 'exact' })
          .eq('user_id', user.id).order('recorded_at').order('id').range(from, to)) : [],
        format === 'json' ? exportPages((from, to) => supabase.from('user_badges').select('*', { count: 'exact' })
          .eq('user_id', user.id).order('badge_id').range(from, to)) : [],
        format === 'json' ? exportPages((from, to) => supabase.from('user_rest_days').select('*', { count: 'exact' })
          .eq('user_id', user.id).order('day_of_week').order('effective_from').range(from, to)) : [],
        format === 'json' ? exportPages((from, to) => supabase.from('user_rest_dates').select('*', { count: 'exact' })
          .eq('user_id', user.id).order('rest_date').range(from, to)) : [],
        format === 'json' ? supabase.from('user_stats').select('*').eq('user_id', user.id).maybeSingle() : null,
      ])
      if (stats?.error) throw stats.error

      const sessionIds = sessions.map(session => session.id)
      const logs = []
      for (let i = 0; i < sessionIds.length; i += EXPORT_ID_CHUNK) {
        const ids = sessionIds.slice(i, i + EXPORT_ID_CHUNK)
        logs.push(...await exportPages((from, to) => supabase.from('session_logs')
          .select('*', { count: 'exact' }).in('session_id', ids).order('id').range(from, to)))
      }

      if (format === 'csv') {
        const names: Record<string, string> = {}
        for (const ex of exercises ?? []) names[ex.id] = ex.name
        downloadText(
          exportFilename('grind-sets').replace(/\.json$/, '.csv'),
          sessionsLogsToCsv(sessions ?? [], logs as never[], names),
          'text/csv;charset=utf-8',
        )
        toast.show('Exported sets as CSV')
        markExported()
        return
      }

      const payload: GrindExportPayload = {
        exported_at: new Date().toISOString(),
        format_version: 1,
        profile: { username, display_name: displayName },
        stats: stats?.data ?? null,
        sessions: sessions ?? [],
        session_logs: logs,
        exercises: exercises ?? [],
        body_weights: bodyWeights ?? [],
        badges: badges ?? [],
        rest_days: restDayRows ?? [],
        rest_dates: restDates ?? [],
      }
      downloadJson(exportFilename(), payload)
      toast.show('Exported your GRIND data')
      markExported()
    } catch (err) {
      reportError(err, { operation: 'exportData', route: '/profile/settings' })
      toast.show('Export failed. No file was downloaded. Try again.')
    } finally {
      setExporting(false)
    }
  }

  function closeDeleteDialog() {
    if (deletingData) return
    setDeleteOpen(false)
    setDeleteTyped('')
  }

  async function handleDeleteMyData() {
    if (deletingData || !deletePhraseOk) return
    if (demoMode) {
      toast.show('Turn off Demo Mode first — delete is blocked so it cannot fake-wipe and sign you out')
      return
    }
    setDeletingData(true)
    try {
      // Never go through demoSafeClient: a no-op "success" used to sign out
      // without touching the database.
      const live = createClient()
      const user = await getClientUser(live)
      if (!user) throw new Error('Sign in again to delete your data')
      const response = await fetch('/api/profile/delete-data', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirmation: 'DELETE' }) })
      if (!response.ok) throw new Error('Could not complete data deletion')
      const purged = await purgeWorkoutStore(user.id).then(() => true, () => false)
      await live.auth.signOut()
      if (!purged) toast.show('Cloud data deleted. Device storage could not be cleared.')
      resetAppDataCache()
      clearLastKnownStats()
      clearOfflineCaches()
      router.push('/login')
    } catch (err) {
      reportError(err, { operation: 'deleteMyData', route: '/profile/settings' })
      const msg = err && typeof err === 'object' && 'message' in err
        ? String((err as { message: unknown }).message)
        : ''
      toast.show(
        /could not find the function|schema cache/i.test(msg)
          ? 'Could not delete data — apply migration 50, then try again'
          : 'Could not delete data — check your connection and try again',
      )
      setDeletingData(false)
    }
  }

  // Each tour step's target sits in a different tab; show it before the
  // coach mark goes looking for it.
  const revealTourTarget = useCallback((target: string) => {
    const owner = ANCHOR_TAB[target]
    if (owner) setTab(owner)
  }, [])

  const settingsSteps: TourStep[] = [
    { target: 'profile-unit', title: 'Weight units', body: 'Switch how weights display app-wide. Everything is still stored consistently under the hood.' },
    { target: 'profile-rest', title: 'Default rest time', body: 'Set your default rest between sets — override for a workout from the rest timer.' },
    { target: 'profile-rest-days', title: 'Rest days', body: 'Pick weekly rest days so a day off doesn’t break your streak. Rest today on Home spends one of these slots.' },
    { target: 'profile-notifications', title: 'Notifications', body: 'Streak reminders and rest-end pings. On iPhone, add GRIND to your Home Screen first so alerts can fire.' },
  ]
  const settingsTour = useTour('settings', settingsSteps, {
    active: !feedbackOpen && !deleteOpen,
    onStep: revealTourTarget,
  })

  const { resetAllTours } = useOnboarding()
  function handleReplayTutorial() {
    resetAllTours()
    toast.show("Tutorial reset — it'll show again as you use the app")
    router.push('/home')
  }

  async function handleReplaySetup() {
    if (replayingSetup) return
    setReplayingSetup(true)
    try {
      const res = await fetch('/api/setup/replay', { method: 'POST' })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null
        toast.show(body?.error || "Couldn't reopen setup", 'error')
        setReplayingSetup(false)
        return
      }
      router.push('/setup')
      router.refresh()
    } catch {
      toast.show("Couldn't reopen setup", 'error')
      setReplayingSetup(false)
    }
  }

  const downloadIcon = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  )
  const csvIcon = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
    </svg>
  )
  const feedbackIcon = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </svg>
  )
  const replayIcon = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 12a9 9 0 1 0 2.6-6.36" />
      <path d="M3 4v5h5" />
    </svg>
  )
  const setupIcon = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3M12 19v3M4.93 4.93l2.12 2.12M16.95 16.95l2.12 2.12M2 12h3M19 12h3M4.93 19.07l2.12-2.12M16.95 7.05l2.12-2.12" />
    </svg>
  )
  const inboxIcon = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 4h16v16H4z" />
      <polyline points="4 7 12 13 20 7" />
    </svg>
  )
  const galleryIcon = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <line x1="6" y1="12" x2="18" y2="12" />
      <rect x="2" y="9" width="4" height="6" rx="1.5" />
      <rect x="18" y="9" width="4" height="6" rx="1.5" />
    </svg>
  )
  const labIcon = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 3h6" />
      <path d="M10 3v6L4.8 18.2A2 2 0 0 0 6.5 21h11a2 2 0 0 0 1.7-2.8L14 9V3" />
      <path d="M8.5 14h7" />
    </svg>
  )

  const rowStyle: CSSProperties = {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
  }

  const generalPanel = (
    <>
      <Section label="Preferences">
        <div style={rowStyle}>
          <div>
            <div style={titleStyle}>Theme</div>
            <div style={hintStyle}>{theme === 'light' ? 'Light mode' : 'Dark mode'}</div>
          </div>
          <ThemeToggle />
        </div>
        <div className="settings-divider" style={dividerStyle} />
        <div style={rowStyle}>
          <div>
            <div style={titleStyle}>Reduce Motion</div>
            <div style={hintStyle}>Instant UI — charts and celebrations skip animation</div>
          </div>
          <Switch
            checked={prefReduceMotion}
            onClick={toggleReduceMotion}
            ariaLabel="Reduce motion"
          />
        </div>
        <div className="settings-divider" style={dividerStyle} />
        <div id="profile-unit" style={rowStyle}>
          <div>
            <div style={titleStyle}>Weight Unit</div>
            <div style={hintStyle}>{unit === 'metric' ? 'Kilograms (kg)' : 'Pounds (lbs)'}</div>
          </div>
          <button
            type="button"
            data-onboard="profile-unit"
            data-haptic="light"
            onClick={toggleUnit}
            aria-label={`Weight unit: ${unit === 'metric' ? 'kilograms' : 'pounds'}`}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0',
              backgroundColor: 'var(--surface-elevated)',
              border: '1px solid var(--border)',
              borderRadius: '9999px',
              padding: '3px',
              cursor: 'pointer',
              position: 'relative',
              width: '80px',
              height: '44px',
              flexShrink: 0,
            }}
          >
            <span style={{
              flex: 1, textAlign: 'center', fontSize: '11px', fontWeight: 700,
              fontFamily: "'DM Sans', sans-serif",
              color: unit === 'metric' ? 'var(--on-accent)' : 'var(--text-muted)',
              position: 'relative', zIndex: 1, letterSpacing: '0.5px',
            }}>KG</span>
            <span style={{
              flex: 1, textAlign: 'center', fontSize: '11px', fontWeight: 700,
              fontFamily: "'DM Sans', sans-serif",
              color: unit === 'imperial' ? 'var(--on-accent)' : 'var(--text-muted)',
              position: 'relative', zIndex: 1, letterSpacing: '0.5px',
            }}>LBS</span>
            <div style={{
              position: 'absolute',
              top: '3px',
              left: '3px',
              // 100% is the thumb's own width (50% - 4px): +2px lands it at the
              // old `calc(50% + 1px)` offset without animating layout.
              transform: unit === 'metric' ? 'translateX(0)' : 'translateX(calc(100% + 2px))',
              width: 'calc(50% - 4px)',
              height: 'calc(100% - 6px)',
              backgroundColor: 'var(--accent)',
              borderRadius: '9999px',
              transition: 'transform 150ms ease',
            }} />
          </button>
        </div>
      </Section>

      <Section label="Help">
        <NavRow
          title="Send Feedback"
          hint="Report a bug or request a feature"
          onClick={() => setFeedbackOpen(true)}
          icon={feedbackIcon}
        />
        <div className="settings-divider" style={dividerStyle} />
        <NavRow
          title="Replay Tutorial"
          hint="Show the app walkthrough again from Home"
          onClick={handleReplayTutorial}
          icon={replayIcon}
        />
      </Section>
    </>
  )

  const trainingPanel = (
    <>
      <Section label="Rest timer">
        <div id="profile-rest" data-onboard="profile-rest" className="settings-rest-row" style={rowStyle}>
          <div>
            <div style={titleStyle}>Default Rest Time</div>
            <div style={hintStyle}>Between sets unless changed per exercise</div>
          </div>
          <div className="settings-field" style={{
            display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0,
            backgroundColor: 'var(--surface-elevated)',
            border: '1px solid var(--border)',
            borderRadius: '9999px',
            padding: '3px 10px',
            minHeight: '44px',
          }}>
            <input
              type="text"
              inputMode="numeric"
              value={restMin}
              onChange={e => commitRest(Number(e.target.value), restSec)}
              aria-label="Default rest minutes"
              style={{
                width: '28px', background: 'transparent', border: 'none', outline: 'none',
                color: 'var(--text-primary)', fontFamily: "'JetBrains Mono', monospace",
                fontSize: '16px', textAlign: 'right',
              }}
            />
            <span style={{ color: 'var(--text-muted)', fontFamily: "'JetBrains Mono', monospace", fontSize: '14px' }}>:</span>
            <input
              type="text"
              inputMode="numeric"
              value={String(restSec).padStart(2, '0')}
              onChange={e => commitRest(restMin, Number(e.target.value))}
              aria-label="Default rest seconds"
              style={{
                width: '28px', background: 'transparent', border: 'none', outline: 'none',
                color: 'var(--text-primary)', fontFamily: "'JetBrains Mono', monospace",
                fontSize: '16px', textAlign: 'left',
              }}
            />
          </div>
        </div>

        <div className="settings-divider" style={dividerStyle} />

        <div style={rowStyle}>
          <div>
            <div style={titleStyle}>Pause Rest Timer on Exit</div>
            <div style={hintStyle}>
              {pauseRestOnExit
                ? 'Save & Exit freezes the timer'
                : 'Save & Exit keeps the timer running'}
            </div>
          </div>
          <Switch
            checked={pauseRestOnExit}
            onClick={togglePauseRestOnExit}
            ariaLabel="Pause rest timer on exit"
          />
        </div>
      </Section>

      <Section label="Rest days">
        <div id="profile-rest-days" data-onboard="profile-rest-days">
          <div style={{ marginBottom: '12px' }}>
            <div style={titleStyle}>Weekly rest days</div>
            <div style={hintStyle}>
              Your rest-day budget resets Sunday. Changes start the next time each day comes around.
              To rest today, use Rest today on Home.
            </div>
          </div>
          <div className="settings-weekdays" role="group" aria-label="Weekly rest days">
            {REST_DAY_LABELS.map((label, dayOfWeek) => {
              const active = restDays.has(dayOfWeek)
              return (
                <button
                  key={dayOfWeek}
                  type="button"
                  onClick={() => toggleRestDay(dayOfWeek)}
                  disabled={savingRestDay !== null}
                  aria-pressed={active}
                  aria-label={`${DAY_NAMES[dayOfWeek]} rest day`}
                  data-haptic="light"
                  style={{
                    borderRadius: '9999px',
                    border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                    backgroundColor: active ? 'var(--accent)' : 'var(--surface-elevated)',
                    color: active ? 'var(--on-accent)' : 'var(--text-muted)',
                    fontFamily: "'DM Sans', sans-serif",
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: savingRestDay !== null ? 'default' : 'pointer',
                    opacity: savingRestDay !== null && savingRestDay !== dayOfWeek ? 0.6 : 1,
                    transition: 'background-color 150ms ease, border-color 150ms ease, color 150ms ease',
                    padding: 0,
                  }}
                >
                  {label}
                </button>
              )
            })}
          </div>
        </div>
      </Section>

      <Section label="Warm-ups" span>
        <div>
          <div style={{ marginBottom: '12px' }}>
            <div style={titleStyle}>Warm-up ramp</div>
            <div style={hintStyle}>
              {warmupPercents.length === 0
                ? 'Off — Warm-up % is hidden during a live workout'
                : `${warmupPercents.length} set${warmupPercents.length === 1 ? '' : 's'} at ${formatWarmupPercentsList(warmupPercents)} of working weight`}
            </div>
          </div>
          <div className="settings-warmups">
            <div>
              <div className="settings-input-label" id="settings-warmup-count">Number of sets</div>
              <div className="settings-warmup-count" role="group" aria-labelledby="settings-warmup-count">
                {Array.from({ length: MAX_WARMUP_SETS + 1 }, (_, n) => {
                  const active = warmupPercents.length === n
                  return (
                    <button
                      key={n}
                      type="button"
                      data-haptic="light"
                      onClick={() => {
                        const next: number[] = []
                        for (let i = 0; i < n; i++) {
                          next.push(
                            warmupPercents[i]
                              ?? DEFAULT_WARMUP_PERCENTS[i]
                              ?? clampWarmupPercent((next[next.length - 1] ?? 40) + 10),
                          )
                        }
                        setWarmupPercents(next)
                        writeWarmupPercents(next)
                      }}
                      aria-pressed={active}
                      aria-label={n === 0 ? 'No warm-up sets' : `${n} warm-up set${n === 1 ? '' : 's'}`}
                      className="press"
                      style={{
                        minHeight: '44px',
                        padding: 0,
                        borderRadius: 'var(--radius-sm)',
                        border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                        backgroundColor: active ? 'var(--accent-wash)' : 'var(--surface-elevated)',
                        color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
                        fontFamily: "'DM Sans', sans-serif",
                        fontSize: '13px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {n}
                    </button>
                  )
                })}
              </div>
            </div>
            {warmupPercents.length > 0 && (
              <div>
                <div className="settings-input-label" id="settings-warmup-weights">% of working weight</div>
                <div className="settings-warmup-values" role="group" aria-labelledby="settings-warmup-weights">
                  {warmupPercents.map((p, i) => (
                    <label
                      key={i}
                      style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}
                    >
                      <span style={{
                        fontSize: '10px',
                        letterSpacing: 'var(--tracking-label)',
                        color: 'var(--text-muted)',
                        textTransform: 'uppercase',
                        fontWeight: 500,
                      }}>
                        Set {i + 1}
                      </span>
                      <div className="settings-field" style={{
                        display: 'flex',
                        alignItems: 'center',
                        backgroundColor: 'var(--surface-elevated)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-sm)',
                        minHeight: '44px',
                        padding: '0 8px',
                      }}>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={p}
                          aria-label={`Warm-up set ${i + 1} percent`}
                          onChange={e => {
                            const n = Number(e.target.value)
                            if (!Number.isFinite(n)) return
                            const next = [...warmupPercents]
                            next[i] = n
                            setWarmupPercents(next)
                          }}
                          onBlur={() => {
                            const next = warmupPercents.map(clampWarmupPercent)
                            setWarmupPercents(next)
                            writeWarmupPercents(next)
                          }}
                          onFocus={e => e.target.select()}
                          style={{
                            width: '100%', minWidth: 0,
                            background: 'transparent',
                            border: 'none',
                            outline: 'none',
                            color: 'var(--text-primary)',
                            fontFamily: "'JetBrains Mono', monospace",
                            fontSize: '16px',
                            textAlign: 'center',
                          }}
                        />
                        <span style={{
                          color: 'var(--text-muted)',
                          fontFamily: "'JetBrains Mono', monospace",
                          fontSize: '12px',
                          flexShrink: 0,
                        }}>%</span>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </Section>
    </>
  )

  const notifOn = !!notifPrefs?.enabled
  const alertsPanel = (
    <>
      <Section label="Push notifications" span grid>
        <div id="profile-notifications" data-onboard="profile-notifications" style={rowStyle}>
          <div>
            <div style={titleStyle}>Account notifications</div>
            <div style={hintStyle}>
              {notifLoadFailed
                ? 'Could not load your preferences.'
                : notifPrefs
                  ? (notifOn ? 'On for registered devices.' : 'Paused on all devices.')
                  : 'Loading preferences…'}
            </div>
          </div>
          {notifLoadFailed ? (
            <Button type="button" size="sm" variant="secondary" onClick={() => {
              setNotifLoadFailed(false)
              void loadNotificationPrefs()
            }}>
              Retry
            </Button>
          ) : notifPrefs && (
            <Switch
              checked={notifOn}
              onClick={() => void patchNotifPref('enabled', !notifOn)}
              disabled={notifBusy}
              ariaLabel="Account notifications"
            />
          )}
        </div>
        <div className="settings-divider" style={dividerStyle} />
        <div className="settings-device-status">
          <div>
            <div style={titleStyle}>This device</div>
            <div style={hintStyle} role="status">{DEVICE_STATUS_TEXT[deviceStatus]}</div>
          </div>
          {(deviceStatus === 'setup' || deviceStatus === 'subscribed') && notifOn && (
            <Button
              type="button"
              size="sm"
              variant={deviceStatus === 'setup' ? 'primary' : 'secondary'}
              haptic="light"
              disabled={notifBusy}
              onClick={() => void enableNotificationsHere()}
            >
              {deviceStatus === 'setup' ? 'Set up here' : 'Set up again'}
            </Button>
          )}
        </div>
      </Section>

      <Section label="Alerts" span grid>
        {(
          [
            ['rest_complete', 'Rest ended', 'Pings when your rest hits zero. Most reliable while GRIND is open.'] as const,
            ['rest_warning_10s', 'Rest warning (10s)', 'A heads-up 10 seconds before rest ends. Works while GRIND is open.'] as const,
            ['workout_status', 'Workout status', 'One card while the app is in the background'] as const,
            ['streak_reminder', 'Streak reminder', 'Evening nudge if you have not trained'] as const,
            ['energy_alerts', 'Energy heads-ups', 'Before your peaks, dip and wind-down. Tune them on Health → Energy.'] as const,
            ['body_signal_alerts', 'Body signals', 'A morning ping when your watch sees strong signs of strain overnight'] as const,
          ] as const
        ).map(([key, label, hint], i) => (
          <Fragment key={key}>
            {i > 0 && <div className="settings-divider" style={dividerStyle} />}
            <div style={rowStyle}>
              <div>
                <div style={titleStyle}>{label}</div>
                <div style={hintStyle}>{hint}</div>
              </div>
              <Switch
                checked={!!notifPrefs?.[key]}
                onClick={() => { if (notifPrefs) void patchNotifPref(key, !notifPrefs[key]) }}
                disabled={!notifOn || notifBusy}
                ariaLabel={label}
              />
            </div>
          </Fragment>
        ))}
        {notifOn && notifPrefs.streak_reminder && (
          <>
            <div className="settings-divider" style={dividerStyle} />
            <div className="settings-full" style={rowStyle}>
              <div>
                <div style={titleStyle}>Reminder time</div>
                <div style={hintStyle}>Streak nudge, between 5 and 9 PM</div>
              </div>
              <select
                value={notifPrefs.streak_reminder_hour}
                onChange={e => void patchNotifPref('streak_reminder_hour', Number(e.target.value))}
                aria-label="Streak reminder hour"
                disabled={notifBusy}
                style={{
                  backgroundColor: 'var(--surface-elevated)',
                  border: '1px solid var(--border)',
                  borderRadius: '9999px',
                  color: 'var(--text-primary)',
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: '16px',
                  padding: '6px 12px',
                  minHeight: '44px',
                }}
              >
                {[17, 18, 19, 20, 21].map(h => (
                  <option key={h} value={h}>
                    {h - 12}:00 PM
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
        {notifPrefs && !notifOn && (
          <div className="settings-full" style={{ ...hintStyle, lineHeight: 1.4 }}>
            Turn on account notifications to edit your alerts.
          </div>
        )}
      </Section>
    </>
  )

  const watchPanel = (
    <>
      <div className="settings-stack">
        <Section label="Devices">
          <WatchDevices supabase={supabase} />
        </Section>
        <HealthImportSettings garminPersonalAvailable={garminPersonalAvailable} />
      </div>
      <div className="settings-stack">
        {bodyPrefs && (
          <Section label="Watch preferences">
            <div style={rowStyle}>
              <div>
                <div style={titleStyle}>Use watch data in Coach</div>
                <div style={hintStyle}>Coach can read your Charge, heart rate and recovery</div>
              </div>
              <Switch
                checked={bodyPrefs.coach_uses_body}
                onClick={() => void patchBodyPref('coach_uses_body')}
                disabled={bodyPrefsBusy}
                ariaLabel="Use watch data in Coach"
              />
            </div>
            <div className="settings-divider" style={dividerStyle} />
            <div style={rowStyle}>
              <div>
                <div style={titleStyle}>Smart rest on the watch</div>
                <div style={hintStyle}>Buzzes when your heart rate has recovered. Off by default.</div>
              </div>
              <Switch
                checked={bodyPrefs.smart_rest}
                onClick={() => void patchBodyPref('smart_rest')}
                disabled={bodyPrefsBusy}
                ariaLabel="Smart rest on the watch"
              />
            </div>
          </Section>
        )}
        <Section label="Privacy">
          <HealthSettings />
          {bodyPrefs && (
            <>
              <div className="settings-divider" style={dividerStyle} />
              <div style={rowStyle}>
                <div>
                  <div style={titleStyle}>Delete all watch health data</div>
                  <div style={hintStyle}>Heart rate, Body Battery, stress and steps. Workouts stay.</div>
                </div>
                <Button size="sm" variant="danger" onClick={() => setBodyDeleteOpen(true)} style={{ flexShrink: 0 }}>
                  Delete
                </Button>
              </div>
              <ConfirmDialog
                open={bodyDeleteOpen}
                title="Delete watch health data?"
                message="Every heart-rate trace, set peak and daily Body Battery, stress and step reading is removed for good. Your workouts, sets and XP stay."
                confirmLabel="Delete"
                busy={bodyDeleting}
                onConfirm={() => void confirmDeleteBodyData()}
                onCancel={() => setBodyDeleteOpen(false)}
              />
            </>
          )}
        </Section>
      </div>
    </>
  )

  const dataCard = (
    <Section label="Your data">
      <NavRow
        title={exporting ? 'Exporting…' : 'Export Data'}
        hint="JSON with workouts, sets, exercises, weight, stats, badges and rest days"
        onClick={() => void handleExportData('json')}
        disabled={exporting}
        icon={downloadIcon}
      />
      <div className="settings-divider" style={dividerStyle} />
      <NavRow
        title="Export Sets (CSV)"
        hint="Workout set history with exercises, dates, weights and reps"
        onClick={() => void handleExportData('csv')}
        disabled={exporting}
        icon={csvIcon}
      />
    </Section>
  )

  const signOutCard = (
    <Section label="Account">
      <div style={hintStyle}>
        Signed in as {username ? `@${username}` : displayName}
      </div>
      <Button type="button" variant="secondary" size="sm" haptic="medium" onClick={handleSignOut} style={{ alignSelf: 'flex-start' }}>
        Sign out
      </Button>
    </Section>
  )

  /* Kept out of the Account card so a leftover iOS tap-offset cannot
     land a Delete tap on Sign Out (same-size stacked haptic buttons). */
  const dangerCard = (
    <Section label="Danger zone" span grid>
      <div style={{ ...hintStyle, lineHeight: 1.5 }}>
        Erases workouts, PRs, streak, badges and profile, then signs you out.
      </div>
      <Button
        type="button"
        variant="danger"
        size="sm"
        haptic="light"
        className="settings-delete-action"
        onClick={() => {
          setDeleteTyped('')
          setDeleteOpen(true)
        }}
        disabled={deletingData}
      >
        Delete my data
      </Button>
    </Section>
  )

  const developerCard = isAdmin && (
    <Section label="Developer" span grid>
      <div style={rowStyle}>
        <div>
          <div style={titleStyle}>Demo Mode</div>
          <div style={hintStyle}>Show a fake name, photo, stats &amp; friends for screenshots</div>
        </div>
        <Switch checked={demoMode} onClick={toggleDemoMode} ariaLabel="Demo mode" />
      </div>
      <div className="settings-divider" style={dividerStyle} />
      <div style={rowStyle}>
        <div>
          <div style={titleStyle}>Unlimited Coach Messages</div>
          <div style={hintStyle}>Bypass the 15/day limit until Gemini&apos;s own free-tier quota is hit</div>
        </div>
        <Switch
          checked={devUnlimited}
          onClick={() => void toggleDevUnlimited()}
          disabled={savingDevUnlimited}
          ariaLabel="Unlimited Coach messages"
        />
      </div>
      <div className="settings-divider" style={dividerStyle} />
      <NavRow
        title={replayingSetup ? 'Opening Setup…' : 'Replay Setup'}
        hint="Run the first-run setup wizard again"
        onClick={() => void handleReplaySetup()}
        disabled={replayingSetup}
        icon={setupIcon}
      />
      <div className="settings-divider" style={dividerStyle} />
      <NavRow
        title="Feedback Inbox"
        hint="Everything users have sent in"
        href="/admin/feedback"
        icon={inboxIcon}
      />
      <div className="settings-divider" style={dividerStyle} />
      <NavRow
        title="Day Icon Gallery"
        hint="Preview every workout-day glyph"
        href="/admin/icons"
        icon={galleryIcon}
      />
      <div className="settings-divider" style={dividerStyle} />
      <NavRow
        title="UP NEXT Card Lab"
        hint="Try frosted glass, aurora, and other treatments"
        href="/admin/lab"
        icon={labIcon}
      />
    </Section>
  )

  const accountPanel = (
    <>
      {dataCard}
      {signOutCard}
      {dangerCard}
      {developerCard}
    </>
  )

  const panels: Record<SettingsTab, ReactNode> = {
    general: generalPanel,
    training: trainingPanel,
    alerts: alertsPanel,
    watch: watchPanel,
    account: accountPanel,
  }

  return (
    <div className="page page--settings">
      {settingsTour}

      <header className="settings-header">
        <Link href="/profile" className="settings-back" aria-label="Back to profile" title="Back to profile" data-haptic="light">
          <ChevronLeft size={22} />
        </Link>
        <h1>Settings</h1>
        <button
          type="button"
          aria-label="Open Coach"
          title="Open Coach"
          data-haptic="medium"
          className="settings-coach press"
          onClick={e => requestOpenCoach({ returnFocusTo: e.currentTarget })}
        >
          <CoachFabIcon size={36} />
        </button>
      </header>

      <div ref={navSentinelRef} aria-hidden="true" />
      <div className="settings-shell">
        <nav ref={navRef} className="settings-nav" aria-label="Settings sections">
          <div
            role="tablist"
            aria-label="Settings sections"
            className="settings-tablist"
            onKeyDown={handleTabKeyDown}
          >
            {SETTINGS_TABS.map(t => {
              const selected = tab === t.id
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`settings-tab-${t.id}`}
                  aria-selected={selected}
                  aria-label={t.label}
                  aria-controls={`settings-panel-${t.id}`}
                  tabIndex={selected ? 0 : -1}
                  data-haptic="light"
                  className="settings-tab"
                  onClick={() => selectTab(t.id)}
                >
                  <span className="settings-tab-icon">{t.icon}</span>
                  <span className="settings-tab-text">
                    <span className="settings-tab-short">{t.short}</span>
                    <span className="settings-tab-label">{t.label}</span>
                    <span className="settings-tab-hint">{t.hint}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </nav>

        <div className="settings-panels">
          {SETTINGS_TABS.map(t => (
            <section
              key={t.id}
              role="tabpanel"
              id={`settings-panel-${t.id}`}
              aria-labelledby={`settings-tab-${t.id}`}
              hidden={tab !== t.id}
              className={`settings-panel settings-panel--${t.id}`}
            >
              <header className="settings-panel-head">
                <h2>{t.label}</h2>
              </header>
              {panels[t.id]}
            </section>
          ))}
        </div>
      </div>

      {feedbackOpen && <FeedbackModal onClose={() => setFeedbackOpen(false)} />}

      <Dialog
        open={deleteOpen}
        onClose={deletingData ? undefined : closeDeleteDialog}
        title="Delete all data"
        describedBy={deleteDescId}
        role="alertdialog"
        initialFocusRef={deleteInputRef}
        closeOnBackdrop={!deletingData}
        avoidKeyboard
        panelStyle={{ maxWidth: '480px' }}
      >
        <div className="dlg-sheet-surface"
          style={{
            width: '100%',
            backgroundColor: 'var(--surface)',
            border: '1px solid var(--border)',
            borderBottom: 'none',
            borderRadius: 'var(--radius-lg) var(--radius-lg) 0 0',
            padding: '20px 20px calc(28px + env(safe-area-inset-bottom))',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            maxHeight: 'calc(92dvh - var(--grind-keyboard-inset, 0px))',
            overflowY: 'auto',
            animation: 'sheet-up 220ms ease',
          }}
        >
          <div
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: '20px',
              color: 'var(--danger)',
              letterSpacing: '1px',
            }}
          >
            DELETE ALL DATA?
          </div>
          <p
            id={deleteDescId}
            style={{
              margin: 0,
              fontSize: '14px',
              lineHeight: 1.5,
              color: 'var(--text-secondary)',
              fontFamily: 'var(--font-sans)',
            }}
          >
            This permanently erases your workouts, PRs, streak, badges, and profile,
            then signs you out. It cannot be undone.
          </p>
          <label
            htmlFor="delete-data-confirm"
            style={{
              fontSize: '12px',
              color: 'var(--text-muted)',
              letterSpacing: '0.4px',
            }}
          >
            Type {DELETE_DATA_PHRASE} to confirm
          </label>
          <Input
            ref={deleteInputRef}
            id="delete-data-confirm"
            value={deleteTyped}
            style={{ width: '100%' }}
            onChange={e => setDeleteTyped(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void handleDeleteMyData()
              }
            }}
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="off"
            disabled={deletingData}
            placeholder={DELETE_DATA_PHRASE}
            aria-describedby={deleteDescId}
          />
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className="press"
              onClick={closeDeleteDialog}
              disabled={deletingData}
              style={{
                flex: 1,
                height: '46px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--surface-elevated)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
                fontFamily: 'var(--font-sans)',
                fontSize: '14px',
                fontWeight: 600,
                cursor: deletingData ? 'default' : 'pointer',
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="press"
              data-haptic="heavy"
              onClick={() => void handleDeleteMyData()}
              disabled={deletingData || !deletePhraseOk}
              style={{
                flex: 1,
                height: '46px',
                borderRadius: 'var(--radius-sm)',
                border: 'none',
                backgroundColor: deletePhraseOk ? 'var(--danger)' : 'var(--surface-elevated)',
                color: deletePhraseOk ? '#fff' : 'var(--text-muted)',
                fontFamily: 'var(--font-sans)',
                fontSize: '14px',
                fontWeight: 600,
                cursor: deletingData || !deletePhraseOk ? 'default' : 'pointer',
                opacity: deletingData ? 0.7 : 1,
              }}
            >
              {deletingData ? 'DELETING…' : 'DELETE EVERYTHING'}
            </button>
          </div>
        </div>
      </Dialog>
    </div>
  )
}
