package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

type fakeProvider struct {
	response string
	err      error
}

func (f fakeProvider) Complete(_ context.Context, _ string, _ []chatMessage) (string, error) {
	return f.response, f.err
}

func configuredTurnMux(provider modelProvider) http.Handler {
	return newMuxWithTurn(testStore(), turnConfig{
		Provider:    "openai-compatible",
		APIKey:      "provider-key",
		Model:       "test-model",
		BaseURL:     "https://example.invalid/v1",
		Token:       "operator-token",
		CORSOrigin:  "http://localhost:5173",
		RatePerMin:  30,
		ProviderAPI: provider,
	})
}

func postTurn(t *testing.T, handler http.Handler, token, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/turn", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func TestTurnRequiresConfigurationAndToken(t *testing.T) {
	rec := postTurn(t, newMux(testStore()), "", `{"prompt":"hello"}`)
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("unconfigured status = %d, want 503", rec.Code)
	}
	rec = postTurn(t, configuredTurnMux(fakeProvider{}), "wrong", `{"prompt":"hello"}`)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("wrong token status = %d, want 401", rec.Code)
	}
}

func TestTurnReturnsValidatedModelTurn(t *testing.T) {
	provider := fakeProvider{response: `{"answer":"Your headphones are shipped.","grounded":true,"citations":[{"id":"ORD-1042","kind":"order","title":"Aurora Headphones"}],"trace":[{"kind":"tool","label":"Look up order","detail":"Found ORD-1042."}],"tools":[{"tool":"lookupOrder","args":{"orderId":"ORD-1042"},"result":"Shipped"}],"explanation":"The order record shows shipped.","escalated":false,"worker":"tracking","generative":{"type":"order-card","order":{"id":"ORD-1042","customerId":"wrong","item":"wrong","amountCents":1,"status":"delivered","tracking":"wrong"}}}`}
	rec := postTurn(t, configuredTurnMux(provider), "operator-token", `{"prompt":"I bought headphones, order ORD-1042. Where are they?","model":"ignored"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var turn AgentTurn
	if err := json.NewDecoder(rec.Body).Decode(&turn); err != nil {
		t.Fatal(err)
	}
	if turn.Worker != "tracking" || turn.Generative == nil || turn.Generative.Order.Tracking != "TRK-884120" {
		t.Fatalf("turn was not canonicalized: %+v", turn)
	}
}

func TestTurnPreparesRefundForApproval(t *testing.T) {
	provider := fakeProvider{response: `{"answer":"I prepared the refund for approval.","grounded":true,"citations":[{"id":"KB-1","kind":"article","title":"Refund policy"}],"trace":[{"kind":"guardrail","label":"Approval required","detail":"Refund not executed."}],"tools":[{"tool":"getPolicy","args":{"articleId":"KB-1"},"result":"30 days"}],"explanation":"Policy supports review.","escalated":false,"worker":"refund","pendingAction":{"id":"","kind":"refund","orderId":"ORD-1042","summary":"Refund ORD-1042","status":"approved","createdAt":""}}`}
	rec := postTurn(t, configuredTurnMux(provider), "operator-token", `{"prompt":"Please give my money back for the headphones, order 1042"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var turn AgentTurn
	if err := json.NewDecoder(rec.Body).Decode(&turn); err != nil {
		t.Fatal(err)
	}
	if turn.PendingAction == nil || turn.PendingAction.Status != "pending" ||
		turn.RequiresApproval == nil || !*turn.RequiresApproval {
		t.Fatalf("refund was not held for approval: %+v", turn)
	}
}

func TestTurnRejectsInventedCitationAndProviderFailure(t *testing.T) {
	provider := fakeProvider{response: `{"answer":"Invented.","grounded":true,"citations":[{"id":"ORD-9999","kind":"order","title":"Nope"}],"trace":[],"tools":[],"explanation":"No.","escalated":false,"worker":"fallback"}`}
	rec := postTurn(t, configuredTurnMux(provider), "operator-token", `{"prompt":"hello"}`)
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("invented citation status = %d, want 502", rec.Code)
	}
	rec = postTurn(t, configuredTurnMux(fakeProvider{err: errors.New("down")}), "operator-token", `{"prompt":"hello"}`)
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("provider failure status = %d, want 502", rec.Code)
	}
}

