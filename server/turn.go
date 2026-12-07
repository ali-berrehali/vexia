package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

// The /turn endpoint is the real-model mode. The browser sends only a
// short-lived operator token; the provider key stays in this server's
// environment and is never returned to the client.

type modelProvider interface {
	Complete(ctx context.Context, systemPrompt, userPrompt string) (string, error)
}

type turnConfig struct {
	Provider      string
	APIKey        string
	Model         string
	BaseURL       string
	Token         string
	ApproverToken string
	CORSOrigin    string
	RatePerMin    int
	DataFile      string
	Records       turnRecordStore
	WorkspaceID   string
	Workspaces    map[string]workspaceCredentials
	WorkspaceData map[string]workspaceData
	WorkspacesErr error
	HTTPClient    *http.Client
	ProviderAPI   modelProvider
}

func loadTurnConfig() turnConfig {
	cfg := turnConfig{
		Provider:      strings.ToLower(strings.TrimSpace(os.Getenv("VEXIA_MODEL_PROVIDER"))),
		APIKey:        strings.TrimSpace(os.Getenv("VEXIA_MODEL_API_KEY")),
		Model:         strings.TrimSpace(os.Getenv("VEXIA_MODEL_NAME")),
		BaseURL:       strings.TrimRight(strings.TrimSpace(os.Getenv("VEXIA_MODEL_BASE_URL")), "/"),
		Token:         strings.TrimSpace(os.Getenv("VEXIA_TURN_TOKEN")),
		ApproverToken: strings.TrimSpace(os.Getenv("VEXIA_APPROVER_TOKEN")),
		CORSOrigin:    strings.TrimSpace(os.Getenv("VEXIA_CORS_ORIGIN")),
		RatePerMin:    30,
		DataFile:      strings.TrimSpace(os.Getenv("VEXIA_DATA_FILE")),
		WorkspaceID:   strings.TrimSpace(os.Getenv("VEXIA_WORKSPACE_ID")),
	}
	if cfg.CORSOrigin == "" {
		cfg.CORSOrigin = "http://localhost:5173"
	}
	if cfg.BaseURL == "" {
		switch cfg.Provider {
		case "anthropic":
			cfg.BaseURL = "https://api.anthropic.com"
		case "openai-compatible":
			cfg.BaseURL = "https://api.openai.com/v1"
		}
	}
	// OpenAI-compatible chat calls go to <base>/chat/completions, so
	// the base must include /v1 (e.g. https://agentrouter.org/v1).
	// Accept a bare host too: https://agentrouter.org was silently
	// hitting the marketing site and returning HTML.
	// Exception: Gemini's OpenAI-compatible endpoint already ends in
	// /openai (https://generativelanguage.googleapis.com/v1beta/openai)
	// and its chat path is <base>/chat/completions with no /v1 segment.
	if cfg.Provider == "openai-compatible" && cfg.BaseURL != "" && !strings.HasSuffix(cfg.BaseURL, "/v1") && !strings.HasSuffix(cfg.BaseURL, "/openai") {
		cfg.BaseURL += "/v1"
	}
	cfg.Workspaces, cfg.WorkspacesErr = loadWorkspaceCredentials()
	return cfg
}

func (c turnConfig) configured() bool {
	return c.WorkspacesErr == nil && (c.Token != "" || len(c.Workspaces) > 0) && c.APIKey != "" && c.Model != "" &&
		(c.Provider == "anthropic" || c.Provider == "openai-compatible")
}

func (c turnConfig) provider() modelProvider {
	if c.ProviderAPI != nil {
		return c.ProviderAPI
	}
	client := c.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: 15 * time.Second}
	}
	return &httpModelProvider{cfg: c, client: client}
}

type httpModelProvider struct {
	cfg    turnConfig
	client *http.Client
}

func (p *httpModelProvider) Complete(ctx context.Context, systemPrompt, userPrompt string) (string, error) {
	if p.cfg.Provider == "anthropic" {
		return p.completeAnthropic(ctx, systemPrompt, userPrompt)
	}
	return p.completeOpenAICompatible(ctx, systemPrompt, userPrompt)
}

func (p *httpModelProvider) postJSON(ctx context.Context, url string, headers map[string]string, payload any) ([]byte, error) {
	body, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	// AgentRouter allowlists client identities and rejects requests
	// without a recognised User-Agent, even with a valid key.
	if ua := os.Getenv("VEXIA_MODEL_USER_AGENT"); ua != "" {
		req.Header.Set("User-Agent", ua)
	} else {
		req.Header.Set("User-Agent", "claude-cli/1.0.0 (external, cli)")
	}
	for name, value := range headers {
		req.Header.Set(name, value)
	}
	resp, err := p.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("model provider returned status %d", resp.StatusCode)
	}
	return data, nil
}

