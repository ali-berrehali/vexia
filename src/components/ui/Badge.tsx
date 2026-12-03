import type { ReactNode } from 'react'

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info'

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-muted text-text-soft',
  success: 'bg-emerald/20 text-ink',
  warning: 'bg-amber/20 text-ink',
  danger: 'bg-rose/20 text-ink',
  info: 'bg-violet/15 text-violet-700',
}

export interface BadgeProps {
  tone?: BadgeTone
  children: ReactNode
}

/**
 * Badge — a short status label. Colour is never the only signal: the
 * status is always real text, so the tone only reinforces the words.
 */
export default function Badge({ tone = 'neutral', children }: BadgeProps) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONE_CLASSES[tone]}`}>
      {children}
    </span>
  )
}