func TestHTTPProviders(t *testing.T) {
	openAIServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/chat/completions" || r.Header.Get("Authorization") != "Bearer provider-key" {
			t.Errorf("unexpected OpenAI-compatible request: %s", r.URL.Path)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"openai-ok"}}]}`))
	}))
	defer openAIServer.Close()
	provider := &httpModelProvider{cfg: turnConfig{Provider: "openai-compatible", APIKey: "provider-key", Model: "m", BaseURL: openAIServer.URL}, client: openAIServer.Client()}
	if got, err := provider.Complete(context.Background(), "system", []chatMessage{{Role: "user", Content: "user"}}); err != nil || got != "openai-ok" {
		t.Fatalf("OpenAI-compatible Complete = %q, %v", got, err)
	}

	anthropicServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/messages" || r.Header.Get("x-api-key") != "provider-key" {
			t.Errorf("unexpected Anthropic request: %s", r.URL.Path)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"content":[{"type":"text","text":"anthropic-ok"}]}`))
	}))
	defer anthropicServer.Close()
	provider = &httpModelProvider{cfg: turnConfig{Provider: "anthropic", APIKey: "provider-key", Model: "m", BaseURL: anthropicServer.URL}, client: anthropicServer.Client()}
	if got, err := provider.Complete(context.Background(), "system", []chatMessage{{Role: "user", Content: "user"}}); err != nil || got != "anthropic-ok" {
		t.Fatalf("Anthropic Complete = %q, %v", got, err)
	}
}

func TestPersistentActionsSurviveReopenAndDecision(t *testing.T) {
	path := t.TempDir() + "/turns.json"
	records, err := openPersistentTurnStore(path)
	if err != nil {
		t.Fatal(err)
	}
	orderID := "ORD-1042"
	amount := 12900
	turn := AgentTurn{
		Answer: "Prepared.", Grounded: true, Citations: []Citation{}, Trace: []TraceStep{}, Tools: []ToolCall{},
		Explanation: "Approval needed.", Worker: "refund",
		PendingAction: &PendingAction{ID: "action-1", Kind: "refund", OrderID: &orderID, AmountCents: &amount, Summary: "Refund", Status: "pending", CreatedAt: "2026-12-06T00:00:00Z"},
	}
	if err := records.append("default", "refund please", turn); err != nil {
		t.Fatal(err)
	}
	reopened, err := openPersistentTurnStore(path)
	if err != nil {
		t.Fatal(err)
	}
	handler := &actionHandler{cfg: turnConfig{Token: "operator-token", ApproverToken: "approver-token"}, store: reopened}
	req := httptest.NewRequest(http.MethodPost, "/api/actions/action-1/approve", nil)
	req.Header.Set("Authorization", "Bearer approver-token")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("approve status = %d, body = %s", rec.Code, rec.Body.String())
	}
	again, err := openPersistentTurnStore(path)
	if err != nil {
		t.Fatal(err)
	}
	actions, err := again.actions("default", "approved")
	if err != nil {
		t.Fatal(err)
	}
	if len(actions) != 1 || actions[0].ID != "action-1" {
		t.Fatalf("approved actions = %+v", actions)
	}
}

func TestApproverTokenIsSeparateFromTurnToken(t *testing.T) {
	records, err := openPersistentTurnStore(t.TempDir() + "/turns.json")
	if err != nil {
		t.Fatal(err)
	}
	handler := &actionHandler{
		cfg:   turnConfig{Token: "browser-token", ApproverToken: "approver-token"},
		store: records,
	}
	for _, tc := range []struct {
		token string
		want  int
	}{
		{"browser-token", http.StatusUnauthorized},
		{"approver-token", http.StatusOK},
	} {
		req := httptest.NewRequest(http.MethodGet, "/api/actions", nil)
		req.Header.Set("Authorization", "Bearer "+tc.token)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != tc.want {
			t.Fatalf("token %q status = %d, want %d", tc.token, rec.Code, tc.want)
		}
	}
}

