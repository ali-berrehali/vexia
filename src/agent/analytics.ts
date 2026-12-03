import type { WorkerName } from './types'

/**
 * Analytics (Phase 4). Every metric is computed from the demo sample
 * below — a fixed set of 30 agent turns recorded 27 Nov – 3 Dec
 * 2026 — so the numbers on the Analytics page always match the
 * underlying rows, and the CSV export contains exactly the rows the
 * page summarises. Nothing here is a hard-coded percentage.
 *
 * Definitions:
 * - Containment: the agent resolved the turn without a human
 *   (resolved AND NOT escalated) / all turns.
 * - Resolution: the turn ended resolved (by the agent, or by a human
 *   after a handoff) / all turns.
 * - Handoff rate: escalated turns / all turns.
 * - Grounded rate: turns whose answer was backed by citations /
 *   all turns.
 * - Median first reply: the median time to the agent's first reply.
 */

export interface TurnRecord {
  id: string
  conversationId: string
  /** ISO date (YYYY-MM-DD) the turn happened. */
  date: string
  channel: 'Chat' | 'Voice'
  worker: WorkerName
  grounded: boolean
  escalated: boolean
  resolved: boolean
  /** Milliseconds to the agent's first reply. */
  firstReplyMs: number
}

export const SAMPLE_START = '2026-11-27'
export const SAMPLE_END = '2026-12-03'

type SeedRow = [string, string, 'Chat' | 'Voice', WorkerName, boolean, boolean, boolean, number]

/**
 * The demo sample, as compact rows:
 * [date, conversationId, channel, worker, grounded, escalated,
 * resolved, firstReplyMs]. Counts (verified by the tests):
 * 30 turns — refund 8, tracking 10, subscription 6, escalation 3,
 * fallback 3; escalated 6 (20%); resolved 27 (90%); contained 24
 * (80%); grounded 27 (90%); median first reply 1,200 ms.
 */
const SEED_ROWS: SeedRow[] = [
  ['2026-11-27', 'CONV-271', 'Chat', 'tracking', true, false, true, 900],
  ['2026-11-27', 'CONV-272', 'Chat', 'refund', true, false, true, 1100],
  ['2026-11-27', 'CONV-273', 'Voice', 'tracking', true, false, true, 1350],
  ['2026-11-27', 'CONV-274', 'Chat', 'subscription', true, false, true, 800],
  ['2026-11-28', 'CONV-275', 'Chat', 'tracking', true, false, true, 1000],
  ['2026-11-28', 'CONV-276', 'Chat', 'refund', true, true, true, 2100],
  ['2026-11-28', 'CONV-277', 'Voice', 'fallback', false, false, true, 750],
  ['2026-11-28', 'CONV-278', 'Chat', 'subscription', true, false, true, 1450],
  ['2026-11-29', 'CONV-279', 'Chat', 'tracking', true, false, true, 1150],
  ['2026-11-29', 'CONV-280', 'Chat', 'refund', true, false, true, 1300],
  ['2026-11-29', 'CONV-281', 'Voice', 'tracking', true, false, true, 1750],
  ['2026-11-29', 'CONV-282', 'Chat', 'escalation', true, true, true, 2500],
  ['2026-11-30', 'CONV-283', 'Chat', 'tracking', true, false, true, 1050],
  ['2026-11-30', 'CONV-284', 'Chat', 'subscription', true, false, true, 950],
  ['2026-11-30', 'CONV-285', 'Voice', 'refund', true, false, true, 1600],
  ['2026-11-30', 'CONV-286', 'Chat', 'fallback', false, true, false, 3200],
  ['2026-12-01', 'CONV-303', 'Voice', 'subscription', true, false, true, 1250],
  ['2026-12-01', 'CONV-287', 'Chat', 'tracking', true, false, true, 1080],
  ['2026-12-01', 'CONV-288', 'Chat', 'refund', true, false, true, 1120],
  ['2026-12-01', 'CONV-289', 'Voice', 'escalation', true, true, false, 2800],
  ['2026-12-01', 'CONV-290', 'Chat', 'tracking', true, false, true, 980],
  ['2026-12-02', 'CONV-301', 'Chat', 'tracking', true, false, true, 1150],
  ['2026-12-02', 'CONV-291', 'Chat', 'subscription', true, false, true, 850],
  ['2026-12-02', 'CONV-292', 'Voice', 'refund', true, false, true, 1900],
  ['2026-12-02', 'CONV-293', 'Chat', 'fallback', false, false, true, 700],
  ['2026-12-03', 'CONV-302', 'Chat', 'refund', true, true, false, 1400],
  ['2026-12-03', 'CONV-294', 'Chat', 'tracking', true, false, true, 1140],
  ['2026-12-03', 'CONV-295', 'Voice', 'subscription', true, false, true, 1500],
  ['2026-12-03', 'CONV-296', 'Chat', 'escalation', true, true, true, 2300],
  ['2026-12-03', 'CONV-297', 'Chat', 'refund', true, false, true, 1280],
]

