'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Button, Input } from '@/components/ui'
import { localDateKey } from '@/lib/utils/formatting'
import type { Calibration, CardioResult, RecoveryResult, StrengthResult } from '@/lib/body/fitnessAge'
import './fitness-age.css'

type Profile = { birth_date: string; sex: 'male' | 'female'; height_cm: number | null }
type Result = {
  age: number
  cardio: CardioResult | null
  strength: StrengthResult | null
  recovery: RecoveryResult | null
  grind: { age: number; range: [number, number]; weights: Record<string, number> } | null
  autoCalibrations: Calibration[]
  calibrate: { cardio: 'missing' | 'stale' | null; strength: 'missing' | 'stale' | null }
}
type Response =
  | { ok: true; result: Result; profile: Profile | null }
  | { ok: false; reason: 'no_profile' | 'unavailable' | 'under_18' | 'over_90'; profile: Profile | null }

type CalKind = 'run_5k' | 'cooper' | 'lab_cpet' | 'grip'
const CAL_LABEL: Record<CalKind, string> = {
  run_5k: '5 km all-out run',
  cooper: 'Cooper 12-minute run',
  lab_cpet: 'Lab VO₂max test',
  grip: 'Grip dynamometer',
}

const ageIcons = {
  Cardio: 'M3 12h4l3-7 4 14 3-7h4',
  Strength: 'M8 12h8M5 8h3v8H5zM16 8h3v8h-3zM3 10v4m18-4v4',
  Recovery: 'M19.7 14.6A8.3 8.3 0 0 1 9.4 4.3a8.3 8.3 0 1 0 10.3 10.3Z',
} as const

function AgeIcon({ path }: { path: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="fa-field">
      <span>{label}</span>
      {children}
    </label>
  )
}

const fmtRange = (r: [number, number]) => `${Math.round(r[0])}–${Math.round(r[1])}`

function AgeRow({ name, age, range, note, badge }: {
  name: keyof typeof ageIcons
  age?: number
  range?: [number, number]
  note: string
  badge?: string
}) {
  return (
    <li className="fa-pillar">
      <div className="fa-pillar-title"><span className="fa-icon"><AgeIcon path={ageIcons[name]} /></span><h4>{name}</h4></div>
      {age != null && range ? (
        <div className="fa-pillar-value">
          <strong>{Math.round(age)}</strong>
          <span>Range {fmtRange(range)}</span>
        </div>
      ) : <span className="fa-pillar-value fa-pending">No estimate</span>}
      <p>{note}</p>
      {badge && <span className="fa-confidence">{badge}</span>}
    </li>
  )
}

async function fetchFitnessAge(): Promise<Response | Error> {
  try {
    const res = await fetch(`/api/fitness-age?today=${localDateKey()}`, { cache: 'no-store' })
    if (!res.ok) return new Error((await res.json().catch(() => null))?.error ?? 'Failed to load')
    return (await res.json()) as Response
  } catch {
    return new Error('Failed to load')
  }
}

const confidenceLabel = (c: string) => (c === 'lab-verified' ? 'Lab-verified' : c === 'calibrated' ? 'Calibrated' : 'Uncalibrated')

