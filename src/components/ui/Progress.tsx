export interface ProgressProps {
  /** 0–100. */
  value: number
  label: string
}

/**
 * Progress — a labelled progressbar. The numeric value is always shown
 * as text next to the bar, so the state is readable without colour.
 */
export default function Progress({ value, label }: ProgressProps) {
  const clamped = Math.min(100, Math.max(0, Math.round(value)))
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-semibold">{label}</span>
        <span className="text-text-soft">{clamped}%</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-sunken">
        <div
          role="progressbar"
          aria-valuenow={clamped}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={label}
          className="h-full rounded-full bg-violet"
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  )
}
