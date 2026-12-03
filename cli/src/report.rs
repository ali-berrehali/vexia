//! Report rendering for the Vexia agent CLI.
//!
//! Three output shapes, all computed from the same
//! [`AnalyticsSummary`]:
//!
//! * **Text** (default): the human-readable report — headline rates,
//!   per-worker and per-day tables, the same numbers the analytics
//!   page shows.
//! * **JSON**: the summary serialized, for piping into other tools.
//! * **CSV**: the underlying turn rows, exactly the export the
//!   analytics page offers (`src/agent/analytics.ts`, `toCsv`).
//!
//! This module also owns the `check` subcommand's expectations: the
//! values the shipped sample must reproduce (containment 80%,
//! resolution 90%, handoff 20%, grounded 90%, median first reply
//! 1,200 ms, 30 turns, per-worker counts refund 8 / tracking 10 /
//! subscription 6 / escalation 3 / fallback 3). A check failure
//! means the loaded data has drifted from the workspace — the CLI
//! reports which number moved, instead of silently printing a
//! different report.

use crate::analytics::{compute_analytics, AnalyticsSummary};
use crate::model::{format_rate, format_reply_time, TurnRecord};

/// The output format for the `report` subcommand.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReportFormat {
    Text,
    Json,
    Csv,
}

impl ReportFormat {
    /// Parse `--format text|json|csv`; anything else is an error
    /// naming the value the user gave.
    pub fn parse(value: &str) -> Result<Self, String> {
        match value.to_ascii_lowercase().as_str() {
            "text" => Ok(ReportFormat::Text),
            "json" => Ok(ReportFormat::Json),
            "csv" => Ok(ReportFormat::Csv),
            other => Err(format!(
                "unknown report format \"{}\" (expected text, json, or csv)",
                other
            )),
        }
    }
}

/// Render the human-readable text report.
pub fn render_text(summary: &AnalyticsSummary) -> String {
    let mut out = String::new();
    out.push_str("Vexia analytics — 30-turn demo sample (27 Nov – 3 Dec 2026)\n");
    out.push_str(&format!("Turns: {} ({} handed off)\n", summary.total, summary.escalated));
    out.push('\n');
    out.push_str("Headline metrics:\n");
    out.push_str(&format!(
        "  containment:        {}\n",
        format_rate(summary.containment_rate)
    ));
    out.push_str(&format!(
        "  resolution:         {}\n",
        format_rate(summary.resolution_rate)
    ));
    out.push_str(&format!(
        "  handoff:            {}\n",
        format_rate(summary.handoff_rate)
    ));
    out.push_str(&format!(
        "  grounded:           {}\n",
        format_rate(summary.grounded_rate)
    ));
    out.push_str(&format!(
        "  median first reply: {}\n",
        format_reply_time(summary.median_first_reply_ms as u64)
    ));
    out.push('\n');
    out.push_str("Per worker:\n");
    out.push_str("  worker        turns  containment  resolution  grounded\n");
    for worker in &summary.per_worker {
        out.push_str(&format!(
            "  {:<13} {:>5}  {:>11}  {:>10}  {:>8}\n",
            worker.worker,
            worker.turns,
            format_rate(worker.containment_rate),
            format_rate(worker.resolution_rate),
            format_rate(worker.grounded_rate),
        ));
    }
    out.push('\n');
    out.push_str("Per day:\n");
    out.push_str("  date        turns  containment\n");
    for day in &summary.per_day {
        out.push_str(&format!(
            "  {}  {:>5}  {:>11}\n",
            day.date,
            day.turns,
            format_rate(day.containment_rate),
        ));
    }
    out.push('\n');
    out.push_str("Per channel:\n");
    for channel in &summary.per_channel {
        out.push_str(&format!(
            "  {:<6} turns {:>2}  containment {}\n",
            channel.channel,
            channel.turns,
            format_rate(channel.containment_rate),
        ));
    }
    out
}

/// Render the summary as pretty JSON.
pub fn render_json(summary: &AnalyticsSummary) -> String {
    serde_json::to_string_pretty(summary).unwrap_or_else(|_| "{}".to_string())
}

/// One CSV cell, quoted when it contains a comma, quote, or newline.
fn csv_cell(value: &str) -> String {
    if value.contains(',') || value.contains('"') || value.contains('\n') {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_string()
    }
}

/// Render the underlying turn rows as CSV — exactly the export the
/// analytics page offers, same header and column order.
pub fn render_csv(turns: &[TurnRecord]) -> String {
    let mut out = String::new();
    out.push_str("conversation,date,channel,worker,grounded,escalated,resolved,first_reply_ms\n");
    for turn in turns {
        let cells = [
            csv_cell(&turn.conversation_id),
            csv_cell(&turn.date),
            csv_cell(&turn.channel),
            csv_cell(&turn.worker),
            turn.grounded.to_string(),
            turn.escalated.to_string(),
            turn.resolved.to_string(),
            turn.first_reply_ms.to_string(),
        ];
        out.push_str(&cells.join(","));
        out.push('\n');
    }
    out
}

