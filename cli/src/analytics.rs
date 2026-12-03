//! Analytics over the 30-turn demo sample.
//!
//! Every number is computed from the rows — nothing here is a
//! hard-coded percentage. The definitions are the ones in
//! `src/agent/analytics.ts`, so the CLI, the web analytics page, the
//! Go server, and the Python harness all report the same values for
//! the same data:
//!
//! * **Containment**: the agent resolved the turn without a human
//!   (resolved AND NOT escalated) / all turns.
//! * **Resolution**: the turn ended resolved (by the agent, or by a
//!   human after a handoff) / all turns.
//! * **Handoff rate**: escalated turns / all turns.
//! * **Grounded rate**: turns whose answer was backed by citations
//!   / all turns.
//! * **Median first reply**: the median time to the agent's first
//!   reply.
//!
//! For the shipped sample the expected values are containment 80%,
//! resolution 90%, handoff 20%, grounded 90%, median first reply
//! 1,200 ms. The `check` command in `report.rs` verifies the loaded
//! data reproduces them.

use serde::Serialize;

use crate::model::{TurnRecord, WORKER_ORDER};

/// Per-worker breakdown, mirroring the TypeScript `WorkerStats`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkerStats {
    pub worker: String,
    pub turns: usize,
    pub containment_rate: f64,
    pub resolution_rate: f64,
    pub grounded_rate: f64,
    /// Turns this worker handed to a human.
    pub escalated: usize,
}

/// Per-day breakdown, mirroring the TypeScript `DayStats`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayStats {
    pub date: String,
    pub turns: usize,
    pub containment_rate: f64,
    pub resolution_rate: f64,
    pub grounded_rate: f64,
}

/// Per-channel breakdown (Chat vs Voice), an extra cut the CLI
/// reports alongside the TypeScript summary.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelStats {
    pub channel: String,
    pub turns: usize,
    pub containment_rate: f64,
    pub resolution_rate: f64,
    pub grounded_rate: f64,
}

/// The full analytics summary, mirroring `AnalyticsSummary`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsSummary {
    pub total: usize,
    /// Turns handed to a human.
    pub escalated: usize,
    pub containment_rate: f64,
    pub resolution_rate: f64,
    pub handoff_rate: f64,
    pub grounded_rate: f64,
    pub median_first_reply_ms: f64,
    pub per_worker: Vec<WorkerStats>,
    pub per_day: Vec<DayStats>,
    pub per_channel: Vec<ChannelStats>,
}

/// The four headline rates for a slice of turns.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rates {
    pub containment: f64,
    pub resolution: f64,
    pub handoff: f64,
    pub grounded: f64,
}

fn rate(part: usize, whole: usize) -> f64 {
    if whole == 0 {
        0.0
    } else {
        part as f64 / whole as f64
    }
}

/// Median of a list of numbers; 0 for an empty list.
pub fn median(values: &[u64]) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    let mut sorted: Vec<u64> = values.to_vec();
    sorted.sort_unstable();
    let middle = sorted.len() / 2;
    if sorted.len() % 2 == 1 {
        sorted[middle] as f64
    } else {
        (sorted[middle - 1] as f64 + sorted[middle] as f64) / 2.0
    }
}

fn summarize(turns: &[TurnRecord]) -> Rates {
    let total = turns.len();
    let contained = turns
        .iter()
        .filter(|t| t.resolved && !t.escalated)
        .count();
    let resolved = turns.iter().filter(|t| t.resolved).count();
    let escalated = turns.iter().filter(|t| t.escalated).count();
    let grounded = turns.iter().filter(|t| t.grounded).count();
    Rates {
        containment: rate(contained, total),
        resolution: rate(resolved, total),
        handoff: rate(escalated, total),
        grounded: rate(grounded, total),
    }
}

