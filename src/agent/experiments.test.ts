import { describe, expect, it } from 'vitest'
import { EXPERIMENT_SAMPLES, hash01, runExperiment } from './experiments'

describe('experiments', () => {
  it('has a 20-message sample', () => {
    expect(EXPERIMENT_SAMPLES).toHaveLength(20)
    expect(EXPERIMENT_SAMPLES.every((sample) => sample.difficulty >= 0 && sample.difficulty <= 1)).toBe(true)
  })

  it('hash01 is deterministic and in range', () => {
    expect(hash01('PB-1:v1:s1')).toBe(hash01('PB-1:v1:s1'))
    expect(hash01('PB-1:v1:s1')).toBeGreaterThanOrEqual(0)
    expect(hash01('PB-1:v1:s1')).toBeLessThan(1)
    expect(hash01('PB-1:v2:s1')).not.toBe(hash01('PB-1:v1:s1'))
  })

  it('is deterministic: the same versions give the same result', () => {
    const first = runExperiment('PB-1:v1', 'PB-1:v2', EXPERIMENT_SAMPLES)
    const second = runExperiment('PB-1:v1', 'PB-1:v2', EXPERIMENT_SAMPLES)
    expect(second).toEqual(first)
    expect(first.a.samples).toBe(20)
    expect(first.b.samples).toBe(20)
    expect(first.a.contained + first.a.resolved).toBeGreaterThan(0)
  })

  it('refuses a verdict on a sample too small to call', () => {
    const result = runExperiment('PB-1:v1', 'PB-1:v2', EXPERIMENT_SAMPLES.slice(0, 5))
    expect(result.verdict).toBe('none')
    expect(result.verdictText).toContain('only 5 samples')
  })

  it('calls a winner only when the gap clears 10 points, and names it honestly', () => {
    const result = runExperiment('PB-1:v1', 'PB-1:v2', EXPERIMENT_SAMPLES)
    if (Math.abs(result.containmentGap) >= 0.1) {
      expect(result.verdict).toBe(result.containmentGap > 0 ? 'b' : 'a')
      expect(result.verdictText).toContain('wins')
    } else {
      expect(result.verdict).toBe('none')
      expect(result.verdictText).toContain('within noise')
    }
  })

  it('calls version A the winner when it clears the gap', () => {
    // Deterministic hashes: search version keys until one pair gives
    // A a 10-point containment lead over B.
    let result: ReturnType<typeof runExperiment> | undefined
    for (let index = 0; index < 200 && !result; index += 1) {
      const candidate = runExperiment(`search-a:v${index}`, `search-b:v${index}`, EXPERIMENT_SAMPLES)
      if (candidate.containmentGap <= -0.1) result = candidate
    }
    expect(result).toBeDefined()
    expect(result!.verdict).toBe('a')
    expect(result!.verdictText).toContain('Version A wins')
  })

  it('reports containment and resolution per variant', () => {
    const result = runExperiment('PB-2:v1', 'PB-2:v2', EXPERIMENT_SAMPLES)
    for (const variant of [result.a, result.b]) {
      expect(variant.resolved).toBeGreaterThanOrEqual(variant.contained)
      expect(variant.containmentRate).toBeCloseTo(variant.contained / 20)
      expect(variant.resolutionRate).toBeCloseTo(variant.resolved / 20)
    }
  })
})
