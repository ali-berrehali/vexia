// Ranking tests for the Vexia C++ library.
//
// An assert-based test runner: each check is a small function, and
// main() runs them all, printing one line per check. Any failure
// aborts with a message naming the check, and the exit code is 1;
// a full pass prints the count and exits 0. Run it with `make test`.
//
// The expectations mirror the Rust CLI (cli/src/ranking.rs) and Go
// server (server/rank_test.go) tests, so the three implementations
// are held to the same behaviour: the same query ranks the same
// article first in every language.
//
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ali Berrehail

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

#include "vexia/ranking.hpp"

namespace {

int g_checks = 0;
int g_failures = 0;

void check(bool condition, const std::string& name) {
    ++g_checks;
    if (condition) {
        std::printf("ok   %s\n", name.c_str());
    } else {
        ++g_failures;
        std::printf("FAIL %s\n", name.c_str());
    }
}

void check_near(double actual, double expected, double tolerance,
                const std::string& name) {
    check(std::fabs(actual - expected) <= tolerance,
          name + " (got " + std::to_string(actual) + ", want " +
              std::to_string(expected) + ")");
}

std::vector<vexia::Article> kb() {
    return {
        {"KB-1", "Refund policy",
         "Orders can be refunded within 30 days of delivery. A refund is "
         "issued to the original payment method and takes 3-5 business days. "
         "A refund cannot be issued twice.",
         "2026-11-28"},
        {"KB-2", "Order tracking",
         "Every shipped order has a tracking number. Tracking updates appear "
         "within 24 hours of the parcel leaving the warehouse.",
         "2026-12-02"},
        {"KB-3", "Cancelling a subscription",
         "A subscription can be cancelled at any time. Cancellation takes "
         "effect at the end of the current billing period.",
         "2026-12-01"},
    };
}

void test_tokenize() {
    const std::vector<std::string> tokens =
        vexia::tokenize("Refund Policy! (30 days)");
    check(tokens.size() == 4 && tokens[0] == "refund" &&
              tokens[1] == "policy" && tokens[2] == "30" &&
              tokens[3] == "days",
          "tokenize lowercases and splits on punctuation");
    check(vexia::tokenize("").empty(), "tokenize of empty text is empty");
    const std::vector<std::string> arrow = vexia::tokenize("Settings \xe2\x86\x92 Billing");
    check(arrow.size() == 2 && arrow[0] == "settings" && arrow[1] == "billing",
          "tokenize splits on the arrow in Settings -> Billing");
}

void test_term_frequency() {
    const std::vector<std::string> tokens =
        vexia::tokenize("refund refunded refunds refund");
    check(vexia::term_frequency("refund", tokens) == 2,
          "term frequency counts whole words only (refund x2)");
    check(vexia::term_frequency("refunded", tokens) == 1,
          "term frequency counts refunded once");
    check(vexia::term_frequency("missing", tokens) == 0,
          "term frequency of an absent term is zero");
}

void test_days_between() {
    check(vexia::days_between("2026-11-28", "2026-12-03") == 5,
          "days between 28 Nov and 3 Dec is 5");
    check(vexia::days_between("2026-12-02", "2026-12-03") == 1,
          "days between 2 Dec and 3 Dec is 1");
    check(vexia::days_between("2026-12-03", "2026-12-03") == 0,
          "days between a date and itself is 0");
    check(vexia::days_between("2026-11-27", "2026-12-03") == 6,
          "days between 27 Nov and 3 Dec is 6");
    check(vexia::days_between("not-a-date", "2026-12-03") == 0,
          "days between with a malformed date is 0");
}

void test_recency() {
    check_near(vexia::recency_score("2026-12-03"), vexia::kRecencyWeight, 1e-9,
               "recency on the reference date is full credit");
    check_near(vexia::recency_score("2026-12-02"), 2.0 * 29.0 / 30.0, 1e-9,
               "recency one day old decays by 1/30");
    check(vexia::recency_score("2026-11-01") == 0.0,
          "recency 30+ days old is zero");
    check(vexia::recency_score("2026-12-10") == vexia::kRecencyWeight,
          "recency after the reference date is full credit");
}

void test_title_boost() {
    const std::vector<vexia::Article> articles = kb();
    const std::vector<vexia::RankedArticle> ranked =
        vexia::rank_articles(articles, "refund");
    check(ranked[0].article.id == "KB-1",
          "refund query ranks the refund article first");
    check(ranked[0].text_score >= vexia::kTitleBoost + 2.0,
          "title term plus two body occurrences scores >= 5");
    check(ranked[0].matched_terms.size() == 1 &&
              ranked[0].matched_terms[0] == "refund",
          "matched terms list the query term");
}

void test_query_ranking() {
    const std::vector<vexia::Article> articles = kb();
    check(vexia::rank_articles(articles, "where is my tracking number")[0]
                  .article.id == "KB-2",
          "tracking query ranks the tracking article first");
    check(vexia::rank_articles(articles, "cancel my subscription")[0]
                  .article.id == "KB-3",
          "subscription query ranks the cancellation article first");
}

void test_unknown_and_empty_queries() {
    const std::vector<vexia::Article> articles = kb();
    const std::vector<vexia::RankedArticle> ranked =
        vexia::rank_articles(articles, "weather forecast");
    check(ranked[0].article.id == "KB-2" &&
              ranked[1].article.id == "KB-3" &&
              ranked[2].article.id == "KB-1",
          "unknown query ranks by recency only (KB-2, KB-3, KB-1)");
    bool all_text_zero = true;
    for (const vexia::RankedArticle& entry : ranked) {
        if (entry.text_score != 0.0) {
            all_text_zero = false;
        }
    }
    check(all_text_zero, "unknown query gives every article text score 0");
    const std::vector<vexia::RankedArticle> empty =
        vexia::rank_articles(articles, "");
    check(empty[0].article.id == "KB-2" && empty[2].article.id == "KB-1",
          "empty query lists freshest first");
}

void test_repeated_terms_and_case() {
    const std::vector<vexia::Article> articles = kb();
    const std::vector<vexia::RankedArticle> doubled =
        vexia::rank_articles(articles, "refund refund");
    const std::vector<vexia::RankedArticle> single =
        vexia::rank_articles(articles, "refund");
    check(doubled[0].text_score > single[0].text_score,
          "repeated query terms count each occurrence");
    const std::vector<vexia::RankedArticle> upper =
        vexia::rank_articles(articles, "REFUND POLICY");
    check(upper[0].article.id == single[0].article.id &&
              std::fabs(upper[0].score - vexia::rank_articles(articles, "refund policy")[0].score) < 1e-9,
          "ranking is case-insensitive");
}

void test_tie_break() {
    const std::vector<vexia::Article> articles = {
        {"KB-9", "Same title", "same body", "2026-12-03"},
        {"KB-8", "Same title", "same body", "2026-12-03"},
    };
    const std::vector<vexia::RankedArticle> ranked =
        vexia::rank_articles(articles, "same");
    check(ranked[0].article.id == "KB-8" && ranked[1].article.id == "KB-9",
          "ties break by article id");
}

void test_load_real_articles() {
    // The test binary runs from cpp/, so the data file is at
    // data/articles.json; the Makefile also supports running from
    // the repository root (cpp/data/articles.json).
    const char* candidates[] = {"data/articles.json",
                                "cpp/data/articles.json"};
    std::vector<vexia::Article> articles;
    std::string error;
    bool loaded = false;
    for (const char* path : candidates) {
        if (vexia::load_articles(path, articles, error)) {
            loaded = true;
            break;
        }
    }
    check(loaded, "loads the real articles file (error: " + error + ")");
    if (!loaded) {
        return;
    }
    check(articles.size() == 3, "real articles file has 3 articles");
    if (articles.size() == 3) {
        check(articles[0].id == "KB-1" && articles[1].id == "KB-2" &&
                  articles[2].id == "KB-3",
              "real articles are KB-1, KB-2, KB-3 in order");
        check(!articles[0].updated_at.empty(),
              "real articles carry updatedAt");
        const std::vector<vexia::RankedArticle> ranked =
            vexia::rank_articles(articles, "refund policy");
        check(ranked[0].article.id == "KB-1",
              "real articles: refund policy ranks KB-1 first");
    }
}

void test_load_errors() {
    std::vector<vexia::Article> articles;
    std::string error;
    check(!vexia::load_articles("no-such-file.json", articles, error),
          "missing file fails to load");
    check(!error.empty(), "missing file reports an error message");
}

void test_format_ranked() {
    const std::vector<vexia::Article> articles = kb();
    const std::vector<vexia::RankedArticle> ranked =
        vexia::rank_articles(articles, "refund");
    const std::string text = vexia::format_ranked(ranked, "refund");
    check(text.find("Articles ranked for \"refund\"") != std::string::npos,
          "format names the query");
    check(text.find("KB-1") != std::string::npos &&
              text.find("Refund policy") != std::string::npos,
          "format includes the top article");
    const std::string empty_text =
        vexia::format_ranked(vexia::rank_articles(articles, ""), "");
    check(empty_text.find("freshest first") != std::string::npos,
          "format for an empty query says freshest first");
}

}  // namespace

int main() {
    test_tokenize();
    test_term_frequency();
    test_days_between();
    test_recency();
    test_title_boost();
    test_query_ranking();
    test_unknown_and_empty_queries();
    test_repeated_terms_and_case();
    test_tie_break();
    test_load_real_articles();
    test_load_errors();
    test_format_ranked();

    std::printf("\n%d checks, %d failures\n", g_checks, g_failures);
    return g_failures == 0 ? 0 : 1;
}