/// Compute the full analytics summary for a slice of turns.
pub fn compute_analytics(turns: &[TurnRecord]) -> AnalyticsSummary {
    let summary = summarize(turns);
    let first_replies: Vec<u64> = turns.iter().map(|t| t.first_reply_ms).collect();

    let per_worker: Vec<WorkerStats> = WORKER_ORDER
        .iter()
        .filter_map(|worker| {
            let worker_turns: Vec<&TurnRecord> =
                turns.iter().filter(|t| t.worker == *worker).collect();
            if worker_turns.is_empty() {
                return None;
            }
            let owned: Vec<TurnRecord> =
                worker_turns.iter().map(|t| (*t).clone()).collect();
            let worker_summary = summarize(&owned);
            Some(WorkerStats {
                worker: worker.to_string(),
                turns: worker_turns.len(),
                containment_rate: worker_summary.containment,
                resolution_rate: worker_summary.resolution,
                grounded_rate: worker_summary.grounded,
                escalated: worker_turns.iter().filter(|t| t.escalated).count(),
            })
        })
        .collect();

    let mut dates: Vec<String> = turns.iter().map(|t| t.date.clone()).collect();
    dates.sort();
    dates.dedup();
    let per_day: Vec<DayStats> = dates
        .iter()
        .map(|date| {
            let day_turns: Vec<TurnRecord> = turns
                .iter()
                .filter(|t| &t.date == date)
                .cloned()
                .collect();
            let day_summary = summarize(&day_turns);
            DayStats {
                date: date.clone(),
                turns: day_turns.len(),
                containment_rate: day_summary.containment,
                resolution_rate: day_summary.resolution,
                grounded_rate: day_summary.grounded,
            }
        })
        .collect();

    let per_channel: Vec<ChannelStats> = ["Chat", "Voice"]
        .iter()
        .filter_map(|channel| {
            let channel_turns: Vec<TurnRecord> = turns
                .iter()
                .filter(|t| t.channel == *channel)
                .cloned()
                .collect();
            if channel_turns.is_empty() {
                return None;
            }
            let channel_summary = summarize(&channel_turns);
            Some(ChannelStats {
                channel: channel.to_string(),
                turns: channel_turns.len(),
                containment_rate: channel_summary.containment,
                resolution_rate: channel_summary.resolution,
                grounded_rate: channel_summary.grounded,
            })
        })
        .collect();

    AnalyticsSummary {
        total: turns.len(),
        escalated: turns.iter().filter(|t| t.escalated).count(),
        containment_rate: summary.containment,
        resolution_rate: summary.resolution,
        handoff_rate: summary.handoff,
        grounded_rate: summary.grounded,
        median_first_reply_ms: median(&first_replies),
        per_worker,
        per_day,
        per_channel,
    }
}