export default function FitnessAgeCard() {
  const [data, setData] = useState<Response | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [profile, setProfile] = useState<{ birth_date: string; sex: 'male' | 'female'; height_cm: string }>({ birth_date: '', sex: 'male', height_cm: '' })
  const [cal, setCal] = useState<{ kind: CalKind; date: string; a: string; b: string }>({ kind: 'run_5k', date: localDateKey(), a: '', b: '' })
  const [notice, setNotice] = useState<string | null>(null)

  const apply = useCallback((body: Response | Error) => {
    if (body instanceof Error) { setError(body.message); return }
    setError(null)
    setData(body)
    if (body.profile) setProfile({ birth_date: body.profile.birth_date, sex: body.profile.sex, height_cm: body.profile.height_cm?.toString() ?? '' })
  }, [])
  const load = useCallback(async () => apply(await fetchFitnessAge()), [apply])

  useEffect(() => {
    let live = true
    fetchFitnessAge().then(body => { if (live) apply(body) })
    return () => { live = false }
  }, [apply])

  async function send(method: 'PUT' | 'POST', body: object, ok: string) {
    setBusy(true)
    setNotice(null)
    try {
      const res = await fetch('/api/fitness-age', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const json = await res.json().catch(() => null)
      if (!res.ok) throw new Error(json?.error ?? 'Save failed')
      setNotice(ok)
      setEditing(false)
      await load()
      return true
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Save failed')
      return false
    } finally {
      setBusy(false)
    }
  }

  function saveProfile() {
    void send('PUT', { birth_date: profile.birth_date, sex: profile.sex, height_cm: profile.height_cm ? Number(profile.height_cm) : null }, 'Details saved')
  }

  async function saveCalibration() {
    const base = { kind: cal.kind, measured_on: cal.date }
    let body: Record<string, unknown>
    if (cal.kind === 'run_5k') {
      const [m, s] = cal.a.split(':').map(Number)
      body = { ...base, seconds: (m || 0) * 60 + (s || 0) }
    } else if (cal.kind === 'cooper') body = { ...base, distance_m: Number(cal.a) }
    else if (cal.kind === 'lab_cpet') body = { ...base, vo2max: Number(cal.a) }
    else body = { ...base, kg: Number(cal.a) }
    if (await send('POST', body, 'Calibration added')) setCal(c => ({ ...c, a: '' }))
  }

  function shell(content: ReactNode) {
    return (
      <section id="fitness-age" aria-labelledby="fitness-age-title" className="fa">
        <header className="fa-header">
          <span className="fa-icon fa-icon-accent"><AgeIcon path="M4 17a8 8 0 1 1 16 0M12 13l4-4m-4 4v.01" /></span>
          <h3 id="fitness-age-title">Fitness age</h3>
          {data?.profile && !editing && (
            <Button variant="ghost" size="sm" haptic="light" onClick={() => setEditing(true)}>Edit details</Button>
          )}
        </header>
        {content}
        <p className="fa-notice" role="status">{notice}</p>
      </section>
    )
  }

  if (error) return shell(
    <div className="fa-state"><p role="alert">{error}</p><Button variant="secondary" onClick={() => void load()}>Retry</Button></div>
  )
  if (!data) return shell(<div className="fa-state"><p role="status">Loading fitness age…</p></div>)

  if (!data.ok && data.reason === 'unavailable') {
    return shell(
      <div className="fa-state">
        <p>Fitness age is temporarily unavailable.</p>
        <Button variant="secondary" onClick={() => void load()}>Retry</Button>
      </div>
    )
  }

  if (editing || (!data.ok && data.reason === 'no_profile')) {
    return shell(
      <form className="fa-state" onSubmit={e => { e.preventDefault(); saveProfile() }}>
        <div>
          <h4>{editing ? 'Edit your details' : 'Set up fitness age'}</h4>
          <p>GRIND uses your birth date and sex to compare your fitness with people in your age group.</p>
        </div>
        <div className="fa-fields">
          <Field label="Birth date">
            <span className="fa-date-control">
              <Input type="date" value={profile.birth_date} onChange={e => setProfile(p => ({ ...p, birth_date: e.target.value }))} />
            </span>
          </Field>
          <Field label="Sex">
            <select value={profile.sex} onChange={e => setProfile(p => ({ ...p, sex: e.target.value as 'male' | 'female' }))}>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </select>
          </Field>
          <Field label="Height (cm, optional)"><Input inputMode="decimal" value={profile.height_cm} onChange={e => setProfile(p => ({ ...p, height_cm: e.target.value }))} /></Field>
        </div>
        <div className="fa-actions">
          <Button type="submit" haptic="medium" disabled={busy || !profile.birth_date}>{busy ? 'Saving…' : 'Save details'}</Button>
          {editing && <Button type="button" variant="ghost" haptic="light" onClick={() => setEditing(false)}>Cancel</Button>}
        </div>
      </form>
    )
  }
  if (!data.ok) {
    return shell(
      <div className="fa-state"><p>{data.reason === 'under_18' ? 'Fitness age starts at 18.' : 'Fitness age covers ages 18–90.'}</p></div>
    )
  }

  const r = data.result
  const placeholder = cal.kind === 'run_5k' ? 'Time, mm:ss (e.g. 21:30)' : cal.kind === 'cooper' ? 'Distance in metres' : cal.kind === 'lab_cpet' ? 'VO₂max, mL/kg/min' : 'Best squeeze, kg'

  return shell(
    <>
      {r.grind ? (
        <div className="fa-hero">
          <div className="fa-hero-main">
            <span>Estimated GRIND age</span>
            <div><strong>{Math.round(r.grind.age)}</strong> <small>years</small></div>
          </div>
          <dl className="fa-hero-context">
            <div><dt>Your age</dt><dd>{Math.floor(r.age)}</dd></div>
            <div><dt>Likely range</dt><dd>{fmtRange(r.grind.range)}</dd></div>
          </dl>
        </div>
      ) : (
        <div className="fa-state fa-empty">
          <h4>Your estimate is still building</h4>
          <p>Sync Garmin VO₂max or resting heart rate, or add a calibration below to get started.</p>
        </div>
      )}

      <div className="fa-body">
        <ul className="fa-pillars" aria-label="Fitness age breakdown" role="list">
          <AgeRow name="Cardio" age={r.cardio?.age} range={r.cardio?.range}
            badge={r.cardio ? confidenceLabel(r.cardio.confidence) : undefined}
            note={r.cardio
              ? 'VO₂max ' + r.cardio.vo2 + ' ±' + r.cardio.vo2Sd + ' · ' + r.cardio.percentile + 'th percentile for your age' + (r.cardio.atPeak ? ' · at peak' : '')
              : 'Sync Garmin readings or add a cardio test.'} />
          <AgeRow name="Strength" age={r.strength?.age} range={r.strength?.range}
            badge={r.strength ? confidenceLabel(r.strength.confidence) : undefined}
            note={r.strength
              ? r.strength.percentile + 'th percentile · from ' + (r.strength.lifts.length ? r.strength.lifts.join(', ') : 'grip')
              : 'Log squat, bench, deadlift or overhead press sets, or add a grip reading.'} />
          <AgeRow name="Recovery" age={r.recovery?.age} range={r.recovery?.range}
            note={r.recovery
              ? 'Resting HR ' + r.recovery.restingHr + ' bpm · HRV ' + r.recovery.hrvMs + ' ms · ' + r.recovery.nights + ' nights'
              : 'Needs 10+ nights of resting heart rate and HRV.'} />
        </ul>

        {r.cardio?.surprise && (
          <p className="fa-insight">
            Garmin read about {r.cardio.surprise.by} mL/kg/min {r.cardio.surprise.garminReadsHigh ? 'high' : 'low'} before your test on {r.cardio.surprise.date}.
          </p>
        )}

        <details className="fa-calibration" open={r.grind ? undefined : true}>
          <summary>
            <span className="fa-icon"><AgeIcon path="M4 7h16M4 12h16M4 17h16M9 5v4m6 1v4m-5 1v4" /></span>
            <span><strong>Calibration</strong><small>Add a test or review detected runs</small></span>
          </summary>
          <div className="fa-calibration-body">
            {(r.calibrate.cardio || r.calibrate.strength) && (
              <div className="fa-insight">
                {r.calibrate.cardio && <p><b>Cardio {r.calibrate.cardio === 'stale' ? 'recheck' : 'check'}</b> · A hard 5 km run can tighten the range (about ±5 to ±4 years).</p>}
                {r.calibrate.strength && <p><b>Strength {r.calibrate.strength === 'stale' ? 'recheck' : 'check'}</b> · A grip reading can roughly halve the error.</p>}
              </div>
            )}

            {r.autoCalibrations.length > 0 && (
              <section className="fa-detected" aria-label="Auto-detected 5 km efforts">
                <h4>Auto-detected 5 km efforts</h4>
                <ul role="list">
                  {r.autoCalibrations.map(c => (
                    <li key={c.activity_id}>
                      <div>
                        <strong><time dateTime={c.measured_on}>{c.measured_on}</time> · VO₂max {Math.round(c.value * 10) / 10}</strong>
                        <span>{c.status === 'rejected' ? 'Rejected' : 'Used as calibration'}</span>
                      </div>
                      <Button size="sm" variant="secondary" haptic="light" disabled={busy}
                        onClick={() => void send('POST', { activity_id: c.activity_id, measured_on: c.measured_on, value: c.value, status: c.status === 'rejected' ? 'accepted' : 'rejected' }, 'Updated')}>
                        {c.status === 'rejected' ? 'Use it' : 'Reject'}
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <form className="fa-test-form" onSubmit={e => { e.preventDefault(); void saveCalibration() }}>
              <h4>Add a calibration</h4>
              <div className="fa-fields">
                <Field label="Test">
                  <select value={cal.kind} onChange={e => setCal(c => ({ ...c, kind: e.target.value as CalKind, a: '' }))}>
                    {(Object.keys(CAL_LABEL) as CalKind[]).map(k => <option key={k} value={k}>{CAL_LABEL[k]}</option>)}
                  </select>
                </Field>
                <Field label="Date">
                  <span className="fa-date-control">
                    <Input type="date" value={cal.date} max={localDateKey()} onChange={e => setCal(c => ({ ...c, date: e.target.value }))} />
                  </span>
                </Field>
                <Field label="Result"><Input value={cal.a} placeholder={placeholder} inputMode={cal.kind === 'run_5k' ? 'text' : 'decimal'} onChange={e => setCal(c => ({ ...c, a: e.target.value }))} /></Field>
              </div>
              <p>
                {cal.kind === 'grip'
                  ? 'Seated, elbow at 90°, three squeezes per hand, alternating. Enter your single best.'
                  : cal.kind === 'lab_cpet'
                    ? 'Enter the VO₂max from a lab treadmill or bike test with gas analysis.'
                    : 'Use a flat route or track and pace your all-out effort evenly. Test below about 25 °C and wait if you’re ill. Hard 5 km runs on Garmin are detected automatically.'}
              </p>
              <div className="fa-actions"><Button type="submit" haptic="medium" disabled={busy || !cal.a || !cal.date}>Add calibration</Button></div>
            </form>
          </div>
        </details>
      </div>
    </>
  )
}
