import Input from './Input'

export type WatchSteps = { lbs: string; kg: string }

export default function WatchWeightSteps({ value, onChange, disabled = false, fallback }: {
  value: WatchSteps
  onChange: (value: WatchSteps) => void
  disabled?: boolean
  fallback?: string
}) {
  return (
    <div className="watch-step-fields">
      {(['lbs', 'kg'] as const).map(unit => (
        <label key={unit} className="watch-step-field">
          <span>{unit === 'lbs' ? 'Pounds' : 'Kilograms'}</span>
          <Input
            aria-label={`Watch increment in ${unit === 'lbs' ? 'pounds' : 'kilograms'}`}
            inputMode="decimal"
            value={value[unit]}
            maxLength={5}
            placeholder={fallback}
            onChange={event => onChange({ ...value, [unit]: event.target.value })}
            disabled={disabled}
          />
        </label>
      ))}
    </div>
  )
}