/// Render a report in the requested format from a slice of turns.
pub fn render_report(turns: &[TurnRecord], format: ReportFormat) -> String {
    match format {
        ReportFormat::Csv => render_csv(turns),
        _ => {
            let summary = compute_analytics(turns);
            match format {
                ReportFormat::Text => render_text(&summary),
                ReportFormat::Json => render_json(&summary),
                ReportFormat::Csv => unreachable!(),
            }
        }
    }
}

/// One expectation the `check` subcommand verifies.
#[derive(Debug, Clone)]
pub struct CheckExpectation {
    /// Human-readable name, e.g. `containment rate`.
    pub name: String,
    /// What the loaded data produced.
    pub actual: String,
    /// What the shipped sample must produce.
    pub expected: String,
    /// Whether they agree (within tolerance for rates).
    pub passed: bool,
}

/// Expected headline values for the shipped 30-turn sample.
pub const EXPECTED_TOTAL: usize = 30;
pub const EXPECTED_CONTAINMENT: f64 = 0.80;
pub const EXPECTED_RESOLUTION: f64 = 0.90;
pub const EXPECTED_HANDOFF: f64 = 0.20;
pub const EXPECTED_GROUNDED: f64 = 0.90;
pub const EXPECTED_MEDIAN_FIRST_REPLY_MS: f64 = 1200.0;

/// Expected per-worker turn counts, in worker order.
pub const EXPECTED_WORKER_TURNS: [(&str, usize); 5] = [
    ("refund", 8),
    ("tracking", 10),
    ("subscription", 6),
    ("escalation", 3),
    ("fallback", 3),
];

/// How close a rate must be to its expected value to pass (half a
/// percentage point — enough for float rounding, tight enough to
/// catch a changed row).
pub const RATE_TOLERANCE: f64 = 0.005;

/// Verify the loaded turns reproduce the shipped sample's numbers.
///
/// Returns the individual expectations; the caller decides the exit
/// code from whether all of them passed.
pub fn check_sample(turns: &[TurnRecord]) -> Vec<CheckExpectation> {
    let summary = compute_analytics(turns);
    let mut checks: Vec<CheckExpectation> = Vec::new();

    let rate_check = |name: &str, actual: f64, expected: f64| CheckExpectation {
        name: name.to_string(),
        actual: format_rate(actual),
        expected: format_rate(expected),
        passed: (actual - expected).abs() <= RATE_TOLERANCE,
    };

    checks.push(CheckExpectation {
        name: "total turns".to_string(),
        actual: summary.total.to_string(),
        expected: EXPECTED_TOTAL.to_string(),
        passed: summary.total == EXPECTED_TOTAL,
    });
    checks.push(rate_check(
        "containment rate",
        summary.containment_rate,
        EXPECTED_CONTAINMENT,
    ));
    checks.push(rate_check(
        "resolution rate",
        summary.resolution_rate,
        EXPECTED_RESOLUTION,
    ));
    checks.push(rate_check(
        "handoff rate",
        summary.handoff_rate,
        EXPECTED_HANDOFF,
    ));
    checks.push(rate_check(
        "grounded rate",
        summary.grounded_rate,
        EXPECTED_GROUNDED,
    ));
    checks.push(CheckExpectation {
        name: "median first reply".to_string(),
        actual: format_reply_time(summary.median_first_reply_ms as u64),
        expected: format_reply_time(EXPECTED_MEDIAN_FIRST_REPLY_MS as u64),
        passed: (summary.median_first_reply_ms - EXPECTED_MEDIAN_FIRST_REPLY_MS).abs() <= 1.0,
    });

    for (worker, expected_turns) in EXPECTED_WORKER_TURNS {
        let actual_turns = summary
            .per_worker
            .iter()
            .find(|w| w.worker == worker)
            .map(|w| w.turns)
            .unwrap_or(0);
        checks.push(CheckExpectation {
            name: format!("{} turns", worker),
            actual: actual_turns.to_string(),
            expected: expected_turns.to_string(),
            passed: actual_turns == expected_turns,
        });
    }

    // The sample covers 27 Nov – 3 Dec 2026: seven days.
    checks.push(CheckExpectation {
        name: "days covered".to_string(),
        actual: summary.per_day.len().to_string(),
        expected: "7".to_string(),
        passed: summary.per_day.len() == 7,
    });

    checks
}

