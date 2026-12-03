package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestLoadEmbeddedStore(t *testing.T) {
	s, err := loadStore()
	if err != nil {
		t.Fatalf("loadStore failed: %v", err)
	}
	if len(s.Turns) != 30 {
		t.Errorf("turns = %d, want 30", len(s.Turns))
	}
	if len(s.Articles) != 3 {
		t.Errorf("articles = %d, want 3", len(s.Articles))
	}
	if len(s.Playbooks) != 3 {
		t.Errorf("playbooks = %d, want 3", len(s.Playbooks))
	}
	if len(s.Conversations) != 3 {
		t.Errorf("conversations = %d, want 3", len(s.Conversations))
	}
	if len(s.Transcripts) != 3 {
		t.Errorf("transcripts = %d, want 3", len(s.Transcripts))
	}
	summary := computeAnalytics(s.Turns)
	if summary.ContainmentRate != 0.8 || summary.ResolutionRate != 0.9 ||
		summary.HandoffRate != 0.2 || summary.GroundedRate != 0.9 {
		t.Errorf("embedded metrics = %.2f/%.2f/%.2f/%.2f, want 0.80/0.90/0.20/0.90",
			summary.ContainmentRate, summary.ResolutionRate, summary.HandoffRate, summary.GroundedRate)
	}
	if summary.MedianFirstReplyMs != 1200 {
		t.Errorf("median = %v, want 1200", summary.MedianFirstReplyMs)
	}
}

func TestHealthEndpoint(t *testing.T) {
	mux := newMux(testStore())
	rec := get(t, mux, "/api/health")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	var body map[string]any
	decode(t, rec, &body)
	if body["status"] != "ok" || body["service"] != "vexia-server" {
		t.Errorf("health body = %v", body)
	}
	if body["turns"] != float64(4) {
		t.Errorf("health turns = %v, want 4 (test store)", body["turns"])
	}
}

func TestAnalyticsEndpoint(t *testing.T) {
	mux := newMux(testStore())
	rec := get(t, mux, "/api/analytics")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	var summary AnalyticsSummary
	decode(t, rec, &summary)
	if summary.Total != 4 || summary.ContainmentRate != 0.5 {
		t.Errorf("summary = %+v", summary)
	}
	if len(summary.PerWorker) != 4 {
		t.Errorf("perWorker = %d entries, want 4", len(summary.PerWorker))
	}
}

func TestAnalyticsWorkerFilter(t *testing.T) {
	mux := newMux(testStore())
	rec := get(t, mux, "/api/analytics?worker=refund")
	var summary AnalyticsSummary
	decode(t, rec, &summary)
	if summary.Total != 1 || summary.ContainmentRate != 0 {
		t.Errorf("refund slice = %+v", summary)
	}
}

func TestAnalyticsUnknownWorkerIs400(t *testing.T) {
	mux := newMux(testStore())
	rec := get(t, mux, "/api/analytics?worker=billing")
	if rec.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400", rec.Code)
	}
	var body map[string]string
	decode(t, rec, &body)
	if !strings.Contains(body["error"], "billing") {
		t.Errorf("error = %v, want it to name the worker", body)
	}
}

func TestAnalyticsChannelFilter(t *testing.T) {
	mux := newMux(testStore())
	rec := get(t, mux, "/api/analytics?channel=Voice")
	var summary AnalyticsSummary
	decode(t, rec, &summary)
	if summary.Total != 1 {
		t.Errorf("Voice slice total = %d, want 1", summary.Total)
	}
	rec = get(t, mux, "/api/analytics?channel=CarrierPigeon")
	if rec.Code != http.StatusBadRequest {
		t.Errorf("bad channel status = %d, want 400", rec.Code)
	}
}

func TestConversationsEndpoint(t *testing.T) {
	mux := newMux(testStore())
	rec := get(t, mux, "/api/conversations")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d", rec.Code)
	}
	var list []Conversation
	decode(t, rec, &list)
	if len(list) != 2 || list[0].ID != "CONV-301" {
		t.Errorf("conversations = %+v", list)
	}
	rec = get(t, mux, "/api/conversations?status=Handed+off")
	decode(t, rec, &list)
	if len(list) != 1 || list[0].ID != "CONV-302" {
		t.Errorf("filtered conversations = %+v", list)
	}
	rec = get(t, mux, "/api/conversations?status=Resolved")
	decode(t, rec, &list)
	if len(list) != 0 {
		t.Errorf("unknown status filter = %+v, want empty", list)
	}
}