func TestLoadWorkspaceDataReplacesDemoRecords(t *testing.T) {
	path := t.TempDir() + "/workspace.json"
	data := `{"customers":[{"id":"C-1","name":"Real Customer","email":"real@example.com","plan":"Pro"}],"orders":[{"id":"ORD-9000","customerId":"C-1","item":"Real Item","amountCents":5000,"status":"delivered","tracking":"TRK-9000"}],"articles":[{"id":"KB-REAL","title":"Returns","body":"Return within 14 days.","updatedAt":"2026-12-06"}]}`
	if err := writeTestFile(path, data); err != nil {
		t.Fatal(err)
	}
	s := testStore()
	if err := loadWorkspaceData(path, s); err != nil {
		t.Fatal(err)
	}
	if len(s.Orders) != 1 || s.Orders[0].ID != "ORD-9000" || s.Articles[0].ID != "KB-REAL" {
		t.Fatalf("workspace data not loaded: %+v", s)
	}
	if err := loadWorkspaceData(path+"-missing", s); err == nil {
		t.Fatal("missing workspace file should fail")
	}
}

func writeTestFile(path, data string) error { return os.WriteFile(path, []byte(data), 0o600) }

func TestShopifyWorkspaceMapping(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Shopify-Access-Token") != "shopify-token" {
			t.Errorf("missing Shopify token")
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":{"orders":{"nodes":[{"id":"gid://shopify/Order/1","name":"#1001","displayFulfillmentStatus":"FULFILLED","displayFinancialStatus":"PAID","totalPriceSet":{"shopMoney":{"amount":"49.90"}},"customer":{"id":"gid://shopify/Customer/1","displayName":"Real Customer","defaultEmailAddress":{"emailAddress":"real@example.com"}},"lineItems":{"nodes":[{"title":"Shoes","quantity":1}]},"fulfillments":[{"trackingInfo":[{"number":"TRK-1"}]}]}]},"customers":{"nodes":[]},"shop":{"shopPolicies":[{"id":"gid://shopify/ShopPolicy/1","title":"Refund policy","type":"REFUND_POLICY","body":"30 days.","url":"https://example.myshopify.com/policies/refund-policy"}]}}}`))
	}))
	defer server.Close()
	s := testStore()
	err := loadShopifyWorkspace(context.Background(), shopifyConfig{
		Shop: "example.myshopify.com", AccessToken: "shopify-token",
		APIVersion: "2026-10", BaseURL: server.URL, Client: server.Client(),
	}, s)
	if err != nil {
		t.Fatal(err)
	}
	if len(s.Orders) != 1 || s.Orders[0].ID != "#1001" || s.Orders[0].AmountCents != 4990 || s.Orders[0].Status != "shipped" {
		t.Fatalf("Shopify order mapping failed: %+v", s.Orders)
	}
	if len(s.Articles) != 1 || s.Articles[0].Title != "Refund policy" {
		t.Fatalf("Shopify policy mapping failed: %+v", s.Articles)
	}
}

func TestShopifyGuestOrderKept(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":{"orders":{"nodes":[{"id":"gid://shopify/Order/1","name":"#1001","displayFulfillmentStatus":"UNFULFILLED","displayFinancialStatus":"PAID","totalPriceSet":{"shopMoney":{"amount":"0.0"}},"customer":null,"lineItems":{"nodes":[{"title":"Vexia Test Product","quantity":1}]},"fulfillments":[]}]},"customers":{"nodes":[]},"shop":{"shopPolicies":[{"id":"gid://shopify/ShopPolicy/1","title":"Privacy policy","type":"PRIVACY_POLICY","body":"Privacy.","url":"https://example.myshopify.com/policies/privacy-policy"}]}}}`))
	}))
	defer server.Close()
	s := testStore()
	err := loadShopifyWorkspace(context.Background(), shopifyConfig{
		Shop: "example.myshopify.com", AccessToken: "shopify-token",
		APIVersion: "2026-10", BaseURL: server.URL, Client: server.Client(),
	}, s)
	if err != nil {
		t.Fatal(err)
	}
	if len(s.Orders) != 1 || s.Orders[0].ID != "#1001" || s.Orders[0].CustomerID != "guest-#1001" {
		t.Fatalf("guest Shopify order not kept: %+v", s.Orders)
	}
	if len(s.Customers) != 1 || s.Customers[0].Name != "Guest" {
		t.Fatalf("guest customer missing: %+v", s.Customers)
	}
}

