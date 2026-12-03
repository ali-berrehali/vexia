//! Knowledge-article ranking for the Vexia agent CLI.
//!
//! The retrieval step of the agent loop fetches the policy article a
//! turn needs (`src/agent/workers.ts` calls `getPolicy`, the engine
//! fetches `KB-1`/`KB-2`/`KB-3`). This module is the offline twin of
//! that step: given a free-text query, it ranks the same three
//! articles with the same hybrid scoring idea the C++ library and
//! the Go server use, so all three implementations agree on which
//! article a question is about:
//!
//! ```text
//! score(article, query) =
//!     sum over query terms of
//!         term_frequency(term, article body) * 1.0
//!         + term_frequency(term, article title) * TITLE_BOOST
//!     + recency(article)
//! ```
//!
//! * **Term frequency** counts whole-word occurrences, case
//!   insensitive. A term that appears twice in the body counts
//!   twice — repetition is evidence the article is about the term.
//! * **Title boost** (`TITLE_BOOST = 3.0`): a term in the title is
//!   worth three times a term in the body, because titles name what
//!   an article is about.
//! * **Recency**: `RECENCY_WEIGHT * max(0, 1 - days_since_update /
//!   RECENCY_WINDOW_DAYS)`, measured against the sample end date
//!   (3 Dec 2026). A recently revised article is preferred when the
//!   text match is tied. The window is 30 days, so an article
//!   revised within the sample window keeps some recency credit and
//!   an older one keeps none.
//!
//! Ties break by article id, so the ranking is deterministic. An
//! empty query ranks purely by recency — the freshest article
//! first — which is also how `articles` lists everything when no
//! query is given.

use crate::model::KnowledgeArticle;

/// A term in the title is worth this many body occurrences.
pub const TITLE_BOOST: f64 = 3.0;

/// How much recency can contribute to a score, at most.
pub const RECENCY_WEIGHT: f64 = 2.0;

/// Days over which recency credit decays linearly to zero.
pub const RECENCY_WINDOW_DAYS: f64 = 30.0;

/// Reference date for recency: the last day of the demo sample.
pub const REFERENCE_DATE: &str = "2026-12-03";

/// One article with its score for a query.
#[derive(Debug, Clone, PartialEq)]
pub struct RankedArticle<'a> {
    pub article: &'a KnowledgeArticle,
    /// The full hybrid score.
    pub score: f64,
    /// The text-match part of the score (before recency).
    pub text_score: f64,
    /// The recency part of the score.
    pub recency_score: f64,
    /// Which query terms matched, in query order.
    pub matched_terms: Vec<String>,
}

/// Split text into lowercase alphanumeric words.
///
/// Splitting on non-alphanumeric characters handles punctuation
/// (`Settings → Billing` becomes `settings`, `billing`) and the
/// en-dash in `3–5` without any special cases. Non-ASCII letters
/// are treated as separators, which is fine for this English-only
/// knowledge base.
pub fn tokenize(text: &str) -> Vec<String> {
    text.split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(|word| word.to_ascii_lowercase())
        .collect()
}

/// Whole-word occurrences of `term` in `tokens`.
pub fn term_frequency(term: &str, tokens: &[String]) -> usize {
    tokens.iter().filter(|token| token.as_str() == term).count()
}

/// Days between two ISO dates (`YYYY-MM-DD`), `later - earlier`.
///
/// A tiny date-to-days conversion (Howard Hinnant's days-from-civil
/// algorithm) — no calendar dependency, and exact for the dates in
/// this dataset. Returns 0 when either date is malformed, so a bad
/// `updated_at` degrades to "no recency credit" instead of an error.
pub fn days_between(earlier: &str, later: &str) -> i64 {
    fn days_from_civil(date: &str) -> Option<i64> {
        let parts: Vec<&str> = date.split('-').collect();
        if parts.len() != 3 {
            return None;
        }
        let year: i64 = parts[0].parse().ok()?;
        let month: i64 = parts[1].parse().ok()?;
        let day: i64 = parts[2].parse().ok()?;
        if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
            return None;
        }
        let y = if month <= 2 { year - 1 } else { year };
        let era = if y >= 0 { y } else { y - 399 } / 400;
        let yoe = y - era * 400;
        let mp = (month + 9) % 12;
        let doy = (153 * mp + 2) / 5 + day - 1;
        let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
        Some(era * 146097 + doe - 719468)
    }
    match (days_from_civil(earlier), days_from_civil(later)) {
        (Some(a), Some(b)) => b - a,
        _ => 0,
    }
}