/// Filter turns by worker and/or day, for the `--worker` and
/// `--day` report options. Unknown filters match nothing, which the
/// caller reports as an empty report rather than an error — the
/// filter is a view, not a lookup.
pub fn filter_turns<'a>(
    turns: &'a [TurnRecord],
    worker: Option<&str>,
    day: Option<&str>,
) -> Vec<&'a TurnRecord> {
    turns
        .iter()
        .filter(|t| worker.map_or(true, |w| t.worker == w))
        .filter(|t| day.map_or(true, |d| t.date == d))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::TurnRecord;

    fn turn(id: &str, worker: &str, grounded: bool, escalated: bool, resolved: bool, ms: u64) -> TurnRecord {
        TurnRecord {
            id: id.to_string(),
            conversation_id: format!("CONV-{}", id),
            date: "2026-12-01".to_string(),
            channel: "Chat".to_string(),
            worker: worker.to_string(),
            grounded,
            escalated,
            resolved,
            first_reply_ms: ms,
        }
    }

    fn sample() -> Vec<TurnRecord> {
        vec![
            turn("turn-1", "tracking", true, false, true, 900),
            turn("turn-2", "refund", true, true, true, 2100),
            turn("turn-3", "fallback", false, false, true, 750),
            turn("turn-4", "escalation", true, true, false, 2800),
        ]
    }

    #[test]
    fn median_of_odd_list_is_the_middle_value() {
        assert_eq!(median(&[3, 1, 2]), 2.0);
    }

    #[test]
    fn median_of_even_list_averages_the_middle_two() {
        assert_eq!(median(&[1, 2, 3, 4]), 2.5);
    }

    #[test]
    fn median_of_empty_list_is_zero() {
        assert_eq!(median(&[]), 0.0);
    }

    #[test]
    fn summarize_counts_containment_as_resolved_and_not_escalated() {
        let summary = summarize(&sample());
        assert_eq!(summary.containment, 0.5); // turns 1 and 3
        assert_eq!(summary.resolution, 0.75); // turns 1, 2, 3
        assert_eq!(summary.handoff, 0.5); // turns 2 and 4
        assert_eq!(summary.grounded, 0.75); // turns 1, 2, 4
    }

    #[test]
    fn summarize_of_empty_slice_is_all_zero() {
        let summary = summarize(&[]);
        assert_eq!(summary.containment, 0.0);
        assert_eq!(summary.resolution, 0.0);
        assert_eq!(summary.handoff, 0.0);
        assert_eq!(summary.grounded, 0.0);
    }

    #[test]
    fn compute_analytics_reports_totals_and_median() {
        let summary = compute_analytics(&sample());
        assert_eq!(summary.total, 4);
        assert_eq!(summary.escalated, 2);
        assert_eq!(summary.median_first_reply_ms, 1500.0);
    }

    #[test]
    fn compute_analytics_per_worker_skips_absent_workers() {
        let summary = compute_analytics(&sample());
        let workers: Vec<&str> = summary
            .per_worker
            .iter()
            .map(|w| w.worker.as_str())
            .collect();
        assert_eq!(workers, vec!["refund", "tracking", "escalation", "fallback"]);
        let refund = &summary.per_worker[0];
        assert_eq!(refund.turns, 1);
        assert_eq!(refund.containment_rate, 0.0);
        assert_eq!(refund.escalated, 1);
    }

    #[test]
    fn compute_analytics_per_day_groups_by_date() {
        let mut turns = sample();
        turns[3].date = "2026-12-02".to_string();
        let summary = compute_analytics(&turns);
        assert_eq!(summary.per_day.len(), 2);
        assert_eq!(summary.per_day[0].date, "2026-12-01");
        assert_eq!(summary.per_day[0].turns, 3);
        assert_eq!(summary.per_day[1].date, "2026-12-02");
        assert_eq!(summary.per_day[1].turns, 1);
    }

    #[test]
    fn compute_analytics_per_channel_splits_chat_and_voice() {
        let mut turns = sample();
        turns[1].channel = "Voice".to_string();
        turns[3].channel = "Voice".to_string();
        let summary = compute_analytics(&turns);
        assert_eq!(summary.per_channel.len(), 2);
        assert_eq!(summary.per_channel[0].channel, "Chat");
        assert_eq!(summary.per_channel[0].turns, 2);
        assert_eq!(summary.per_channel[1].channel, "Voice");
        assert_eq!(summary.per_channel[1].turns, 2);
    }

    #[test]
    fn filter_turns_by_worker_and_day() {
        let turns = sample();
        assert_eq!(filter_turns(&turns, Some("refund"), None).len(), 1);
        assert_eq!(filter_turns(&turns, None, Some("2026-12-01")).len(), 4);
        assert_eq!(filter_turns(&turns, None, Some("2026-12-02")).len(), 0);
        assert_eq!(filter_turns(&turns, Some("billing"), None).len(), 0);
        assert_eq!(
            filter_turns(&turns, Some("tracking"), Some("2026-12-01")).len(),
            1
        );
    }

    #[test]
    fn summary_serializes_with_camel_case_keys() {
        let summary = compute_analytics(&sample());
        let json = serde_json::to_string(&summary).unwrap();
        assert!(json.contains("\"containmentRate\""));
        assert!(json.contains("\"medianFirstReplyMs\""));
        assert!(json.contains("\"perWorker\""));
    }
}