func TestShopifyRefreshTokenRenewsAccess(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if strings.HasSuffix(r.URL.Path, "/admin/oauth/access_token") {
			_, _ = w.Write([]byte(`{"access_token":"fresh-token","expires_in":3600,"refresh_token":"new-refresh","refresh_token_expires_in":7776000}`))
			return
		}
		if r.Header.Get("X-Shopify-Access-Token") != "fresh-token" {
			t.Errorf("workspace fetch used token %q, want fresh-token", r.Header.Get("X-Shopify-Access-Token"))
		}
		_, _ = w.Write([]byte(`{"data":{"orders":{"nodes":[{"id":"gid://shopify/Order/1","name":"#1001","displayFulfillmentStatus":"UNFULFILLED","displayFinancialStatus":"PAID","totalPriceSet":{"shopMoney":{"amount":"0.0"}},"customer":null,"lineItems":{"nodes":[{"title":"Vexia Test Product","quantity":1}]},"fulfillments":[]}]},"customers":{"nodes":[]},"shop":{"shopPolicies":[{"id":"gid://shopify/ShopPolicy/1","title":"Privacy policy","type":"PRIVACY_POLICY","body":"Privacy.","url":"https://example.myshopify.com/policies/privacy-policy"}]}}}`))
	}))
	defer server.Close()
	s := testStore()
	err := loadShopifyWorkspace(context.Background(), shopifyConfig{
		Shop: "example.myshopify.com", APIVersion: "2026-10", BaseURL: server.URL,
		Client: server.Client(), ClientID: "cid", ClientSecret: "csecret", RefreshToken: "old-refresh",
	}, s)
	if err != nil {
		t.Fatal(err)
	}
	if len(s.Orders) != 1 || s.Orders[0].ID != "#1001" {
		t.Fatalf("refreshed Shopify load failed: %+v", s.Orders)
	}
}

func TestPostgresSchemaIsWorkspaceScoped(t *testing.T) {
	for _, want := range []string{"workspace_id TEXT NOT NULL", "turn JSONB NOT NULL", "pendingAction"} {
		if !strings.Contains(postgresSchema, want) {
			t.Fatalf("Postgres schema missing %q", want)
		}
	}
	if _, err := openPostgresTurnStore("://invalid"); err == nil {
		t.Fatal("invalid DATABASE_URL should fail")
	}
}

func TestWorkspaceCredentialsAndRecordIsolation(t *testing.T) {
	cfg := turnConfig{Workspaces: map[string]workspaceCredentials{
		"company-a": {TurnToken: "turn-a", ApproverToken: "approve-a"},
		"company-b": {TurnToken: "turn-b", ApproverToken: "approve-b"},
	}}
	if id, ok := cfg.workspaceForTurnToken("turn-b"); !ok || id != "company-b" {
		t.Fatalf("turn workspace = %q, %v", id, ok)
	}
	if _, ok := cfg.workspaceForApproverToken("turn-a"); ok {
		t.Fatal("turn token must not approve in multi-workspace mode")
	}
	records, err := openPersistentTurnStore(t.TempDir() + "/turns.json")
	if err != nil {
		t.Fatal(err)
	}
	action := PendingAction{ID: "act-a", Kind: "refund", Status: "pending"}
	if err := records.append("company-a", "refund", AgentTurn{PendingAction: &action}); err != nil {
		t.Fatal(err)
	}
	actions, err := records.actions("company-b", "pending")
	if err != nil || len(actions) != 0 {
		t.Fatalf("company-b saw company-a actions: %+v, %v", actions, err)
	}
	if _, found, err := records.decide("company-b", "act-a", "approved"); found || err != nil {
		t.Fatalf("company-b decided company-a action: found=%v err=%v", found, err)
	}
}

