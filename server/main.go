// Package main implements the Vexia API server.
//
// The server exposes the workspace's demo data over HTTP as JSON, so
// other tools — the Rust CLI, the Python harness, or a human with
// curl — can read the same conversations, analytics, playbooks, and
// ranked articles the web app shows, without running the React app.
//
// Endpoints:
//
//	GET /api/health                  liveness probe
//	GET /api/analytics               computed metrics over the 30-turn sample
//	GET /api/analytics?worker=refund per-worker slice of the same metrics
//	GET /api/conversations           the seeded conversations
//	GET /api/conversations/:id       one conversation with its transcript
//	GET /api/playbooks               the seeded playbooks with versions
//	GET /api/articles                knowledge articles, freshest first
//	GET /api/articles?q=refund       the same articles ranked by a query
//	POST /turn                       real-model turn (off until configured; see turn.go)
//	GET /api/actions                 approval queue (needs VEXIA_APPROVER_TOKEN)
//	POST /api/actions/:id/approve    record a human decision (or /reject)
//
// Data model: the server embeds the JSON datasets scripts/seed.py
// generates into server/data/ (go:embed), so the binary is
// self-contained and can never disagree with the Rust CLI or the
// Python harness about the underlying rows. Nothing here is a
// hard-coded percentage: every metric is computed from the turns at
// request time, with the definitions from src/agent/analytics.ts.
//
// Run:
//
//	go run .                 # serves on :8080
//	PORT=8081 go run .       # or any other port
//	go test ./...            # unit + handler tests
package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
)

//go:embed data/turns.json
var turnsJSON []byte

//go:embed data/articles.json
var articlesJSON []byte

//go:embed data/playbooks.json
var playbooksJSON []byte

//go:embed data/conversations.json
var conversationsJSON []byte

//go:embed data/customers.json
var customersJSON []byte

//go:embed data/orders.json
var ordersJSON []byte

//go:embed data/transcripts.json
var transcriptsJSON []byte

// store is the server's in-memory view of the demo data, loaded once
// at startup from the embedded JSON.
type store struct {
	Turns         []TurnRecord             `json:"turns"`
	Articles      []Article                `json:"articles"`
	Playbooks     []Playbook               `json:"playbooks"`
	Conversations []Conversation           `json:"conversations"`
	Customers     []Customer               `json:"customers"`
	Orders        []Order                  `json:"orders"`
	Transcripts   map[string][]ChatMessage `json:"transcripts"`
}

// loadStore parses every embedded dataset and cross-checks the
// result, so a half-regenerated data directory fails startup loudly
// instead of serving a contradictory API.
func loadStore() (*store, error) {
	s := &store{}
	if err := json.Unmarshal(turnsJSON, &s.Turns); err != nil {
		return nil, fmt.Errorf("turns.json: %w", err)
	}
	if err := json.Unmarshal(articlesJSON, &s.Articles); err != nil {
		return nil, fmt.Errorf("articles.json: %w", err)
	}
	if err := json.Unmarshal(playbooksJSON, &s.Playbooks); err != nil {
		return nil, fmt.Errorf("playbooks.json: %w", err)
	}
	if err := json.Unmarshal(conversationsJSON, &s.Conversations); err != nil {
		return nil, fmt.Errorf("conversations.json: %w", err)
	}
	if err := json.Unmarshal(customersJSON, &s.Customers); err != nil {
		return nil, fmt.Errorf("customers.json: %w", err)
	}
	if err := json.Unmarshal(ordersJSON, &s.Orders); err != nil {
		return nil, fmt.Errorf("orders.json: %w", err)
	}
	if err := json.Unmarshal(transcriptsJSON, &s.Transcripts); err != nil {
		return nil, fmt.Errorf("transcripts.json: %w", err)
	}
	if err := s.validate(); err != nil {
		return nil, err
	}
	return s, nil
}

