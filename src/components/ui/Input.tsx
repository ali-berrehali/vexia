import { useId } from 'react'
import type { InputHTMLAttributes, TextareaHTMLAttributes } from 'react'

interface InputBaseProps {
  label: string
  hint?: string
  error?: string
  /** Render a <textarea> instead of an <input> (for multi-line steps). */
  multiline?: boolean
}

export type InputProps = InputBaseProps &
  Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> &
  Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> & { id?: string }

/**
 * Input — labelled text field (or textarea with `multiline`). The label
 * is always visible text linked with htmlFor/id, never placeholder-only.
 * An error message is linked with aria-describedby and announced via
 * aria-invalid.
 */
export default function Input({ label, hint, error, multiline = false, id, ...rest }: InputProps) {
  const generatedId = useId()
  const fieldId = id ?? `input-${generatedId}`
  const hintId = hint ? `${fieldId}-hint` : undefined
  const errorId = error ? `${fieldId}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined
  const fieldClass =
    'w-full rounded-md border border-line bg-surface px-3 py-2 text-sm disabled:opacity-60 ' +
    (error ? 'border-rose' : '')

  return (
    <div className="space-y-1">
      <label htmlFor={fieldId} className="block text-sm font-semibold">
        {label}
      </label>
      {multiline ? (
        <textarea id={fieldId} rows={5} aria-invalid={Boolean(error)} aria-describedby={describedBy} className={fieldClass} {...rest} />
      ) : (
        <input id={fieldId} aria-invalid={Boolean(error)} aria-describedby={describedBy} className={fieldClass} {...rest} />
      )}
      {hint && !error && (
        <p id={hintId} className="text-xs text-text-faint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-xs font-semibold text-rose">
          {error}
        </p>
      )}
    </div>
  )
}
