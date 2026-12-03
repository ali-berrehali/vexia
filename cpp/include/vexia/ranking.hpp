// Vexia knowledge-article ranking — public header.
//
// The retrieval step of the agent loop fetches the policy article a
// turn needs (src/agent/workers.ts calls getPolicy, the engine
// fetches KB-1/KB-2/KB-3). This library is the offline twin of that
// step: given a free-text query, it ranks the same articles with
// the same hybrid scoring idea the Rust CLI and the Go server use,
// so all three implementations agree on which article a question is
// about:
//
//   score(article, query) =
//       sum over query terms of
//           term_frequency(term, article body) * 1.0
//           + term_frequency(term, article title) * TITLE_BOOST
//       + recency(article)
//
//   - Term frequency counts whole-word occurrences, case
//     insensitive. A term that appears twice in the body counts
//     twice — repetition is evidence the article is about the term.
//   - Title boost (kTitleBoost = 3.0): a term in the title is worth
//     three times a term in the body, because titles name what an
//     article is about.
//   - Recency: kRecencyWeight * max(0, 1 - days_since_update /
//     kRecencyWindowDays), measured against the sample end date
//     (3 Dec 2026). A recently revised article is preferred when the
//     text match is tied. The window is 30 days.
//
// Ties break by article id, so the ranking is deterministic. An
// empty query ranks purely by recency — the freshest article
// first — which is also how the `vexia-rank` tool lists everything
// when no query is given.
//
// The library is dependency-free C++17: it reads the articles from
// the JSON file scripts/seed.py generates (cpp/data/articles.json)
// with the small parser in this header's companion (see
// load_articles), and it has no I/O of its own besides that.
//
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ali Berrehail

#ifndef VEXIA_RANKING_HPP
#define VEXIA_RANKING_HPP

#include <string>
#include <vector>

namespace vexia {

// ---------------------------------------------------------------------------
// Scoring constants. These must stay in sync with the Rust CLI
// (cli/src/ranking.rs) and the Go server (server/rank.go): the three
// implementations rank the same articles, so a different constant
// here would rank them differently.
// ---------------------------------------------------------------------------

/// A term in the title is worth this many body occurrences.
inline constexpr double kTitleBoost = 3.0;

/// How much recency can contribute to a score, at most.
inline constexpr double kRecencyWeight = 2.0;

/// Days over which recency credit decays linearly to zero.
inline constexpr double kRecencyWindowDays = 30.0;

/// Reference date for recency: the last day of the demo sample.
inline const char* kReferenceDate = "2026-12-03";

// ---------------------------------------------------------------------------
// Data model.
// ---------------------------------------------------------------------------

/// A knowledge-base article the agent may cite.
///
/// Mirrors the TypeScript KnowledgeArticle (src/agent/types.ts) plus
/// the revision date the ranker needs. The agent's grounding rule is
/// that every factual claim must come from one of these records (or
/// an order / customer record); a question with no grounding is
/// refused, never answered from invented facts.
struct Article {
    /// "KB-1", "KB-2", or "KB-3".
    std::string id;
    std::string title;
    std::string body;
    /// ISO date (YYYY-MM-DD) the article was last revised.
    std::string updated_at;
};

/// One article with its score for a query.
struct RankedArticle {
    /// The article itself (a copy: ranking never mutates its input).
    Article article;
    /// The full hybrid score.
    double score = 0.0;
    /// The text-match part of the score (before recency).
    double text_score = 0.0;
    /// The recency part of the score.
    double recency_score = 0.0;
    /// Which query terms matched, in query order.
    std::vector<std::string> matched_terms;
};

// ---------------------------------------------------------------------------
// Tokenization and term frequency.
// ---------------------------------------------------------------------------

/// Split text into lowercase alphanumeric words.
///
/// Splitting on non-alphanumeric characters handles punctuation
/// ("Settings -> Billing" becomes "settings", "billing") and the
/// en-dash in "3–5" without any special cases. Bytes >= 0x80 (the
/// UTF-8 continuation bytes of "→" and "–") are treated as
/// separators, which is correct for this English-only knowledge
/// base: no query term contains them.
std::vector<std::string> tokenize(const std::string& text);

/// Whole-word occurrences of `term` in `tokens`.
std::size_t term_frequency(const std::string& term,
                           const std::vector<std::string>& tokens);

// ---------------------------------------------------------------------------
// Dates and recency.
// ---------------------------------------------------------------------------

/// Days between two ISO dates (YYYY-MM-DD), `later - earlier`.
///
/// A tiny date-to-days conversion (Howard Hinnant's days-from-civil
/// algorithm) — no calendar dependency, and exact for the dates in
/// this dataset. Returns 0 when either date is malformed, so a bad
/// `updated_at` degrades to "no recency credit" instead of an error.
long days_between(const std::string& earlier, const std::string& later);

/// Recency credit for an article updated on `updated_at`.
double recency_score(const std::string& updated_at);

// ---------------------------------------------------------------------------
// Ranking.
// ---------------------------------------------------------------------------

/// Score one article against tokenized query terms.
RankedArticle score_article(const Article& article,
                            const std::vector<std::string>& terms);

/// Rank articles for a query string.
///
/// Articles are returned best score first, ties broken by article
/// id. With an empty query every article scores its recency only,
/// so the list comes out freshest first.
std::vector<RankedArticle> rank_articles(const std::vector<Article>& articles,
                                         const std::string& query);

// ---------------------------------------------------------------------------
// Loading.
// ---------------------------------------------------------------------------

/// Load articles from a JSON file in the shape scripts/seed.py
/// writes: an array of objects with string fields "id", "title",
/// "body", and "updatedAt".
///
/// The parser is intentionally small — it understands JSON objects,
/// arrays, strings (with escapes), numbers, booleans, and null, and
/// ignores anything else — because the file's shape is fixed and
/// the library must stay dependency-free. On failure it returns
/// false and fills `error` with a human-readable reason that names
/// the file.
bool load_articles(const std::string& path, std::vector<Article>& out,
                   std::string& error);

/// Format a ranked list the way the `vexia-rank` tool prints it:
/// one line per article with id, title, score breakdown, matched
/// terms, and the body on the following line.
std::string format_ranked(const std::vector<RankedArticle>& ranked,
                          const std::string& query);

}  // namespace vexia

#endif  // VEXIA_RANKING_HPP
