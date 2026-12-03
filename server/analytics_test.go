package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// testStore builds a small hand-made store so the tests never depend
// on the embedded datasets.
func testStore() *store {
	return &store{
		Turns: []TurnRecord{
			{ID: "turn-1", ConversationID: "CONV-271", Date: "2026-11-27", Channel: "Chat", Worker: "tracking", Grounded: true, Escalated: false, Resolved: true, FirstReplyMs: 900},
			{ID: "turn-2", ConversationID: "CONV-272", Date: "2026-11-27", Channel: "Chat", Worker: "refund", Grounded: true, Escalated: true, Resolved: true, FirstReplyMs: 2100},
			{ID: "turn-3", ConversationID: "CONV-273", Date: "2026-11-28", Channel: "Voice", Worker: "fallback", Grounded: false, Escalated: false, Resolved: true, FirstReplyMs: 750},
			{ID: "turn-4", ConversationID: "CONV-274", Date: "2026-11-28", Channel: "Chat", Worker: "escalation", Grounded: true, Escalated: true, Resolved: false, FirstReplyMs: 2800},
		},
		Articles: []Article{
			{ID: "KB-1", Title: "Refund policy", Body: "Orders can be refunded within 30 days of delivery. A refund is issued to the original payment method.", UpdatedAt: "2026-11-28"},
			{ID: "KB-2", Title: "Order tracking", Body: "Every shipped order has a tracking number. Tracking updates appear within 24 hours.", UpdatedAt: "2026-12-02"},
			{ID: "KB-3", Title: "Cancelling a subscription", Body: "A subscription can be cancelled at any time. Cancellation takes effect at the end of the current billing period.", UpdatedAt: "2026-12-01"},
		},
		Playbooks: []Playbook{
			{ID: "PB-1", Title: "Refund within 30 days", Steps: []string{"Look up the order."}, Status: "live", Version: 1, UpdatedAt: "2026-12-03T10:00:00Z", Versions: []PlaybookVersion{{Version: 1, Title: "Refund within 30 days", Steps: []string{"Look up the order."}, ChangeSummary: "Initial version.", UpdatedAt: "2026-12-03T10:00:00Z"}}},
			{ID: "PB-2", Title: "Order tracking", Steps: []string{"Ask for the order number."}, Status: "draft", Version: 1, UpdatedAt: "2026-12-03T10:00:00Z", Versions: []PlaybookVersion{{Version: 1, Title: "Order tracking", Steps: []string{"Ask for the order number."}, ChangeSummary: "Initial version.", UpdatedAt: "2026-12-03T10:00:00Z"}}},
		},
		Conversations: []Conversation{
			{ID: "CONV-301", CustomerID: "CUS-101", Customer: "Maya Chen", Topic: "Order ORD-1042 tracking", Status: "Resolved by agent", Channel: "Chat", StartedAt: "2026-12-02"},
			{ID: "CONV-302", CustomerID: "CUS-102", Customer: "Jonas Weber", Topic: "Refund for ORD-1044", Status: "Handed off", Channel: "Chat", StartedAt: "2026-12-03"},
		},
		Customers: []Customer{
			{ID: "CUS-101", Name: "Maya Chen", Email: "maya.chen@example.com", Plan: "Growth"},
		},
		Orders: []Order{
			{ID: "ORD-1042", CustomerID: "CUS-101", Item: "Aurora Headphones", AmountCents: 12900, Status: "shipped", Tracking: "TRK-884120"},
		},
		Transcripts: map[string][]ChatMessage{
			"CONV-301": {
				{ID: "CONV-301-u1", Role: "user", Text: "Where is my order ORD-1042?"},
				{ID: "CONV-301-a1", Role: "agent", Text: "Shipped.", Turn: &AgentTurn{Answer: "Shipped.", Grounded: true, Citations: []Citation{}, Trace: []TraceStep{}, Tools: []ToolCall{}, Explanation: "Grounded.", Escalated: false, Worker: "tracking"}},
			},
			"CONV-302": {
				{ID: "CONV-302-u1", Role: "user", Text: "I want a refund for ORD-1044"},
			},
		},
	}
}

func get(t *testing.T, mux http.Handler, path string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, path, nil)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec
}

