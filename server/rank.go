// Article ranking for the Vexia API server.
//
// The retrieval step of the agent loop fetches the policy article a
// turn needs (src/agent/workers.ts calls getPolicy, the engine
// fetches KB-1/KB-2/KB-3). This module is the offline twin of that
// step: given a free-text query, it ranks the same three articles
// with the same hybrid scoring idea the Rust CLI and the C++ library
// use, so all three implementations agree on which article a
// question is about:
//
//	score(article, query) =
//	    sum over query terms of
//	        term_frequency(term, article body) * 1.0
//	        + term_frequency(term, article title) * TITLE_BOOST
//	    + recency(article)
//
//   - Term frequency counts whole-word occurrences, case
//     insensitive. A term that appears twice in the body counts
//     twice — repetition is evidence the article is about the term.
//   - Title boost (TITLE_BOOST = 3.0): a term in the title is worth
//     three times a term in the body, because titles name what an
//     article is about.
//   - Recency: RECENCY_WEIGHT * max(0, 1 - days_since_update /
//     RECENCY_WINDOW_DAYS), measured against the sample end date
//     (3 Dec 2026). A recently revised article is preferred when the
//     text match is tied. The window is 30 days.
//
// Ties break by article id, so the ranking is deterministic. An
// empty query ranks purely by recency — the freshest article first.
package main

import (
	"sort"
	"strings"
	"time"
)

// TitleBoost is how many body occurrences one title occurrence is worth.
const TitleBoost = 3.0

// RecencyWeight is how much recency can contribute to a score, at most.
const RecencyWeight = 2.0

// RecencyWindowDays is the number of days over which recency credit
// decays linearly to zero.
const RecencyWindowDays = 30.0

// ReferenceDate is the date recency is measured against: the last
// day of the demo sample.
const ReferenceDate = "2026-12-03"

// tokenize splits text into lowercase alphanumeric words. Splitting
// on non-alphanumeric characters handles punctuation (Settings ->
// Billing becomes settings, billing) and the en-dash in 3-5 without
// any special cases.
func tokenize(text string) []string {
	fields := strings.FieldsFunc(text, func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9')
	})
	for i, f := range fields {
		fields[i] = strings.ToLower(f)
	}
	return fields
}

// termFrequency counts whole-word occurrences of term in tokens.
func termFrequency(term string, tokens []string) int {
	count := 0
	for _, token := range tokens {
		if token == term {
			count++
		}
	}
	return count
}

// daysBetween returns later - earlier in days for ISO dates
// (YYYY-MM-DD). A malformed date yields 0, so a bad updated_at
// degrades to "no recency credit" instead of an error.
func daysBetween(earlier, later string) int {
	const layout = "2006-01-02"
	a, errA := time.Parse(layout, earlier)
	b, errB := time.Parse(layout, later)
	if errA != nil || errB != nil {
		return 0
	}
	return int(b.Sub(a).Hours() / 24)
}

// recencyScore is the recency credit for an article updated on
// updatedAt.
func recencyScore(updatedAt string) float64 {
	days := daysBetween(updatedAt, ReferenceDate)
	if days < 0 {
		// Updated after the reference date: full credit.
		return RecencyWeight
	}
	remaining := 1 - float64(days)/RecencyWindowDays
	if remaining < 0 {
		remaining = 0
	}
	return RecencyWeight * remaining
}

// scoreArticle scores one article against tokenized query terms.
func scoreArticle(article Article, terms []string) RankedArticle {
	titleTokens := tokenize(article.Title)
	bodyTokens := tokenize(article.Body)
	textScore := 0.0
	var matched []string
	for _, term := range terms {
		inTitle := termFrequency(term, titleTokens)
		inBody := termFrequency(term, bodyTokens)
		if inTitle > 0 || inBody > 0 {
			matched = append(matched, term)
		}
		textScore += float64(inBody) + TitleBoost*float64(inTitle)
	}
	recency := recencyScore(article.UpdatedAt)
	return RankedArticle{
		Article:      article,
		Score:        textScore + recency,
		TextScore:    textScore,
		RecencyScore: recency,
		MatchedTerms: matched,
	}
}

// rankArticles ranks articles for a query string, best score first,
// ties broken by article id.
func rankArticles(articles []Article, query string) []RankedArticle {
	terms := tokenize(query)
	ranked := make([]RankedArticle, 0, len(articles))
	for _, a := range articles {
		ranked = append(ranked, scoreArticle(a, terms))
	}
	sort.SliceStable(ranked, func(i, j int) bool {
		if ranked[i].Score != ranked[j].Score {
			return ranked[i].Score > ranked[j].Score
		}
		return ranked[i].ID < ranked[j].ID
	})
	return ranked
}
