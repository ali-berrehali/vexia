# Design System

Tokens live in `src/index.css` (`@theme`) and are mirrored in
`src/design/tokens.ts` — one source of truth. Every component ships
with keyboard support, visible focus, and AA contrast.

## Brand — text wordmark, never an image

The wordmark is **real text in Press Start 2P**. It renders in
`src/components/Wordmark.tsx`, which takes the name as a prop. It
renders the chosen name, **VEXIA**, in Phase 2.

- **Font:** Press Start 2P, loaded locally from
  `public/fonts/PressStart2P-Regular.ttf` via `@font-face`
  (`font-display: swap`). Never hotlinked, never an image.
- **Colour:** one gold tone per letter, in order, from the wordmark
  scale — bright yellow-gold down to orange-brown — on a near-black
  field (`#0e0a06`). The field is part of the lockup: bright gold on
  a white surface is illegible (0.72:1), while every gold tone passes
  WCAG 2.2 AA (7.35:1–14.26:1) on the dark field. Gold at a glance,
  crisp at small sizes.
- **Usage:** the wordmark is the brand. It appears in the sidebar and
  on the agent workspace header. It is never used for body copy,
  buttons, or headings — Press Start 2P is a display face only.
- **Accessibility:** the component carries `aria-label` with the full
  name and hides the per-letter spans from assistive technology, so
  screen readers announce one word, not five coloured letters.

## Colour tokens

| Token | Value | Role |
| --- | --- | --- |
| ink | `#17122b` | Headings, primary text, dark surfaces |
| ink-soft | `#2a2342` | Sidebar dark accents |
| paper | `#faf9ff` | Page background |
| surface | `#ffffff` | Cards, panels |
| muted | `#f1eefb` | Subtle fills |
| sunken | `#e9e4f7` | Inset fills |
| line | `#ddd5f2` | Borders |
| text | `#17122b` | Body text |
| text-soft | `#4c4468` | Secondary text |
| text-faint | `#5f6b7a` | Muted text on white (5.43:1 — passes AA) |
| violet | `#8b5cf6` | Primary accent, focus ring |
| cyan | `#22d3ee` | Info |
| amber | `#f59e0b` | Warnings, "not grounded" |
| emerald | `#34d399` | Success |
| rose | `#fb7185` | Danger |
| sky | `#38bdf8` | Palette accent |
| lime | `#a3e635` | Palette accent |
| gold-bright | `#ffd84d` | Wordmark letter (on dark field, 14.26:1) |
| gold | `#f2b705` | Wordmark letter (on dark field, 10.85:1) |
| gold-deep | `#e8a317` | Wordmark letter (on dark field, 9.09:1) |
| gold-pale | `#ffc93c` | Wordmark letter (on dark field, 12.84:1) |
| gold-brown | `#d98e04` | Wordmark letter (on dark field, 7.35:1) |
| wordmark-field | `#0e0a06` | Wordmark field (near-black) |

## Type scale

- **Display (wordmark only):** Press Start 2P, 11–22px depending on
  size prop.
- **Headings:** system sans, bold, 20–24px.
- **Body:** system sans, 14px, 1.5 line height.
- **Mono:** ui-monospace, 13px — tool calls, IDs, trace details.

## Component inventory (Phase 1 built, Phase 2 completes)

- Wordmark (done): text wordmark, `sm | md | lg`.
- ChatPanel (done): messages, suggestions, input, escalation state.
- TraceView (done): reasoning trace, tools used, sources, "Why this
  answer", grounded/escalated flags.
- Phase 2: Button, Input, Badge, Table, Modal, Toast, Tabs, Progress (dropped later — no page rendered it),
  Card — each keyboard-accessible with documented usage.

## Non-negotiable accessibility rules

1. Every interactive element is reachable and operable by keyboard.
2. Visible focus on everything focusable (3px violet outline).
3. Text on any surface passes WCAG 2.2 AA (4.5:1 normal text).
4. Colour is never the only signal: status always has text, never
   colour alone.
5. The trace, citations, and explanations are real text, readable by
   assistive technology — never images or canvas-only content.