// validate checks the structural invariants the handlers rely on:
// unique turn ids, known workers, transcripts that belong to seeded
// conversations and start with a customer message, and playbook
// versions that match their history.
func (s *store) validate() error {
	if len(s.Turns) == 0 {
		return fmt.Errorf("turns.json contains no turns")
	}
	seen := make(map[string]bool, len(s.Turns))
	for _, t := range s.Turns {
		if seen[t.ID] {
			return fmt.Errorf("duplicate turn id %s", t.ID)
		}
		seen[t.ID] = true
		if !isWorker(t.Worker) {
			return fmt.Errorf("turn %s has unknown worker %q", t.ID, t.Worker)
		}
	}
	if len(s.Articles) == 0 {
		return fmt.Errorf("articles.json contains no articles")
	}
	for _, p := range s.Playbooks {
		if p.Version != len(p.Versions) {
			return fmt.Errorf("playbook %s version %d does not match its %d recorded versions",
				p.ID, p.Version, len(p.Versions))
		}
	}
	convIDs := make(map[string]bool, len(s.Conversations))
	for _, c := range s.Conversations {
		convIDs[c.ID] = true
	}
	for id, messages := range s.Transcripts {
		if !convIDs[id] {
			return fmt.Errorf("transcript for unknown conversation %s", id)
		}
		if len(messages) == 0 || messages[0].Role != "user" {
			return fmt.Errorf("transcript %s does not start with a customer message", id)
		}
		for _, m := range messages {
			if m.Role == "agent" && m.Turn == nil {
				return fmt.Errorf("agent message %s in %s has no turn", m.ID, id)
			}
		}
	}
	return nil
}

// Conversation returns the seeded conversation with this id, if any.
func (s *store) Conversation(id string) (Conversation, bool) {
	for _, c := range s.Conversations {
		if c.ID == id {
			return c, true
		}
	}
	return Conversation{}, false
}

// Transcript returns the recorded transcript for a conversation.
func (s *store) Transcript(id string) ([]ChatMessage, bool) {
	messages, ok := s.Transcripts[id]
	return messages, ok
}

// TurnsForConversation returns the sample turns for one conversation.
func (s *store) TurnsForConversation(id string) []TurnRecord {
	var out []TurnRecord
	for _, t := range s.Turns {
		if t.ConversationID == id {
			out = append(out, t)
		}
	}
	return out
}

func main() {
	s, err := loadStore()
	if err != nil {
		log.Fatalf("vexia-server: cannot load demo data: %v", err)
	}
	if err := loadWorkspaceData(os.Getenv("VEXIA_WORKSPACE_DATA_FILE"), s); err != nil {
		log.Fatalf("vexia-server: cannot load workspace data: %v", err)
	}
	shopifyCfg := loadShopifyConfig()
	shopifyCtx, cancelShopify := context.WithTimeout(context.Background(), 15*time.Second)
	if err := loadShopifyWorkspace(shopifyCtx, shopifyCfg, s); err != nil {
		cancelShopify()
		log.Fatalf("vexia-server: cannot load Shopify workspace: %v", err)
	}
	cancelShopify()
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	cfg := loadTurnConfig()
	if cfg.WorkspacesErr != nil {
		log.Fatalf("vexia-server: invalid workspace credentials: %v", cfg.WorkspacesErr)
	}
	cfg.WorkspaceData, err = loadWorkspaceDataByWorkspace(os.Getenv("VEXIA_WORKSPACES_DATA_FILE"))
	if err != nil {
		log.Fatalf("vexia-server: cannot load workspace data by workspace: %v", err)
	}
	if err := validateWorkspaceConfig(cfg); err != nil {
		log.Fatalf("vexia-server: invalid workspace configuration: %v", err)
	}
	if databaseURL := os.Getenv("DATABASE_URL"); databaseURL != "" {
		records, err := openPostgresTurnStore(databaseURL)
		if err != nil {
			log.Fatalf("vexia-server: cannot open Postgres turn record store: %v", err)
		}
		cfg.Records = records
	} else {
		records, err := openPersistentTurnStore(cfg.DataFile)
		if err != nil {
			log.Fatalf("vexia-server: cannot open turn record store: %v", err)
		}
		if records != nil {
			cfg.Records = records
		}
	}
	cfg.Live = newLiveStore(s)
	if every := shopifyRefreshInterval(shopifyCfg); every > 0 {
		go refreshShopifyLoop(context.Background(), shopifyCfg, s, cfg.Live, every)
		log.Printf("vexia-server: refreshing Shopify data every %s", every)
	}
	if cfg.configured() && cfg.ApproverToken == "" && len(cfg.Workspaces) == 0 {
		log.Printf("vexia-server: VEXIA_APPROVER_TOKEN is not set; the approval API (/api/actions) stays closed")
	}
	mux := newMuxWithTurn(s, cfg)
	addr := ":" + port
	log.Printf("vexia-server: listening on %s (%d turns, %d articles, %d playbooks, %d conversations)",
		addr, len(s.Turns), len(s.Articles), len(s.Playbooks), len(s.Conversations))
	server := &http.Server{
		Addr:              addr,
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = server.Shutdown(shutdownCtx)
	}()
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatalf("vexia-server: %v", err)
	}
}