export const SEED_TURN_RECORDS: TurnRecord[] = SEED_ROWS.map(
  ([date, conversationId, channel, worker, grounded, escalated, resolved, firstReplyMs], index) => ({
    id: `turn-${index + 1}`,
    conversationId,
    date,
    channel,
    worker,
    grounded,
    escalated,
    resolved,
    firstReplyMs,
  }),
)

export interface WorkerStats {
  worker: WorkerName
  turns: number
  containmentRate: number
  resolutionRate: number
  groundedRate: number
}

export interface DayStats {
  date: string
  turns: number
  containmentRate: number
}

export interface AnalyticsSummary {
  total: number
  /** Turns handed to a human. */
  escalated: number
  containmentRate: number
  resolutionRate: number
  handoffRate: number
  groundedRate: number
  medianFirstReplyMs: number
  perWorker: WorkerStats[]
  perDay: DayStats[]
}

function rate(part: number, whole: number): number {
  return whole === 0 ? 0 : part / whole
}

export function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[middle]
  return (sorted[middle - 1] + sorted[middle]) / 2
}

function summarize(records: TurnRecord[]): {
  containmentRate: number
  resolutionRate: number
  handoffRate: number
  groundedRate: number
} {
  const total = records.length
  const contained = records.filter((record) => record.resolved && !record.escalated).length
  const resolved = records.filter((record) => record.resolved).length
  const escalated = records.filter((record) => record.escalated).length
  const grounded = records.filter((record) => record.grounded).length
  return {
    containmentRate: rate(contained, total),
    resolutionRate: rate(resolved, total),
    handoffRate: rate(escalated, total),
    groundedRate: rate(grounded, total),
  }
}

export function computeAnalytics(records: TurnRecord[]): AnalyticsSummary {
  const summary = summarize(records)
  const workerNames: WorkerName[] = ['refund', 'tracking', 'subscription', 'escalation', 'fallback']
  const perWorker: WorkerStats[] = workerNames
    .map((worker) => {
      const workerRecords = records.filter((record) => record.worker === worker)
      const workerSummary = summarize(workerRecords)
      return {
        worker,
        turns: workerRecords.length,
        containmentRate: workerSummary.containmentRate,
        resolutionRate: workerSummary.resolutionRate,
        groundedRate: workerSummary.groundedRate,
      }
    })
    .filter((stats) => stats.turns > 0)
  const dates = [...new Set(records.map((record) => record.date))].sort()
  const perDay: DayStats[] = dates.map((date) => {
    const dayRecords = records.filter((record) => record.date === date)
    return {
      date,
      turns: dayRecords.length,
      containmentRate: summarize(dayRecords).containmentRate,
    }
  })
  return {
    total: records.length,
    escalated: records.filter((record) => record.escalated).length,
    ...summary,
    medianFirstReplyMs: median(records.map((record) => record.firstReplyMs)),
    perWorker,
    perDay,
  }
}

/** A rate (0–1) as a whole-number percentage, e.g. 0.8 → "80%". */
export function formatRate(value: number): string {
  return `${Math.round(value * 100)}%`
}

/** Milliseconds as seconds with one decimal, e.g. 1200 → "1.2s". */
export function formatReplyTime(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`
}

function csvCell(value: string | number | boolean): string {
  const text = String(value)
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

/** The underlying rows as CSV — exactly what the page summarises. */
export function toCsv(records: TurnRecord[]): string {
  const header = ['conversation', 'date', 'channel', 'worker', 'grounded', 'escalated', 'resolved', 'first_reply_ms']
  const lines = records.map((record) =>
    [
      record.conversationId,
      record.date,
      record.channel,
      record.worker,
      record.grounded,
      record.escalated,
      record.resolved,
      record.firstReplyMs,
    ]
      .map(csvCell)
      .join(','),
  )
  return [header.join(','), ...lines].join('\n')
}
