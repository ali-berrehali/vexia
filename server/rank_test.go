package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestRankTokenize(t *testing.T) {
	got := tokenize("Refund Policy! (30 days)")
	want := []string{"refund", "policy", "30", "days"}
	if len(got) != len(want) {
		t.Fatalf("tokenize = %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("tokenize[%d] = %q, want %q", i, got[i], want[i])
		}
	}
	if got := tokenize(""); len(got) != 0 {
		t.Errorf("tokenize(\"\") = %v, want empty", got)
	}
}

func TestTermFrequencyCountsWholeWords(t *testing.T) {
	tokens := tokenize("refund refunded refunds refund")
	if termFrequency("refund", tokens) != 2 {
		t.Errorf("refund count = %d, want 2", termFrequency("refund", tokens))
	}
	if termFrequency("refunded", tokens) != 1 {
		t.Errorf("refunded count = %d, want 1", termFrequency("refunded", tokens))
	}
}

func TestDaysBetween(t *testing.T) {
	cases := []struct{ a, b string; want int }{
		{"2026-11-28", "2026-12-03", 5},
		{"2026-12-02", "2026-12-03", 1},
		{"2026-12-03", "2026-12-03", 0},
		{"not-a-date", "2026-12-03", 0},
	}
	for _, c := range cases {
		if got := daysBetween(c.a, c.b); got != c.want {
			t.Errorf("daysBetween(%q, %q) = %d, want %d", c.a, c.b, got, c.want)
		}
	}
}

func TestRecencyScore(t *testing.T) {
	if got := recencyScore("2026-12-03"); got != RecencyWeight {
		t.Errorf("recency on reference date = %v, want %v", got, RecencyWeight)
	}
	if got := recencyScore("2026-11-01"); got != 0 {
		t.Errorf("recency 30+ days old = %v, want 0", got)
	}
	if got := recencyScore("2026-12-10"); got != RecencyWeight {
		t.Errorf("recency after reference = %v, want full credit", got)
	}
}

func TestRankRefundQuery(t *testing.T) {
	s := testStore()
	ranked := rankArticles(s.Articles, "refund")
	if ranked[0].ID != "KB-1" {
		t.Fatalf("first for 'refund' = %s, want KB-1", ranked[0].ID)
	}
	if ranked[0].TextScore < TitleBoost+1 {
		t.Errorf("KB-1 text score = %v, want >= title boost + body hit", ranked[0].TextScore)
	}
	if len(ranked[0].MatchedTerms) == 0 || ranked[0].MatchedTerms[0] != "refund" {
		t.Errorf("matched terms = %v, want [refund]", ranked[0].MatchedTerms)
	}
}

func TestRankTrackingQuery(t *testing.T) {
	s := testStore()
	if got := rankArticles(s.Articles, "where is my tracking number")[0].ID; got != "KB-2" {
		t.Errorf("first for tracking query = %s, want KB-2", got)
	}
}

func TestRankSubscriptionQuery(t *testing.T) {
	s := testStore()
	if got := rankArticles(s.Articles, "cancel my subscription")[0].ID; got != "KB-3" {
		t.Errorf("first for subscription query = %s, want KB-3", got)
	}
}

func TestRankUnknownQueryFallsBackToRecency(t *testing.T) {
	s := testStore()
	ranked := rankArticles(s.Articles, "weather forecast")
	if ranked[0].ID != "KB-2" || ranked[1].ID != "KB-3" || ranked[2].ID != "KB-1" {
		t.Errorf("recency order = %s, %s, %s, want KB-2, KB-3, KB-1",
			ranked[0].ID, ranked[1].ID, ranked[2].ID)
	}
	for _, r := range ranked {
		if r.TextScore != 0 {
			t.Errorf("%s text score = %v for unknown query, want 0", r.ID, r.TextScore)
		}
	}
}

func TestRankEmptyQueryListsFreshestFirst(t *testing.T) {
	s := testStore()
	ranked := rankArticles(s.Articles, "")
	if ranked[0].ID != "KB-2" {
		t.Errorf("first with empty query = %s, want KB-2", ranked[0].ID)
	}
}

func TestRankIsCaseInsensitive(t *testing.T) {
	s := testStore()
	lower := rankArticles(s.Articles, "refund policy")
	upper := rankArticles(s.Articles, "REFUND POLICY")
	if lower[0].ID != upper[0].ID || lower[0].Score != upper[0].Score {
		t.Errorf("case changed ranking: %v vs %v", lower[0], upper[0])
	}
}

