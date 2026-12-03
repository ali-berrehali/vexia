import { wordmarkColors } from '../design/tokens'

/**
 * The brand wordmark — real text in Press Start 2P, never an image.
 * Each letter takes the next colour from the wordmark scale so the brand
 * reads as colourful at a glance while staying crisp and legible.
 * The `name` prop makes the wordmark swappable. It renders the name
 * Ali picked: "VEXIA" (chosen 3 Dec 2026).
 */
export default function Wordmark({
  name,
  size = 'md',
}: {
  name: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const sizeClass =
    size === 'sm'
      ? 'text-[11px] tracking-[0.08em]'
      : size === 'lg'
        ? 'text-[22px] leading-none tracking-[0.04em]'
        : 'text-[15px] tracking-[0.06em]'

  return (
    <span
      aria-label={name}
      role="img"
      className={`inline-flex items-baseline font-pixel select-none ${sizeClass}`}
    >
      {name.split('').map((letter, index) => (
        <span
          key={`${letter}-${index}`}
          aria-hidden="true"
          style={{ color: wordmarkColors[index % wordmarkColors.length] }}
        >
          {letter}
        </span>
      ))}
    </span>
  )
}