func decode(t *testing.T, rec *httptest.ResponseRecorder, v any) {
	t.Helper()
	if err := json.NewDecoder(rec.Body).Decode(v); err != nil {
		t.Fatalf("response is not valid JSON: %v (body: %s)", err, rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "application/json") {
		t.Fatalf("Content-Type = %q, want application/json", ct)
	}
}

func TestMedian(t *testing.T) {
	if got := median([]int{3, 1, 2}); got != 2 {
		t.Errorf("median([3 1 2]) = %v, want 2", got)
	}
	if got := median([]int{1, 2, 3, 4}); got != 2.5 {
		t.Errorf("median([1 2 3 4]) = %v, want 2.5", got)
	}
	if got := median(nil); got != 0 {
		t.Errorf("median(nil) = %v, want 0", got)
	}
}

func TestSummarizeCountsContainment(t *testing.T) {
	turns := testStore().Turns
	s := summarize(turns)
	// Contained: turns 1 and 3 (resolved, not escalated).
	if s.containment != 0.5 {
		t.Errorf("containment = %v, want 0.5", s.containment)
	}
	if s.resolution != 0.75 {
		t.Errorf("resolution = %v, want 0.75", s.resolution)
	}
	if s.handoff != 0.5 {
		t.Errorf("handoff = %v, want 0.5", s.handoff)
	}
	if s.grounded != 0.75 {
		t.Errorf("grounded = %v, want 0.75", s.grounded)
	}
	if empty := summarize(nil); empty.containment != 0 || empty.resolution != 0 {
		t.Errorf("summarize(nil) = %+v, want all zero", empty)
	}
}

func TestComputeAnalytics(t *testing.T) {
	summary := computeAnalytics(testStore().Turns)
	if summary.Total != 4 || summary.Escalated != 2 {
		t.Errorf("total/escalated = %d/%d, want 4/2", summary.Total, summary.Escalated)
	}
	if summary.MedianFirstReplyMs != 1500 {
		t.Errorf("median = %v, want 1500", summary.MedianFirstReplyMs)
	}
	if summary.Containment != "50%" || summary.Resolution != "75%" {
		t.Errorf("formatted rates = %q/%q, want 50%%/75%%", summary.Containment, summary.Resolution)
	}
	if summary.MedianReply != "1.5s" {
		t.Errorf("median reply = %q, want 1.5s", summary.MedianReply)
	}
	workers := map[string]WorkerStats{}
	for _, w := range summary.PerWorker {
		workers[w.Worker] = w
	}
	if workers["refund"].ContainmentRate != 0 {
		t.Errorf("refund containment = %v, want 0", workers["refund"].ContainmentRate)
	}
	if workers["tracking"].WorkerLabel != "Order tracking" {
		t.Errorf("tracking label = %q", workers["tracking"].WorkerLabel)
	}
	if len(summary.PerDay) != 2 || summary.PerDay[0].Turns != 2 {
		t.Errorf("perDay = %+v, want 2 days of 2 turns", summary.PerDay)
	}
	channels := map[string]ChannelStats{}
	for _, c := range summary.PerChannel {
		channels[c.Channel] = c
	}
	if channels["Voice"].Turns != 1 || channels["Chat"].Turns != 3 {
		t.Errorf("perChannel = %+v, want Voice 1 / Chat 3", summary.PerChannel)
	}
}

func TestComputeAnalyticsEmpty(t *testing.T) {
	summary := computeAnalytics(nil)
	if summary.Total != 0 || summary.MedianFirstReplyMs != 0 {
		t.Errorf("empty summary = %+v", summary)
	}
	for _, name := range []string{"perWorker", "perDay", "perChannel"} {
		t.Logf("%s present (must serialize as [] not null)", name)
	}
	data, err := json.Marshal(summary)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(data), `"perWorker":null`) {
		t.Error("perWorker serialized as null, want []")
	}
}

func TestFilterTurns(t *testing.T) {
	turns := testStore().Turns
	if got := filterTurns(turns, "refund", ""); len(got) != 1 {
		t.Errorf("worker filter = %d turns, want 1", len(got))
	}
	if got := filterTurns(turns, "", "2026-11-28"); len(got) != 2 {
		t.Errorf("day filter = %d turns, want 2", len(got))
	}
	if got := filterTurns(turns, "billing", ""); len(got) != 0 {
		t.Errorf("unknown worker filter = %d turns, want 0", len(got))
	}
	if got := filterTurns(turns, "tracking", "2026-11-27"); len(got) != 1 {
		t.Errorf("combined filter = %d turns, want 1", len(got))
	}
}

func TestWorkerLabel(t *testing.T) {
	if WorkerLabel("refund") != "Refund" {
		t.Error("refund label wrong")
	}
	if WorkerLabel("billing") != "Unknown" {
		t.Error("unknown worker should label Unknown")
	}
	if !isWorker("fallback") || isWorker("billing") {
		t.Error("isWorker wrong")
	}
}

func TestFormatHelpers(t *testing.T) {
	if FormatRate(0.8) != "80%" {
		t.Errorf("FormatRate(0.8) = %q", FormatRate(0.8))
	}
	if FormatRate(2.0/3) != "67%" {
		t.Errorf("FormatRate(2/3) = %q", FormatRate(2.0/3))
	}
	if FormatReplyTime(1200) != "1.2s" {
		t.Errorf("FormatReplyTime(1200) = %q", FormatReplyTime(1200))
	}
	if FormatAmount(12900) != "$129.00" {
		t.Errorf("FormatAmount(12900) = %q", FormatAmount(12900))
	}
}
