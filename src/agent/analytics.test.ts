import { describe, expect, it } from 'vitest'
import {
  SEED_TURN_RECORDS,
  computeAnalytics,
  formatRate,
  formatReplyTime,
  median,
  toCsv,
  type TurnRecord,
} from './analytics'

describe('analytics — demo sample', () => {
  it('has 30 turns over 7 days', () => {
    expect(SEED_TURN_RECORDS).toHaveLength(30)
    const dates = [...new Set(SEED_TURN_RECORDS.map((record) => record.date))].sort()
    expect(dates).toEqual([
      '2026-11-27',
      '2026-11-28',
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
    ])
  })

  it('computes the headline rates from the rows', () => {
    const summary = computeAnalytics(SEED_TURN_RECORDS)
    expect(summary.total).toBe(30)
    expect(summary.escalated).toBe(6)
    expect(summary.containmentRate).toBeCloseTo(0.8)
    expect(summary.resolutionRate).toBeCloseTo(0.9)
    expect(summary.handoffRate).toBeCloseTo(0.2)
    expect(summary.groundedRate).toBeCloseTo(0.9)
    expect(summary.medianFirstReplyMs).toBe(1200)
  })

  it('computes per-worker rates', () => {
    const summary = computeAnalytics(SEED_TURN_RECORDS)
    const byWorker = Object.fromEntries(summary.perWorker.map((row) => [row.worker, row]))
    expect(byWorker.tracking.turns).toBe(10)
    expect(byWorker.tracking.containmentRate).toBeCloseTo(1)
    expect(byWorker.refund.turns).toBe(8)
    expect(byWorker.refund.containmentRate).toBeCloseTo(0.75)
    expect(byWorker.subscription.turns).toBe(6)
    expect(byWorker.subscription.containmentRate).toBeCloseTo(1)
    expect(byWorker.escalation.turns).toBe(3)
    expect(byWorker.escalation.containmentRate).toBeCloseTo(0)
    expect(byWorker.fallback.turns).toBe(3)
    expect(byWorker.fallback.groundedRate).toBeCloseTo(0)
  })

  it('computes per-day containment', () => {
    const summary = computeAnalytics(SEED_TURN_RECORDS)
    expect(summary.perDay).toHaveLength(7)
    const byDay = Object.fromEntries(summary.perDay.map((row) => [row.date, row]))
    expect(byDay['2026-11-27'].containmentRate).toBeCloseTo(1)
    expect(byDay['2026-12-03'].turns).toBe(5)
    expect(byDay['2026-12-03'].containmentRate).toBeCloseTo(0.6)
  })

  it('keeps the three recorded conversations in the sample', () => {
    const byConversation = Object.fromEntries(SEED_TURN_RECORDS.map((record) => [record.conversationId, record]))
    expect(byConversation['CONV-301'].worker).toBe('tracking')
    expect(byConversation['CONV-301'].resolved).toBe(true)
    expect(byConversation['CONV-302'].escalated).toBe(true)
    expect(byConversation['CONV-302'].resolved).toBe(false)
    expect(byConversation['CONV-303'].worker).toBe('subscription')
  })
})

describe('analytics — helpers', () => {
  it('median handles odd, even, and empty lists', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 2, 3])).toBe(2.5)
    expect(median([])).toBe(0)
  })

  it('formats rates and reply times', () => {
    expect(formatRate(0.8)).toBe('80%')
    expect(formatRate(0.933)).toBe('93%')
    expect(formatReplyTime(1200)).toBe('1.2s')
    expect(formatReplyTime(750)).toBe('0.8s')
  })

  it('returns zeros for an empty sample', () => {
    const summary = computeAnalytics([])
    expect(summary.total).toBe(0)
    expect(summary.containmentRate).toBe(0)
    expect(summary.resolutionRate).toBe(0)
    expect(summary.handoffRate).toBe(0)
    expect(summary.groundedRate).toBe(0)
    expect(summary.medianFirstReplyMs).toBe(0)
    expect(summary.perWorker).toEqual([])
    expect(summary.perDay).toEqual([])
  })

  it('exports the underlying rows as CSV', () => {
    const csv = toCsv(SEED_TURN_RECORDS)
    const lines = csv.split('\n')
    expect(lines[0]).toBe('conversation,date,channel,worker,grounded,escalated,resolved,first_reply_ms')
    expect(lines).toHaveLength(31)
    expect(csv).toContain('CONV-301,2026-12-02,Chat,tracking,true,false,true,1150')
    expect(csv).toContain('CONV-302,2026-12-03,Chat,refund,true,true,false,1400')
  })

  it('escapes commas and quotes in CSV cells', () => {
    const record: TurnRecord = {
      id: 'turn-x',
      conversationId: 'CONV-"1,2"',
      date: '2026-12-03',
      channel: 'Chat',
      worker: 'tracking',
      grounded: true,
      escalated: false,
      resolved: true,
      firstReplyMs: 1000,
    }
    expect(toCsv([record])).toContain('"CONV-""1,2"""')
  })
})