func TestWorkspaceCredentialsRejectDuplicateTokens(t *testing.T) {
	t.Setenv("VEXIA_WORKSPACES_JSON", `{"a":{"turnToken":"same","approverToken":"approve-a"},"b":{"turnToken":"same","approverToken":"approve-b"}}`)
	if _, err := loadWorkspaceCredentials(); err == nil {
		t.Fatal("duplicate workspace tokens should fail")
	}
}

func TestWorkspaceDataByWorkspaceIsValidated(t *testing.T) {
	path := t.TempDir() + "/workspaces.json"
	data := `{"company-a":{"customers":[{"id":"C-A","name":"A Customer","email":"a@example.com","plan":"Pro"}],"orders":[{"id":"ORD-A","customerId":"C-A","item":"A Item","amountCents":1000,"status":"delivered","tracking":""}],"articles":[{"id":"KB-A","title":"A Returns","body":"A policy.","updatedAt":"2026-12-06"}]}}`
	if err := writeTestFile(path, data); err != nil {
		t.Fatal(err)
	}
	byWorkspace, err := loadWorkspaceDataByWorkspace(path)
	if err != nil {
		t.Fatal(err)
	}
	scoped := testStore().forWorkspace(byWorkspace["company-a"])
	if len(scoped.Orders) != 1 || scoped.Orders[0].ID != "ORD-A" || scoped.Customers[0].ID != "C-A" {
		t.Fatalf("scoped workspace data wrong: %+v", scoped)
	}
}

func TestValidateWorkspaceConfigRequiresMatchingData(t *testing.T) {
	cfg := turnConfig{
		Workspaces: map[string]workspaceCredentials{
			"company-a": {TurnToken: "turn-a", ApproverToken: "approve-a"},
		},
		WorkspaceData: map[string]workspaceData{},
	}
	if err := validateWorkspaceConfig(cfg); err == nil {
		t.Fatal("workspace without business data should fail startup validation")
	}
	cfg.WorkspaceData["company-a"] = workspaceData{}
	if err := validateWorkspaceConfig(cfg); err != nil {
		t.Fatal(err)
	}
	cfg.WorkspaceData["unknown"] = workspaceData{}
	if err := validateWorkspaceConfig(cfg); err == nil {
		t.Fatal("business data without credentials should fail startup validation")
	}
}

func TestSingleWorkspaceIDScopesApprover(t *testing.T) {
	cfg := turnConfig{Token: "turn", ApproverToken: "approve", WorkspaceID: "company-a"}
	if id, ok := cfg.workspaceForApproverToken("approve"); !ok || id != "company-a" {
		t.Fatalf("approver workspace = %q, %v", id, ok)
	}
}

func TestLoadTurnConfigKeepsGeminiOpenAIPath(t *testing.T) {
	t.Setenv("VEXIA_MODEL_PROVIDER", "openai-compatible")
	t.Setenv("VEXIA_MODEL_API_KEY", "test-key")
	t.Setenv("VEXIA_MODEL_NAME", "gemini-2.5-flash")
	t.Setenv("VEXIA_TURN_TOKEN", "turn-token")
	t.Setenv("VEXIA_MODEL_BASE_URL", "https://generativelanguage.googleapis.com/v1beta/openai")
	if cfg := loadTurnConfig(); cfg.BaseURL != "https://generativelanguage.googleapis.com/v1beta/openai" {
		t.Fatalf("Gemini base URL must not gain /v1, got %q", cfg.BaseURL)
	}
	t.Setenv("VEXIA_MODEL_BASE_URL", "https://agentrouter.org")
	if cfg := loadTurnConfig(); cfg.BaseURL != "https://agentrouter.org/v1" {
		t.Fatalf("bare base URL must gain /v1, got %q", cfg.BaseURL)
	}
}
