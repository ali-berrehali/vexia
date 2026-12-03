// HTTP handlers for the Vexia API server.
//
// Every handler reads from the store loaded at startup and answers
// in JSON. List endpoints accept small filters as query parameters
// and always answer 200 with an array (possibly empty) rather than
// an error when a filter matches nothing — a filter is a view, not a
// lookup. Lookups by id answer 404 with {"error": ...} when the id
// is unknown. Non-GET methods answer 405.
package main

import (
	"net/http"
	"strconv"
	"strings"
)

// requireGET rejects non-GET requests with a 405. It reports whether
// the caller may continue.
func requireGET(w http.ResponseWriter, r *http.Request) bool {
	if r.Method != http.MethodGet {
		errorResponse(w, http.StatusMethodNotAllowed, "method not allowed")
		return false
	}
	return true
}

// handleAnalytics serves GET /api/analytics: the computed metrics
// over the 30-turn sample. Optional filters narrow the sample
// before the metrics are computed:
//
//	?worker=refund   only turns handled by that worker
//	?day=2026-12-01  only turns from that day
//	?channel=Voice   only turns from that channel
func handleAnalytics(s *store, w http.ResponseWriter, r *http.Request) {
	if !requireGET(w, r) {
		return
	}
	turns := s.Turns
	if worker := r.URL.Query().Get("worker"); worker != "" {
		if !isWorker(worker) {
			errorResponse(w, http.StatusBadRequest, "unknown worker "+strconv.Quote(worker))
			return
		}
		turns = filterTurns(turns, worker, "")
	}
	if day := r.URL.Query().Get("day"); day != "" {
		turns = filterTurns(turns, "", day)
	}
	if channel := r.URL.Query().Get("channel"); channel != "" {
		if channel != "Chat" && channel != "Voice" {
			errorResponse(w, http.StatusBadRequest, "unknown channel "+strconv.Quote(channel))
			return
		}
		var filtered []TurnRecord
		for _, t := range turns {
			if t.Channel == channel {
				filtered = append(filtered, t)
			}
		}
		turns = filtered
	}
	writeJSON(w, http.StatusOK, computeAnalytics(turns))
}

// handleConversations serves GET /api/conversations: the seeded
// conversations. Optional filters:
//
//	?status=Handed+off   only conversations with that status
//	?channel=Voice        only conversations from that channel
func handleConversations(s *store, w http.ResponseWriter, r *http.Request) {
	if !requireGET(w, r) {
		return
	}
	list := s.Conversations
	if list == nil {
		list = []Conversation{}
	}
	if status := r.URL.Query().Get("status"); status != "" {
		var filtered []Conversation
		for _, c := range list {
			if c.Status == status {
				filtered = append(filtered, c)
			}
		}
		list = filtered
	}
	if channel := r.URL.Query().Get("channel"); channel != "" {
		var filtered []Conversation
		for _, c := range list {
			if c.Channel == channel {
				filtered = append(filtered, c)
			}
		}
		list = filtered
	}
	if list == nil {
		list = []Conversation{}
	}
	writeJSON(w, http.StatusOK, list)
}

// handleConversation serves GET /api/conversations/:id: one
// conversation with its recorded transcript, the sample turns that
// belong to it, and the workers that acted, in order.
func handleConversation(s *store, w http.ResponseWriter, r *http.Request) {
	if !requireGET(w, r) {
		return
	}
	id := pathID(r.URL.Path, "/api/conversations/")
	if id == "" {
		errorResponse(w, http.StatusNotFound, "unknown conversation (expected /api/conversations/:id)")
		return
	}
	conv, ok := s.Conversation(id)
	if !ok {
		errorResponse(w, http.StatusNotFound, "unknown conversation "+strconv.Quote(id))
		return
	}
	messages, _ := s.Transcript(id)
	if messages == nil {
		messages = []ChatMessage{}
	}
	turns := s.TurnsForConversation(id)
	if turns == nil {
		turns = []TurnRecord{}
	}
	var workers []string
	for _, m := range messages {
		if m.Turn == nil {
			continue
		}
		found := false
		for _, worker := range workers {
			if worker == m.Turn.Worker {
				found = true
				break
			}
		}
		if !found {
			workers = append(workers, m.Turn.Worker)
		}
	}
	if workers == nil {
		workers = []string{}
	}
	writeJSON(w, http.StatusOK, ConversationDetail{
		Conversation: conv,
		Messages:     messages,
		Turns:        turns,
		Workers:      workers,
	})
}

// handlePlaybooks serves GET /api/playbooks: the seeded playbooks
// with their version history. Optional filter:
//
//	?status=live   only playbooks with that status
func handlePlaybooks(s *store, w http.ResponseWriter, r *http.Request) {
	if !requireGET(w, r) {
		return
	}
	list := s.Playbooks
	if list == nil {
		list = []Playbook{}
	}
	if status := r.URL.Query().Get("status"); status != "" {
		if status != "live" && status != "draft" {
			errorResponse(w, http.StatusBadRequest, "unknown playbook status "+strconv.Quote(status))
			return
		}
		var filtered []Playbook
		for _, p := range list {
			if p.Status == status {
				filtered = append(filtered, p)
			}
		}
		list = filtered
	}
	if list == nil {
		list = []Playbook{}
	}
	writeJSON(w, http.StatusOK, list)
}

// parseLimit parses the ?limit=N query parameter. It returns the
// requested limit, or defaultLimit when absent, and an error when
// the value is not a non-negative integer.
func parseLimit(r *http.Request, defaultLimit int) (int, error) {
	raw := r.URL.Query().Get("limit")
	if raw == "" {
		return defaultLimit, nil
	}
	limit, err := strconv.Atoi(raw)
	if err != nil || limit < 0 {
		return 0, errInvalidLimit(raw)
	}
	return limit, nil
}

type invalidLimitError struct{ value string }

func (e invalidLimitError) Error() string {
	return "invalid limit " + strconv.Quote(e.value) + " (expected a whole number >= 0)"
}

func errInvalidLimit(value string) error { return invalidLimitError{value: value} }

// handleArticles serves GET /api/articles: the knowledge articles.
//
//	?q=refund   rank by the query (hybrid term-frequency +
//	             title-boost + recency scoring)
//	?limit=2    return at most N articles (default 10)
//
// With no query the articles come out freshest first.
func handleArticles(s *store, w http.ResponseWriter, r *http.Request) {
	if !requireGET(w, r) {
		return
	}
	limit, err := parseLimit(r, 10)
	if err != nil {
		errorResponse(w, http.StatusBadRequest, err.Error())
		return
	}
	query := strings.TrimSpace(r.URL.Query().Get("q"))
	ranked := rankArticles(s.Articles, query)
	if limit < len(ranked) {
		ranked = ranked[:limit]
	}
	if ranked == nil {
		ranked = []RankedArticle{}
	}
	writeJSON(w, http.StatusOK, ranked)
}
