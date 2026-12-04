import { tokens, wordmarkColors } from '../design/tokens'

/**
 * The brand wordmark — real text in Press Start 2P, never an image.
 * Each letter takes the next tone from the gold scale (bright
 * yellow-gold down to orange-brown) on a near-black field, like a
 * gold pixel banner — but rendered as text, not a picture. Bright
 * gold on a white surface is illegible, so the dark field is part of
 * the lockup: the app is light-themed, and the field keeps the gold
 * letters legible everywhere the wordmark appears.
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

  const fieldPadding =
    size === 'sm' ? '6px 8px' : size === 'lg' ? '12px 14px' : '10px 12px'

  const fieldRadius = size === 'lg' ? '12px' : '10px'

  return (
    <span aria-label={name} role="img" className="inline-flex select-none">
      <span
        aria-hidden="true"
        className={`inline-flex items-baseline font-pixel ${sizeClass}`}
        style={{
          backgroundColor: tokens.color.wordmarkField,
          borderRadius: fieldRadius,
          padding: fieldPadding,
        }}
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
    </span>
  )
}