/// Recency credit for an article updated on `updated_at`.
pub fn recency_score(updated_at: &str) -> f64 {
    let days = days_between(updated_at, REFERENCE_DATE);
    if days < 0 {
        // Updated after the reference date: full credit.
        return RECENCY_WEIGHT;
    }
    let remaining = 1.0 - days as f64 / RECENCY_WINDOW_DAYS;
    RECENCY_WEIGHT * remaining.max(0.0)
}

/// Score one article against tokenized query terms.
pub fn score_article<'a>(
    article: &'a KnowledgeArticle,
    terms: &[String],
) -> RankedArticle<'a> {
    let title_tokens = tokenize(&article.title);
    let body_tokens = tokenize(&article.body);
    let mut text_score = 0.0;
    let mut matched_terms: Vec<String> = Vec::new();
    for term in terms {
        let in_title = term_frequency(term, &title_tokens);
        let in_body = term_frequency(term, &body_tokens);
        if in_title > 0 || in_body > 0 {
            matched_terms.push(term.clone());
        }
        text_score += in_body as f64 + TITLE_BOOST * in_title as f64;
    }
    let recency = recency_score(&article.updated_at);
    RankedArticle {
        article,
        score: text_score + recency,
        text_score,
        recency_score: recency,
        matched_terms,
    }
}