/// Render the `check` results as text, one line per expectation.
pub fn render_check(checks: &[CheckExpectation]) -> String {
    let mut out = String::new();
    for check in checks {
        let mark = if check.passed { "ok  " } else { "FAIL" };
        out.push_str(&format!(
            "{} {:<20} actual {:>6}  expected {:>6}\n",
            mark, check.name, check.actual, check.expected
        ));
    }
    let failed = checks.iter().filter(|c| !c.passed).count();
    if failed == 0 {
        out.push_str(&format!(
            "\nAll {} checks passed — the loaded data matches the shipped sample.\n",
            checks.len()
        ));
    } else {
        out.push_str(&format!(
            "\n{} of {} checks failed — the loaded data has drifted from the shipped sample.\n",
            failed,
            checks.len()
        ));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::analytics::compute_analytics;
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
        ]
    }

    #[test]
    fn report_format_parses_all_names_case_insensitively() {
        assert_eq!(ReportFormat::parse("text").unwrap(), ReportFormat::Text);
        assert_eq!(ReportFormat::parse("JSON").unwrap(), ReportFormat::Json);
        assert_eq!(ReportFormat::parse("Csv").unwrap(), ReportFormat::Csv);
    }

    #[test]
    fn report_format_rejects_unknown_names() {
        let err = ReportFormat::parse("yaml").unwrap_err();
        assert!(err.contains("yaml"));
        assert!(err.contains("text, json, or csv"));
    }

    #[test]
    fn render_text_contains_headline_numbers() {
        let summary = compute_analytics(&sample());
        let text = render_text(&summary);
        assert!(text.contains("Turns: 2"));
        assert!(text.contains("containment:"));
        assert!(text.contains("50%")); // 1 of 2 contained
        assert!(text.contains("median first reply: 1.5s"));
        assert!(text.contains("tracking"));
        assert!(text.contains("refund"));
    }

    #[test]
    fn render_json_is_valid_and_camel_case() {
        let summary = compute_analytics(&sample());
        let text = render_json(&summary);
        let parsed: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert_eq!(parsed["total"], 2);
        assert_eq!(parsed["containmentRate"], 0.5);
    }

    #[test]
    fn render_csv_matches_the_analytics_page_export() {
        let csv = render_csv(&sample());
        let lines: Vec<&str> = csv.lines().collect();
        assert_eq!(
            lines[0],
            "conversation,date,channel,worker,grounded,escalated,resolved,first_reply_ms"
        );
        assert_eq!(lines[1], "CONV-turn-1,2026-12-01,Chat,tracking,true,false,true,900");
        assert_eq!(lines[2], "CONV-turn-2,2026-12-01,Chat,refund,true,true,true,2100");
    }

    #[test]
    fn csv_cell_quotes_commas_and_quotes() {
        assert_eq!(csv_cell("plain"), "plain");
        assert_eq!(csv_cell("has,comma"), "\"has,comma\"");
        assert_eq!(csv_cell("has\"quote"), "\"has\"\"quote\"");
    }

    #[test]
    fn render_report_dispatches_by_format() {
        let turns = sample();
        assert!(render_report(&turns, ReportFormat::Text).contains("Vexia analytics"));
        assert!(render_report(&turns, ReportFormat::Json).contains("\"total\": 2"));
        assert!(render_report(&turns, ReportFormat::Csv).starts_with("conversation,date"));
    }

    #[test]
    fn check_sample_fails_on_a_short_sample() {
        let checks = check_sample(&sample());
        assert!(checks.iter().any(|c| !c.passed));
        let total = checks.iter().find(|c| c.name == "total turns").unwrap();
        assert!(!total.passed);
        assert_eq!(total.actual, "2");
        assert_eq!(total.expected, "30");
    }

    #[test]
    fn check_sample_passes_when_rates_match_within_tolerance() {
        // A synthetic 30-turn sample built to the expected rates:
        // 24 contained, 27 resolved, 6 escalated, 27 grounded.
        let mut turns: Vec<TurnRecord> = Vec::new();
        let workers = ["refund", "tracking", "subscription", "escalation", "fallback"];
        for i in 0..30 {
            let worker = workers[i % 5];
            // Escalated turns: 6 of them, all resolved except 3.
            let escalated = i < 6;
            let resolved = !(i == 3 || i == 4 || i == 5);
            turns.push(turn(
                &format!("turn-{}", i + 1),
                worker,
                true,
                escalated,
                resolved,
                1200,
            ));
        }
        // Grounded: exactly 27 of 30 — unground the last three.
        for t in turns.iter_mut().skip(27) {
            t.grounded = false;
        }
        // Per-worker counts will not match (6 each), so only the
        // headline checks are asserted here.
        let checks = check_sample(&turns);
        let by_name = |name: &str| checks.iter().find(|c| c.name == name).unwrap();
        assert!(by_name("total turns").passed);
        assert!(by_name("containment rate").passed);
        assert!(by_name("resolution rate").passed);
        assert!(by_name("handoff rate").passed);
        assert!(by_name("grounded rate").passed);
        assert!(by_name("median first reply").passed);
        // But the per-worker counts do not match the shipped sample.
        assert!(!by_name("refund turns").passed);
    }

    #[test]
    fn render_check_marks_failures_and_summarizes() {
        let checks = check_sample(&sample());
        let text = render_check(&checks);
        assert!(text.contains("FAIL"));
        assert!(text.contains("checks failed"));
        let passing: Vec<CheckExpectation> = checks
            .iter()
            .map(|c| CheckExpectation {
                passed: true,
                ..c.clone()
            })
            .collect();
        let text = render_check(&passing);
        assert!(text.contains("All"));
        assert!(text.contains("checks passed"));
        assert!(!text.contains("FAIL"));
    }
}