// newMux wires every route. Kept separate from main so the tests can
// build a mux over a hand-made store without starting a server.
func newMux(s *store) *http.ServeMux {
	return newMuxWithTurn(s, turnConfig{})
}

func newMuxWithTurn(s *store, cfg turnConfig) *http.ServeMux {
	mux := http.NewServeMux()
	mux.Handle("/turn", &turnHandler{
		store:   s,
		cfg:     cfg,
		limiter: newFixedWindowLimiter(cfg.RatePerMin),
		daily:   newDailyLimiter(cfg.DailyLimit),
	})
	mux.Handle("/api/actions", &actionHandler{cfg: cfg, store: cfg.Records})
	mux.Handle("/api/actions/", &actionHandler{cfg: cfg, store: cfg.Records})
	mux.HandleFunc("/api/health", func(w http.ResponseWriter, r *http.Request) {
		handleHealth(s, w, r)
	})
	mux.HandleFunc("/api/analytics", func(w http.ResponseWriter, r *http.Request) {
		handleAnalytics(s, w, r)
	})
	mux.HandleFunc("/api/conversations", func(w http.ResponseWriter, r *http.Request) {
		handleConversations(s, w, r)
	})
	mux.HandleFunc("/api/conversations/", func(w http.ResponseWriter, r *http.Request) {
		handleConversation(s, w, r)
	})
	mux.HandleFunc("/api/playbooks", func(w http.ResponseWriter, r *http.Request) {
		handlePlaybooks(s, w, r)
	})
	mux.HandleFunc("/api/articles", func(w http.ResponseWriter, r *http.Request) {
		handleArticles(s, w, r)
	})
	mux.HandleFunc("/", handleNotFound)
	return mux
}

// writeJSON writes v as JSON with the given status code. Every API
// response goes through here so the shape and content type are
// uniform, including error bodies.
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	_ = enc.Encode(v)
}

// errorResponse is the uniform error body: {"error": "..."}.
func errorResponse(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

// handleHealth is the liveness probe. It reports the loaded dataset
// sizes so a monitor can tell a healthy-but-empty server from a
// healthy-and-loaded one.
func handleHealth(s *store, w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		errorResponse(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status":        "ok",
		"service":       "vexia-server",
		"sampleStart":   SampleStart,
		"sampleEnd":     SampleEnd,
		"turns":         len(s.Turns),
		"articles":      len(s.Articles),
		"playbooks":     len(s.Playbooks),
		"conversations": len(s.Conversations),
	})
}

// handleNotFound answers any unmapped path with a JSON 404 that
// lists the known routes, so a mistyped URL is diagnosable.
func handleNotFound(w http.ResponseWriter, r *http.Request) {
	errorResponse(w, http.StatusNotFound,
		"unknown route (known: /turn, /api/health, /api/analytics, /api/conversations, /api/conversations/:id, /api/playbooks, /api/articles)")
}

// pathID returns the single path segment after prefix, or "" when
// the path has more segments (e.g. /api/conversations/a/b).
func pathID(path, prefix string) string {
	rest := strings.TrimPrefix(path, prefix)
	if rest == "" || strings.Contains(rest, "/") {
		return ""
	}
	return rest
}