/// Rank articles for a query string.
///
/// Articles are sorted by descending score, then by id for a
/// deterministic order. With an empty query every article scores
/// its recency only, so the list comes out freshest first.
pub fn rank_articles<'a>(
    articles: &'a [KnowledgeArticle],
    query: &str,
) -> Vec<RankedArticle<'a>> {
    let terms = tokenize(query);
    let mut ranked: Vec<RankedArticle<'a>> =
        articles.iter().map(|a| score_article(a, &terms)).collect();
    ranked.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.article.id.cmp(&b.article.id))
    });
    ranked
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::KnowledgeArticle;

    fn article(id: &str, title: &str, body: &str, updated_at: &str) -> KnowledgeArticle {
        KnowledgeArticle {
            id: id.to_string(),
            title: title.to_string(),
            body: body.to_string(),
            updated_at: updated_at.to_string(),
        }
    }

    fn kb() -> Vec<KnowledgeArticle> {
        vec![
            article(
                "KB-1",
                "Refund policy",
                "Orders can be refunded within 30 days of delivery. A refund is issued to the original payment method and takes 3-5 business days. A refund cannot be issued twice.",
                "2026-11-28",
            ),
            article(
                "KB-2",
                "Order tracking",
                "Every shipped order has a tracking number. Tracking updates appear within 24 hours.",
                "2026-12-02",
            ),
            article(
                "KB-3",
                "Cancelling a subscription",
                "A subscription can be cancelled at any time. Cancellation takes effect at the end of the current billing period.",
                "2026-12-01",
            ),
        ]
    }

    #[test]
    fn tokenize_lowercases_and_splits_on_punctuation() {
        assert_eq!(
            tokenize("Refund Policy! (30 days)"),
            vec!["refund", "policy", "30", "days"]
        );
        assert_eq!(tokenize("Settings → Billing"), vec!["settings", "billing"]);
        assert_eq!(tokenize(""), Vec::<String>::new());
    }

    #[test]
    fn term_frequency_counts_whole_words_only() {
        let tokens = tokenize("refund refunded refunds refund");
        assert_eq!(term_frequency("refund", &tokens), 2);
        assert_eq!(term_frequency("refunded", &tokens), 1);
        assert_eq!(term_frequency("missing", &tokens), 0);
    }

    #[test]
    fn days_between_counts_calendar_days() {
        assert_eq!(days_between("2026-11-28", "2026-12-03"), 5);
        assert_eq!(days_between("2026-12-02", "2026-12-03"), 1);
        assert_eq!(days_between("2026-12-03", "2026-12-03"), 0);
        assert_eq!(days_between("2026-11-27", "2026-12-03"), 6);
        assert_eq!(days_between("not-a-date", "2026-12-03"), 0);
    }

    #[test]
    fn recency_decays_linearly_and_floors_at_zero() {
        // Updated on the reference date: full credit.
        assert_eq!(recency_score("2026-12-03"), RECENCY_WEIGHT);
        // One day old: 2 * (1 - 1/30).
        assert!((recency_score("2026-12-02") - 2.0 * 29.0 / 30.0).abs() < 1e-9);
        // 30+ days old: nothing.
        assert_eq!(recency_score("2026-11-01"), 0.0);
        // After the reference date: full credit, not more.
        assert_eq!(recency_score("2026-12-10"), RECENCY_WEIGHT);
    }

    #[test]
    fn title_terms_outweigh_body_terms() {
        let articles = kb();
        let ranked = rank_articles(&articles, "refund");
        assert_eq!(ranked[0].article.id, "KB-1");
        // "refund" is in KB-1's title (3.0) and twice in its body.
        assert!(ranked[0].text_score >= TITLE_BOOST + 2.0);
        assert_eq!(ranked[0].matched_terms, vec!["refund"]);
    }

    #[test]
    fn tracking_query_ranks_the_tracking_article_first() {
        let articles = kb();
        let ranked = rank_articles(&articles, "where is my tracking number");
        assert_eq!(ranked[0].article.id, "KB-2");
    }

    #[test]
    fn subscription_query_ranks_the_cancellation_article_first() {
        let articles = kb();
        let ranked = rank_articles(&articles, "cancel my subscription");
        assert_eq!(ranked[0].article.id, "KB-3");
    }

    #[test]
    fn unknown_query_ranks_by_recency_only() {
        let articles = kb();
        let ranked = rank_articles(&articles, "weather forecast");
        assert_eq!(ranked[0].article.id, "KB-2"); // updated 2026-12-02
        assert_eq!(ranked[1].article.id, "KB-3"); // updated 2026-12-01
        assert_eq!(ranked[2].article.id, "KB-1"); // updated 2026-11-28
        for entry in &ranked {
            assert_eq!(entry.text_score, 0.0);
        }
    }

    #[test]
    fn empty_query_lists_freshest_first() {
        let articles = kb();
        let ranked = rank_articles(&articles, "");
        assert_eq!(ranked[0].article.id, "KB-2");
        assert_eq!(ranked[2].article.id, "KB-1");
    }

    #[test]
    fn repeated_query_terms_count_each_occurrence() {
        let articles = kb();
        let ranked = rank_articles(&articles, "refund refund");
        let single = rank_articles(&articles, "refund");
        assert!(ranked[0].text_score > single[0].text_score);
    }

    #[test]
    fn ranking_is_case_insensitive() {
        let articles = kb();
        let lower = rank_articles(&articles, "refund policy");
        let upper = rank_articles(&articles, "REFUND POLICY");
        assert_eq!(lower[0].article.id, upper[0].article.id);
        assert!((lower[0].score - upper[0].score).abs() < 1e-9);
    }

    #[test]
    fn ties_break_by_article_id() {
        let articles = vec![
            article("KB-9", "Same title", "same body", "2026-12-03"),
            article("KB-8", "Same title", "same body", "2026-12-03"),
        ];
        let ranked = rank_articles(&articles, "same");
        assert_eq!(ranked[0].article.id, "KB-8");
        assert_eq!(ranked[1].article.id, "KB-9");
    }
}
