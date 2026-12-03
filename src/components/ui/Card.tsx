import type { ReactNode } from 'react'

export interface CardProps {
  title?: string
  description?: string
  children?: ReactNode
}

/**
 * Card — a bordered surface grouping related content. An optional
 * heading gives the group a name for assistive technology; the body
 * holds any content (stats, lists, actions).
 */
export default function Card({ title, description, children }: CardProps) {
  return (
    <section aria-label={title} className="rounded-lg border border-line bg-surface p-4">
      {title && <h2 className="text-sm font-semibold">{title}</h2>}
      {description && <p className="mt-1 text-sm text-text-soft">{description}</p>}
      {children && <div className={title || description ? 'mt-3' : ''}>{children}</div>}
    </section>
  )
}
