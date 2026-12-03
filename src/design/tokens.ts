/**
 * Design tokens — the single source of truth for the visual system.
 * Mirrors the CSS custom properties declared in src/index.css (@theme).
 * Every colour used for text on a surface must pass WCAG 2.2 AA (4.5:1)
 * for normal text; the token test in Phase 2 will enforce this.
 */

export const tokens = {
  font: {
    sans: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    /** Pixel display face for the text wordmark only — never for body copy. */
    pixel: '"Press Start 2P", ui-monospace, monospace',
  },
  color: {
    ink: '#17122b',
    inkSoft: '#2a2342',
    paper: '#faf9ff',
    surface: '#ffffff',
    muted: '#f1eefb',
    sunken: '#e9e4f7',
    line: '#ddd5f2',
    text: '#17122b',
    textSoft: '#4c4468',
    /** Muted text on white; 5.43:1 — passes AA. */
    textFaint: '#5f6b7a',
    violet: '#8b5cf6',
    cyan: '#22d3ee',
    amber: '#f59e0b',
    emerald: '#34d399',
    rose: '#fb7185',
    sky: '#38bdf8',
    lime: '#a3e635',
  },
  radius: {
    sm: '6px',
    md: '10px',
    lg: '16px',
  },
  spacing: {
    sidebar: '248px',
  },
} as const;

/**
 * Wordmark letter colours, in order. The wordmark is real text in
 * Press Start 2P; each letter takes the next colour in this scale so the
 * brand reads as colourful at a glance while staying legible.
 */
export const wordmarkColors = [
  tokens.color.violet,
  tokens.color.sky,
  tokens.color.emerald,
  tokens.color.amber,
  tokens.color.rose,
  tokens.color.cyan,
  tokens.color.lime,
] as const;

export type WordmarkColor = (typeof wordmarkColors)[number];
