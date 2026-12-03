/**
 * A/B experiments (Phase 4). Two versions of one playbook run against
 * the same sample of customer messages, and the results are compared
 * side by side. This is a SIMULATION on a fixed demo sample — the
 * outcome for each sample is decided by a deterministic hash of the
 * version key and the sample id, so the same experiment always gives
 * the same result and the test suite can assert on it.
 *
 * Honesty rules, shown in the UI and enforced here:
 * - A "winner" needs a containment gap of at least 10 points AND at
 *   least 20 samples per variant; anything smaller is noise and the
 *   verdict says so plainly.
 * - A version never wins by assertion: the numbers are the comparison.
 */

export interface ExperimentSample {
  id: string
  prompt: string
  /** 0 (easy) to 1 (hard): harder samples pass less often. */
  difficulty: number
}

export const EXPERIMENT_SAMPLES: ExperimentSample[] = [
  { id: 's1', prompt: 'Where is order ORD-1042?', difficulty: 0.1 },
  { id: 's2', prompt: 'Refund order ORD-1042', difficulty: 0.3 },
  { id: 's3', prompt: 'Cancel my subscription', difficulty: 0.3 },
  { id: 's4', prompt: 'I want a refund for ORD-1044', difficulty: 0.4 },
  { id: 's5', prompt: 'Talk to a human', difficulty: 0.1 },
  { id: 's6', prompt: 'Where is my parcel?', difficulty: 0.6 },
  { id: 's7', prompt: 'Refund my order', difficulty: 0.6 },
  { id: 's8', prompt: 'How do I change my plan?', difficulty: 0.5 },
  { id: 's9', prompt: 'What is the weather today?', difficulty: 0.9 },
  { id: 's10', prompt: 'Cancel Maya’s subscription', difficulty: 0.4 },
  { id: 's11', prompt: 'Track ORD-1043', difficulty: 0.2 },
  { id: 's12', prompt: 'I was charged twice', difficulty: 0.7 },
  { id: 's13', prompt: 'My order arrived damaged', difficulty: 0.8 },
  { id: 's14', prompt: 'How long do refunds take?', difficulty: 0.2 },
  { id: 's15', prompt: 'Can I change my delivery address?', difficulty: 0.7 },
  { id: 's16', prompt: 'Stop my subscription at the end of the month', difficulty: 0.5 },
  { id: 's17', prompt: 'I need help with something else', difficulty: 0.8 },
  { id: 's18', prompt: 'Refund ORD-1043', difficulty: 0.3 },
  { id: 's19', prompt: 'Where is order ORD-1044?', difficulty: 0.2 },
  { id: 's20', prompt: 'I want to speak to a manager', difficulty: 0.3 },
]

/** FNV-1a hash, mapped to [0, 1) — deterministic across runs. */
export function hash01(key: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0) / 0x100000000
}

export interface VariantOutcome {
  key: string
  samples: number
  contained: number
  resolved: number
  containmentRate: number
  resolutionRate: number
}

function simulateVariant(key: string, samples: ExperimentSample[]): VariantOutcome {
  let contained = 0
  let resolved = 0
  for (const sample of samples) {
    const passProbability = 0.92 - 0.6 * sample.difficulty
    const isContained = hash01(`${key}:${sample.id}`) < passProbability
    // A turn the agent could not contain is resolved half the time by
    // the human after the handoff.
    const isResolved = isContained || hash01(`${key}:${sample.id}:rescue`) < 0.5
    if (isContained) contained += 1
    if (isResolved) resolved += 1
  }
  return {
    key,
    samples: samples.length,
    contained,
    resolved,
    containmentRate: samples.length === 0 ? 0 : contained / samples.length,
    resolutionRate: samples.length === 0 ? 0 : resolved / samples.length,
  }
}

export type ExperimentVerdict = 'a' | 'b' | 'none'

export interface ExperimentResult {
  a: VariantOutcome
  b: VariantOutcome
  /** Containment gap (B minus A), in points of a rate (e.g. 0.1 = 10 points). */
  containmentGap: number
  verdict: ExperimentVerdict
  /** Plain-language verdict, including why a winner was or was not called. */
  verdictText: string
}

export const MIN_SAMPLES_FOR_VERDICT = 20
export const MIN_GAP_FOR_VERDICT = 0.1

export function runExperiment(versionAKey: string, versionBKey: string, samples: ExperimentSample[]): ExperimentResult {
  const a = simulateVariant(versionAKey, samples)
  const b = simulateVariant(versionBKey, samples)
  const containmentGap = b.containmentRate - a.containmentRate
  let verdict: ExperimentVerdict = 'none'
  let verdictText =
    'No clear winner — the difference is within noise for this sample size. Run more samples or a larger gap before shipping a version.'
  if (samples.length < MIN_SAMPLES_FOR_VERDICT) {
    verdictText = `No clear winner — only ${samples.length} samples ran, and a verdict needs at least ${MIN_SAMPLES_FOR_VERDICT}.`
  } else if (containmentGap >= MIN_GAP_FOR_VERDICT) {
    verdict = 'b'
    verdictText = `Version B wins — it contained ${Math.round(containmentGap * 100)} points more of the sample than version A.`
  } else if (containmentGap <= -MIN_GAP_FOR_VERDICT) {
    verdict = 'a'
    verdictText = `Version A wins — it contained ${Math.round(-containmentGap * 100)} points more of the sample than version B.`
  }
  return { a, b, containmentGap, verdict, verdictText }
}