func (p *httpModelProvider) completeOpenAICompatible(ctx context.Context, systemPrompt, userPrompt string) (string, error) {
	data, err := p.postJSON(ctx, p.cfg.BaseURL+"/chat/completions",
		map[string]string{"Authorization": "Bearer " + p.cfg.APIKey},
		map[string]any{
			"model": p.cfg.Model,
			"messages": []map[string]string{
				{"role": "system", "content": systemPrompt},
				{"role": "user", "content": userPrompt},
			},
			"temperature": 0.2,
			"max_tokens":  1200,
		})
	if err != nil {
		return "", err
	}
	var decoded struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(data, &decoded); err != nil || len(decoded.Choices) == 0 {
		// Include a short prefix of the raw body so a live deployment
		// can be diagnosed from logs (no request data, no secrets).
		preview := string(data)
		if len(preview) > 200 {
			preview = preview[:200]
		}
		return "", fmt.Errorf("model provider returned an unreadable response: %s", preview)
	}
	return decoded.Choices[0].Message.Content, nil
}

func (p *httpModelProvider) completeAnthropic(ctx context.Context, systemPrompt, userPrompt string) (string, error) {
	data, err := p.postJSON(ctx, p.cfg.BaseURL+"/v1/messages",
		map[string]string{
			"x-api-key":         p.cfg.APIKey,
			"anthropic-version": "2023-06-01",
		},
		map[string]any{
			"model":      p.cfg.Model,
			"max_tokens": 1200,
			"system":     systemPrompt,
			"messages": []map[string]string{
				{"role": "user", "content": userPrompt},
			},
		})
	if err != nil {
		return "", err
	}
	var decoded struct {
		Content []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"content"`
	}
	if err := json.Unmarshal(data, &decoded); err != nil {
		return "", errors.New("model provider returned an unreadable response")
	}
	var parts []string
	for _, block := range decoded.Content {
		if block.Type == "text" {
			parts = append(parts, block.Text)
		}
	}
	if len(parts) == 0 {
		return "", errors.New("model provider returned an empty response")
	}
	return strings.Join(parts, "\n"), nil
}

type fixedWindowLimiter struct {
	mu     sync.Mutex
	limit  int
	window time.Time
	counts map[string]int
	now    func() time.Time
}

func newFixedWindowLimiter(limit int) *fixedWindowLimiter {
	if limit <= 0 {
		limit = 30
	}
	return &fixedWindowLimiter{limit: limit, counts: map[string]int{}, now: time.Now}
}

func (l *fixedWindowLimiter) allow(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now().Truncate(time.Minute)
	if !now.Equal(l.window) {
		l.window = now
		l.counts = map[string]int{}
	}
	if l.counts[key] >= l.limit {
		return false
	}
	l.counts[key]++
	return true
}

type turnHandler struct {
	store   *store
	cfg     turnConfig
	limiter *fixedWindowLimiter
}

type turnRequest struct {
	Prompt string `json:"prompt"`
	Model  string `json:"model"`
}

func (h *turnHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h.setCORS(w, r)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method != http.MethodPost {
		errorResponse(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	if !h.cfg.configured() {
		errorResponse(w, http.StatusServiceUnavailable, "real-model mode is not configured")
		return
	}
	token := strings.TrimSpace(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
	workspaceID, ok := h.cfg.workspaceForTurnToken(token)
	if !ok {
		errorResponse(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	if !h.limiter.allow(clientIP(r)) {
		errorResponse(w, http.StatusTooManyRequests, "rate limit exceeded")
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, 16<<10)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	var req turnRequest
	if err := decoder.Decode(&req); err != nil || decoder.Decode(&struct{}{}) != io.EOF {
		errorResponse(w, http.StatusBadRequest, "invalid request body")
		return
	}
	req.Prompt = strings.TrimSpace(req.Prompt)
	if req.Prompt == "" || len([]rune(req.Prompt)) > 4000 {
		errorResponse(w, http.StatusBadRequest, "prompt must contain 1 to 4000 characters")
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	workspaceStore := h.store
	if len(h.cfg.Workspaces) > 0 {
		data, ok := h.cfg.WorkspaceData[workspaceID]
		if !ok {
			errorResponse(w, http.StatusServiceUnavailable, "workspace data is not configured")
			return
		}
		workspaceStore = h.store.forWorkspace(data)
	}
	raw, err := h.cfg.provider().Complete(ctx, turnSystemPrompt(workspaceStore), req.Prompt)
	if err != nil {
		// Log the underlying provider error (no secrets) so a failed
		// live deployment can be diagnosed from the server logs.
		log.Printf("vexia-server: model provider call failed: %v", err)
		errorResponse(w, http.StatusBadGateway, "model provider unavailable")
		return
	}
	turn, err := parseAndValidateModelTurn(workspaceStore, raw)
	if err != nil {
		errorResponse(w, http.StatusBadGateway, "model provider returned an invalid turn")
		return
	}
	if h.cfg.Records != nil {
		if err := h.cfg.Records.append(workspaceID, req.Prompt, turn); err != nil {
			errorResponse(w, http.StatusInternalServerError, "could not save turn record")
			return
		}
	}
	writeJSON(w, http.StatusOK, turn)
}

func (h *turnHandler) setCORS(w http.ResponseWriter, r *http.Request) {
	origin := r.Header.Get("Origin")
	if origin != "" && origin == h.cfg.CORSOrigin {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Vary", "Origin")
		w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
		w.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS")
	}
}

func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil && host != "" {
		return host
	}
	return r.RemoteAddr
}

func turnSystemPrompt(s *store) string {
	type customerView struct {
		ID   string `json:"id"`
		Name string `json:"name"`
		Plan string `json:"plan"`
	}
	customers := make([]customerView, 0, len(s.Customers))
	for _, c := range s.Customers {
		customers = append(customers, customerView{ID: c.ID, Name: c.Name, Plan: c.Plan})
	}
	data, _ := json.Marshal(map[string]any{
		"orders":    s.Orders,
		"customers": customers,
		"articles":  s.Articles,
	})
	return `You are Vexia, a customer-support agent. Understand free text, but answer only from the workspace data below. Never invent orders, customers, policies, tracking, refunds, or cancellations. If the data does not support an answer, say so and offer human escalation.

Refunds and subscription cancellations are never executed by you. When justified, prepare a pendingAction with status "pending" and requiresApproval true. Include a generative order-card only for an order in the data.

Return exactly one JSON object, with no markdown fences or commentary, using this shape:
{"answer":"string","grounded":true,"citations":[{"id":"KB-1","kind":"article","title":"Refund policy"}],"trace":[{"kind":"intent","label":"Understand request","detail":"string"}],"tools":[{"tool":"lookupOrder","args":{"orderId":"ORD-1042"},"result":"string"}],"explanation":"string","escalated":false,"worker":"tracking","generative":{"type":"order-card","order":{"id":"ORD-1042","customerId":"CUS-101","item":"Aurora Headphones","amountCents":12900,"status":"shipped","tracking":"TRK-884120"}},"requiresApproval":false}

Allowed worker values: refund, tracking, subscription, escalation, fallback.
Allowed citation kinds: article, order, customer, policy.
Allowed trace kinds: intent, supervisor, retrieve, tool, guardrail, answer, handoff.
Allowed tools: lookupOrder, lookupCustomer, getPolicy, draftReply, escalate.
Omit generative and pendingAction when they do not apply. For a pending refund use {"id":"","kind":"refund","orderId":"ORD-1043","amountCents":8900,"summary":"string","status":"pending","createdAt":""}. For a pending cancellation use {"id":"","kind":"cancel-subscription","customerId":"CUS-101","summary":"string","status":"pending","createdAt":""}.

Workspace data:
` + string(data)
}

func parseAndValidateModelTurn(s *store, raw string) (AgentTurn, error) {
	start := strings.Index(raw, "{")
	end := strings.LastIndex(raw, "}")
	if start < 0 || end <= start {
		return AgentTurn{}, errors.New("no JSON object")
	}
	var turn AgentTurn
	decoder := json.NewDecoder(strings.NewReader(raw[start : end+1]))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&turn); err != nil || decoder.Decode(&struct{}{}) != io.EOF {
		return AgentTurn{}, errors.New("invalid model JSON")
	}
	if strings.TrimSpace(turn.Answer) == "" || strings.TrimSpace(turn.Explanation) == "" {
		return AgentTurn{}, errors.New("missing answer or explanation")
	}
	if turn.Citations == nil || turn.Trace == nil || turn.Tools == nil {
		return AgentTurn{}, errors.New("missing arrays")
	}
	if turn.Worker == "" {
		turn.Worker = "fallback"
	}
	if !isWorker(turn.Worker) {
		return AgentTurn{}, errors.New("unknown worker")
	}
	for i := range turn.Citations {
		title, ok := canonicalCitationTitle(s, turn.Citations[i])
		if !ok {
			return AgentTurn{}, errors.New("unknown citation")
		}
		turn.Citations[i].Title = title
	}
	for _, step := range turn.Trace {
		if !oneOf(step.Kind, "intent", "supervisor", "retrieve", "tool", "guardrail", "answer", "handoff") ||
			strings.TrimSpace(step.Label) == "" || strings.TrimSpace(step.Detail) == "" {
			return AgentTurn{}, errors.New("invalid trace step")
		}
	}
	for _, tool := range turn.Tools {
		if !oneOf(tool.Tool, "lookupOrder", "lookupCustomer", "getPolicy", "draftReply", "escalate") || tool.Args == nil || !validToolArgs(s, tool) {
			return AgentTurn{}, errors.New("invalid tool call")
		}
	}
	if len(turn.Citations) == 0 {
		turn.Grounded = false
	}
	if turn.Generative != nil {
		if turn.Generative.Type != "order-card" {
			return AgentTurn{}, errors.New("invalid generative block")
		}
		order, ok := findOrder(s, turn.Generative.Order.ID)
		if !ok {
			return AgentTurn{}, errors.New("unknown generative order")
		}
		turn.Generative.Order = order
	}
	if turn.PendingAction != nil {
		if err := validatePendingAction(s, turn.PendingAction); err != nil {
			return AgentTurn{}, err
		}
		requiresApproval := true
		turn.RequiresApproval = &requiresApproval
	}
	return turn, nil
}

func canonicalCitationTitle(s *store, citation Citation) (string, bool) {
	switch citation.Kind {
	case "article", "policy":
		for _, article := range s.Articles {
			if article.ID == citation.ID {
				return article.Title, true
			}
		}
	case "order":
		if order, ok := findOrder(s, citation.ID); ok {
			return order.Item, true
		}
	case "customer":
		for _, customer := range s.Customers {
			if customer.ID == citation.ID {
				return customer.Name, true
			}
		}
	}
	return "", false
}

func validToolArgs(s *store, tool ToolCall) bool {
	switch tool.Tool {
	case "lookupOrder":
		id, ok := tool.Args["orderId"]
		if !ok {
			return false
		}
		_, found := findOrder(s, id)
		return found
	case "lookupCustomer":
		id, ok := tool.Args["customerId"]
		if !ok {
			return false
		}
		for _, customer := range s.Customers {
			if customer.ID == id {
				return true
			}
		}
		return false
	case "getPolicy":
		id, ok := tool.Args["articleId"]
		if !ok {
			return false
		}
		for _, article := range s.Articles {
			if article.ID == id {
				return true
			}
		}
		return false
	default:
		return true
	}
}

func findOrder(s *store, id string) (Order, bool) {
	for _, order := range s.Orders {
		if order.ID == id {
			return order, true
		}
	}
	return Order{}, false
}

func validatePendingAction(s *store, action *PendingAction) error {
	action.Status = "pending"
	if action.ID == "" {
		action.ID = "action-" + randomHex(8)
	}
	if action.CreatedAt == "" {
		action.CreatedAt = time.Now().UTC().Format(time.RFC3339)
	}
	if strings.TrimSpace(action.Summary) == "" {
		return errors.New("pending action missing summary")
	}
	switch action.Kind {
	case "refund":
		if action.OrderID == nil {
			return errors.New("refund missing order")
		}
		order, ok := findOrder(s, *action.OrderID)
		if !ok || order.Status == "refunded" {
			return errors.New("refund order is not refundable")
		}
		if action.AmountCents == nil {
			amount := order.AmountCents
			action.AmountCents = &amount
		}
		if *action.AmountCents <= 0 || *action.AmountCents > order.AmountCents {
			return errors.New("invalid refund amount")
		}
	case "cancel-subscription":
		if action.CustomerID == nil {
			return errors.New("cancellation missing customer")
		}
		found := false
		for _, customer := range s.Customers {
			if customer.ID == *action.CustomerID {
				found = true
				break
			}
		}
		if !found {
			return errors.New("unknown cancellation customer")
		}
	default:
		return errors.New("unknown pending action")
	}
	return nil
}

func oneOf(value string, allowed ...string) bool {
	for _, candidate := range allowed {
		if value == candidate {
			return true
		}
	}
	return false
}

func randomHex(bytesCount int) string {
	buf := make([]byte, bytesCount)
	if _, err := rand.Read(buf); err != nil {
		return fmt.Sprintf("%d", time.Now().UnixNano())
	}
	return hex.EncodeToString(buf)
}