func TestRankTiesBreakByID(t *testing.T) {
	articles := []Article{
		{ID: "KB-9", Title: "Same title", Body: "same body", UpdatedAt: "2026-12-03"},
		{ID: "KB-8", Title: "Same title", Body: "same body", UpdatedAt: "2026-12-03"},
	}
	ranked := rankArticles(articles, "same")
	if ranked[0].ID != "KB-8" || ranked[1].ID != "KB-9" {
		t.Errorf("tie order = %s, %s, want KB-8, KB-9", ranked[0].ID, ranked[1].ID)
	}
}

func TestStoreValidation(t *testing.T) {
	if err := testStore().validate(); err != nil {
		t.Errorf("valid store failed validation: %v", err)
	}
	bad := testStore()
	bad.Turns = append(bad.Turns, bad.Turns[0])
	if err := bad.validate(); err == nil {
		t.Error("duplicate turn id passed validation")
	}
	bad = testStore()
	bad.Turns[0].Worker = "billing"
	if err := bad.validate(); err == nil {
		t.Error("unknown worker passed validation")
	}
	bad = testStore()
	bad.Playbooks[0].Version = 2
	if err := bad.validate(); err == nil {
		t.Error("playbook version mismatch passed validation")
	}
	bad = testStore()
	bad.Transcripts["CONV-999"] = []ChatMessage{{ID: "x", Role: "user", Text: "hi"}}
	if err := bad.validate(); err == nil {
		t.Error("transcript for unknown conversation passed validation")
	}
	bad = testStore()
	bad.Transcripts["CONV-301"] = []ChatMessage{{ID: "x", Role: "agent", Text: "hi"}}
	if err := bad.validate(); err == nil {
		t.Error("agent message without turn passed validation")
	}
}

func TestStoreLookups(t *testing.T) {
	s := testStore()
	if _, ok := s.Conversation("CONV-301"); !ok {
		t.Error("CONV-301 not found")
	}
	if _, ok := s.Conversation("CONV-999"); ok {
		t.Error("CONV-999 should not be found")
	}
	if got := s.TurnsForConversation("CONV-271"); len(got) != 1 {
		t.Errorf("turns for CONV-271 = %d, want 1", len(got))
	}
	if _, ok := s.Transcript("CONV-301"); !ok {
		t.Error("CONV-301 transcript not found")
	}
}

func TestPathID(t *testing.T) {
	if got := pathID("/api/conversations/CONV-301", "/api/conversations/"); got != "CONV-301" {
		t.Errorf("pathID = %q", got)
	}
	if got := pathID("/api/conversations/a/b", "/api/conversations/"); got != "" {
		t.Errorf("nested pathID = %q, want empty", got)
	}
	if got := pathID("/api/conversations/", "/api/conversations/"); got != "" {
		t.Errorf("empty pathID = %q, want empty", got)
	}
}

func TestParseLimit(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/api/articles", nil)
	if got, err := parseLimit(req, 10); got != 10 || err != nil {
		t.Errorf("default limit = %d, %v", got, err)
	}
	req = httptest.NewRequest(http.MethodGet, "/api/articles?limit=2", nil)
	if got, err := parseLimit(req, 10); got != 2 || err != nil {
		t.Errorf("limit=2 -> %d, %v", got, err)
	}
	req = httptest.NewRequest(http.MethodGet, "/api/articles?limit=many", nil)
	if _, err := parseLimit(req, 10); err == nil {
		t.Error("non-numeric limit passed")
	}
	req = httptest.NewRequest(http.MethodGet, "/api/articles?limit=-1", nil)
	if _, err := parseLimit(req, 10); err == nil {
		t.Error("negative limit passed")
	}
}

func TestScoreArticleRecencyOnlyForEmptyQuery(t *testing.T) {
	s := testStore()
	for _, a := range s.Articles {
		scored := scoreArticle(a, nil)
		if scored.TextScore != 0 || scored.Score != scored.RecencyScore {
			t.Errorf("%s: empty-query score = %v, want recency only (%v)",
				a.ID, scored.Score, scored.RecencyScore)
		}
		if len(scored.MatchedTerms) != 0 {
			t.Errorf("%s: matched terms = %v, want none", a.ID, scored.MatchedTerms)
		}
	}
}
