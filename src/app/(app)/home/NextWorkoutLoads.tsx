'use client'

import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { markAppDataStale } from '@/lib/cache/appDataCache'
import { useToast } from '@/lib/contexts/ToastContext'
import { useUnit } from '@/lib/contexts/UnitContext'
import { createClient } from '@/lib/supabase/client'
import type { LoadSuggestion } from '@/lib/utils/loadProgression'

export default function NextWorkoutLoads({ userId, suggestions }: { userId: string; suggestions: LoadSuggestion[] }) {
  const { unitLabel } = useUnit()
  const titleId = useId()
  const [editingId, setEditingId] = useState<string | null>(null)
  return (
    <section className="home-next-loads" aria-labelledby={titleId}>
      <header className="home-next-loads-header">
        <span className="home-next-loads-icon" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
            <path d="m3 17 6-6 4 4 7-8m-5 0h5v5" />
          </svg>
        </span>
        <h2 id={titleId}>Next workout loads</h2>
        <span className="home-next-loads-count">
          {suggestions.length} {suggestions.length === 1 ? 'lift' : 'lifts'}
        </span>
      </header>
      <ul className="home-next-loads-list" role="list">
        {suggestions.map(suggestion => {
          const rowId = `${suggestion.exercise.id}:${unitLabel}`
          return (
            <LoadRow key={rowId} userId={userId} suggestion={suggestion}
              editing={editingId === rowId}
              onToggleEditing={() => setEditingId(current => current === rowId ? null : rowId)} />
          )
        })}
      </ul>
    </section>
  )
}

function LoadRow({ userId, suggestion, editing, onToggleEditing }: {
  userId: string
  suggestion: LoadSuggestion
  editing: boolean
  onToggleEditing: () => void
}) {
  const router = useRouter()
  const toast = useToast()
  const { unitLabel, fmt, toDisplay, fromDisplay } = useUnit()
  const editorId = useId()
  const errorId = useId()
  const [increment, setIncrement] = useState(unitLabel === 'kg' ? '2.5' : '5')
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const { exercise, weight, reps, range } = suggestion
  const repHistory = reps.length > 1 && reps.every(count => count === reps[0])
    ? `${reps.length}×${reps[0]}`
    : `${reps.join(', ')} reps`
  const step = Number(increment)
  const load = Number((toDisplay(weight) + step).toFixed(1))
  const targetLbs = fromDisplay(load)
  const valid = Number.isFinite(targetLbs) && step >= 0.1 && load > Number(toDisplay(weight).toFixed(1)) && targetLbs <= 2000

  async function apply() {
    if (!valid || saving || saved) return
    setSaving(true)
    setStatus('')
    try {
      const update = createClient().from('exercises').update({ weight_target: targetLbs })
        .eq('id', exercise.id).eq('user_id', userId).eq('active', true)
        .eq('sets_target', exercise.sets_target).eq('reps_target', exercise.reps_target)
      const { data, error } = await (exercise.weight_target == null
        ? update.is('weight_target', null)
        : update.eq('weight_target', exercise.weight_target)).select('id').maybeSingle()
      if (error) throw error
      if (!data) {
        setStatus('The plan changed. Refresh to see the current target.')
        return
      }
      setSaved(true)
      markAppDataStale()
      toast.show(`Target set to ${load} ${unitLabel}`)
      router.refresh()
    } catch {
      setStatus('Could not save this target. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <li className="home-next-load">
      <div className="home-next-load-history">
        <h3>{exercise.name}</h3>
        <p>Last {fmt(weight)} {unitLabel} · {repHistory}</p>
      </div>
      <button type="button" className="home-next-load-apply press" data-haptic="medium"
        aria-label={valid && !saving && !saved ? `Set ${exercise.name} to ${load} ${unitLabel}, ${range} reps` : undefined}
        disabled={!valid || saving || saved} onClick={apply}>
        <strong>{saved ? 'Saved' : saving ? 'Saving…' : valid ? `Set ${load} ${unitLabel}` : 'Check increment'}</strong>
        <span>{range} reps</span>
      </button>
      <button type="button" className="home-next-load-adjust press" data-haptic="light"
        aria-label={`Change increment for ${exercise.name}`} aria-expanded={editing && !saved} aria-controls={editorId}
        disabled={saving || saved} onClick={onToggleEditing}>
        <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
          <path d="M4 8h5m4 0h7M4 16h9m4 0h3" />
          <circle cx="11" cy="8" r="2" />
          <circle cx="15" cy="16" r="2" />
        </svg>
      </button>
      <div id={editorId} className="home-next-load-editor" hidden={!editing || saved}>
        <label htmlFor={`${editorId}-input`}>Increase by ({unitLabel})</label>
        <input id={`${editorId}-input`} type="number" inputMode="decimal" min="0.1" step="0.1"
          value={increment} disabled={saving} aria-invalid={!valid}
          aria-describedby={valid ? undefined : errorId}
          onChange={event => setIncrement(event.target.value)} />
        {!valid && <p id={errorId}>Enter a positive increment within the weight limit.</p>}
      </div>
      {status && <p className="home-next-load-status" role="status">{status}</p>}
    </li>
  )
}