func TestConversationDetailEndpoint(t *testing.T) {
	mux := newMux(testStore())
	rec := get(t, mux, "/api/conversations/CONV-301")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d", rec.Code)
	}
	var detail ConversationDetail
	decode(t, rec, &detail)
	if detail.ID != "CONV-301" || len(detail.Messages) != 2 {
		t.Errorf("detail = %+v", detail)
	}
	if len(detail.Workers) != 1 || detail.Workers[0] != "tracking" {
		t.Errorf("workers = %v, want [tracking]", detail.Workers)
	}
	if len(detail.Turns) != 0 {
		// CONV-301 has a sample turn dated 2026-12-02 in the real
		// data, but the test store's turns use CONV-27x ids.
		t.Errorf("turns = %+v, want none in the test store", detail.Turns)
	}
}

func TestConversationDetailUnknownIs404(t *testing.T) {
	mux := newMux(testStore())
	rec := get(t, mux, "/api/conversations/CONV-999")
	if rec.Code != http.StatusNotFound {
		t.Errorf("status = %d, want 404", rec.Code)
	}
	var body map[string]string
	decode(t, rec, &body)
	if !strings.Contains(body["error"], "CONV-999") {
		t.Errorf("error = %v", body)
	}
}

func TestPlaybooksEndpoint(t *testing.T) {
	mux := newMux(testStore())
	rec := get(t, mux, "/api/playbooks")
	var list []Playbook
	decode(t, rec, &list)
	if len(list) != 2 || list[0].Versions[0].ChangeSummary != "Initial version." {
		t.Errorf("playbooks = %+v", list)
	}
	rec = get(t, mux, "/api/playbooks?status=draft")
	decode(t, rec, &list)
	if len(list) != 1 || list[0].ID != "PB-2" {
		t.Errorf("draft playbooks = %+v", list)
	}
	rec = get(t, mux, "/api/playbooks?status=archived")
	if rec.Code != http.StatusBadRequest {
		t.Errorf("bad status = %d, want 400", rec.Code)
	}
}

func TestArticlesEndpointNoQuery(t *testing.T) {
	mux := newMux(testStore())
	rec := get(t, mux, "/api/articles")
	var ranked []RankedArticle
	decode(t, rec, &ranked)
	if len(ranked) != 3 || ranked[0].ID != "KB-2" {
		t.Errorf("articles without query = %v, want KB-2 first", ranked)
	}
}

func TestArticlesEndpointWithQueryAndLimit(t *testing.T) {
	mux := newMux(testStore())
	rec := get(t, mux, "/api/articles?q=refund&limit=1")
	var ranked []RankedArticle
	decode(t, rec, &ranked)
	if len(ranked) != 1 || ranked[0].ID != "KB-1" {
		t.Errorf("ranked articles = %+v", ranked)
	}
	rec = get(t, mux, "/api/articles?q=refund&limit=many")
	if rec.Code != http.StatusBadRequest {
		t.Errorf("bad limit status = %d, want 400", rec.Code)
	}
}

func TestMethodNotAllowed(t *testing.T) {
	mux := newMux(testStore())
	req := httptest.NewRequest(http.MethodPost, "/api/analytics", nil)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusMethodNotAllowed {
		t.Errorf("POST status = %d, want 405", rec.Code)
	}
}

func TestUnknownRouteIsJSON404(t *testing.T) {
	mux := newMux(testStore())
	rec := get(t, mux, "/api/nope")
	if rec.Code != http.StatusNotFound {
		t.Errorf("status = %d, want 404", rec.Code)
	}
	var body map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("404 body is not JSON: %v", err)
	}
	if !strings.Contains(body["error"], "/api/analytics") {
		t.Errorf("404 body = %v, want it to list known routes", body)
	}
}

func TestEmbeddedAnalyticsEndpointMatchesExpected(t *testing.T) {
	s, err := loadStore()
	if err != nil {
		t.Fatal(err)
	}
	mux := newMux(s)
	rec := get(t, mux, "/api/analytics")
	var summary AnalyticsSummary
	decode(t, rec, &summary)
	if summary.Total != 30 || summary.Containment != "80%" || summary.Resolution != "90%" ||
		summary.Handoff != "20%" || summary.Grounded != "90%" || summary.MedianReply != "1.2s" {
		t.Errorf("embedded analytics = %+v", summary)
	}
	workers := map[string]WorkerStats{}
	for _, w := range summary.PerWorker {
		workers[w.Worker] = w
	}
	if workers["tracking"].Turns != 10 || workers["refund"].Turns != 8 {
		t.Errorf("worker counts = %+v", workers)
	}
}
