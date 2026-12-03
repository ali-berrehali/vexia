import { useId } from 'react'
import type { SelectHTMLAttributes } from 'react'

export interface SelectOption {
  value: string
  label: string
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  label: string
  options: SelectOption[]
  id?: string
}

/**
 * Select — labelled native <select>. Native semantics keep keyboard
 * operation (arrows, Enter, Escape) and screen-reader announcements
 * correct without custom behaviour.
 */
export default function Select({ label, options, id, ...rest }: SelectProps) {
  const generatedId = useId()
  const fieldId = id ?? `select-${generatedId}`
  return (
    <div className="space-y-1">
      <label htmlFor={fieldId} className="block text-sm font-semibold">
        {label}
      </label>
      <select
        id={fieldId}
        className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm"
        {...rest}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  )
}
