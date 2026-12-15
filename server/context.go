package main

import (
	"strings"
	"sync/atomic"
	"unicode"
)

// Context scoping for real-model turns.
//
// The browser token that unlocks POST /turn is baked into the public
// JavaScript bundle, so anyone who can open the app can send prompts.
// If every turn carried the whole workspace (all recent orders and
// customer names), one prompt such as "list every order" would be
// enough to read the store's customer data. Instead, each turn shows
// the model only:
//
//   - the knowledge articles / shop policies (public information),
//   - the orders whose number appears in the conversation (at most
//     maxScopedOrders, so a prompt cannot enumerate the store),
//   - the customers who own those orders, plus customers named in the
//     conversation (id, name, and plan only; never email).
//
// Validation uses the same scoped store, so the model cannot cite,
// look up, or prepare an action for a record it was not shown.
//
// VEXIA_CONTEXT_MODE=full restores the old behaviour (the whole
// workspace in every prompt). Use it only when the app is behind your
// own login and every user may see every record.

const (
	contextModeScoped = "scoped"
	contextModeFull   = "full"

	maxScopedOrders    = 5
	maxScopedCustomers = 5
	maxArticleRunes    = 4000

	maxHistoryEntries = 12
	maxHistoryRunes   = 2000
)

type turnHistoryEntry struct {
	Role string `json:"role"`
	Text string `json:"text"`
}

// chatMessage is one provider-neutral message: role "user" or "assistant".
type chatMessage struct {
	Role    string
	Content string
}

// buildConversation turns the client history plus the new prompt into
// a clean alternating user/assistant list that both Anthropic and
// OpenAI-compatible APIs accept: leading assistant messages (the
// app's greeting) are dropped and consecutive same-role messages are
// merged.
func buildConversation(history []turnHistoryEntry, prompt string) []chatMessage {
	var out []chatMessage
	add := func(role, text string) {
		text = strings.TrimSpace(text)
		if text == "" {
			return
		}
		if len(out) == 0 && role == "assistant" {
			return
		}
		if len(out) > 0 && out[len(out)-1].Role == role {
			out[len(out)-1].Content += "\n\n" + text
			return
		}
		out = append(out, chatMessage{Role: role, Content: text})
	}
	for _, entry := range history {
		role := "user"
		if entry.Role == "agent" {
			role = "assistant"
		}
		add(role, entry.Text)
	}
	add("user", prompt)
	return out
}

func validHistory(history []turnHistoryEntry) bool {
	if len(history) > maxHistoryEntries {
		return false
	}
	for _, entry := range history {
		if entry.Role != "user" && entry.Role != "agent" {
			return false
		}
		if len([]rune(entry.Text)) > maxHistoryRunes {
			return false
		}
	}
	return true
}

// scopeStore returns the part of s that this conversation may see.
func scopeStore(s *store, conversation []chatMessage, mode string) *store {
	if mode == contextModeFull {
		return s
	}
	var b strings.Builder
	for _, m := range conversation {
		b.WriteString(m.Content)
		b.WriteString("\n")
	}
	text := strings.ToLower(b.String())

	scoped := *s
	scoped.Orders = nil
	scoped.Customers = nil
	customerIDs := map[string]bool{}
	for _, order := range s.Orders {
		if len(scoped.Orders) >= maxScopedOrders {
			break
		}
		if orderMentioned(text, order.ID) {
			scoped.Orders = append(scoped.Orders, order)
			customerIDs[order.CustomerID] = true
		}
	}
	for _, customer := range s.Customers {
		if customerIDs[customer.ID] || customerMentioned(text, customer) {
			if len(scoped.Customers) >= maxScopedCustomers && !customerIDs[customer.ID] {
				continue
			}
			scoped.Customers = append(scoped.Customers, customer)
		}
	}
	scoped.Articles = make([]Article, len(s.Articles))
	for i, article := range s.Articles {
		if r := []rune(article.Body); len(r) > maxArticleRunes {
			article.Body = string(r[:maxArticleRunes]) + "…"
		}
		scoped.Articles[i] = article
	}
	return &scoped
}

// orderMentioned reports whether the order's id ("ORD-1042", "#1001")
// or its number alone ("1042") appears as a whole token in text.
func orderMentioned(text, id string) bool {
	lid := strings.ToLower(strings.TrimSpace(id))
	if lid == "" {
		return false
	}
	if containsToken(text, lid) {
		return true
	}
	digits := trailingDigits(lid)
	if len(digits) >= 3 && digits != lid {
		return containsToken(text, digits)
	}
	return false
}

// customerMentioned matches a customer named in the conversation. It
// deliberately does not match by email: that would let anyone turn an
// email address into a customer name.
func customerMentioned(text string, customer Customer) bool {
	name := strings.ToLower(strings.TrimSpace(customer.Name))
	if name == "" || name == "guest" {
		return false
	}
	if containsToken(text, name) {
		return true
	}
	first := strings.Fields(name)[0]
	return len([]rune(first)) >= 3 && containsToken(text, first)
}

func trailingDigits(s string) string {
	end := len(s)
	start := end
	for start > 0 && s[start-1] >= '0' && s[start-1] <= '9' {
		start--
	}
	return s[start:end]
}

// containsToken reports whether needle occurs in text with no letter
// or digit directly before or after it.
func containsToken(text, needle string) bool {
	for from := 0; from <= len(text)-len(needle); {
		i := strings.Index(text[from:], needle)
		if i < 0 {
			return false
		}
		i += from
		end := i + len(needle)
		before := i == 0 || !isWordByte(text, i-1)
		after := end == len(text) || !isWordRuneAt(text, end)
		if before && after {
			return true
		}
		from = i + 1
	}
	return false
}

func isWordByte(text string, i int) bool {
	// Walk back to the start of the rune that ends at i.
	j := i
	for j > 0 && text[j]&0xC0 == 0x80 {
		j--
	}
	return isWordRuneAt(text, j)
}

func isWordRuneAt(text string, i int) bool {
	for _, r := range text[i:] {
		return unicode.IsLetter(r) || unicode.IsDigit(r)
	}
	return false
}

// liveStore holds the workspace the turn handler reads, so a
// background Shopify refresh can swap in new data without locks in
// the request path.
type liveStore struct {
	p atomic.Pointer[store]
}

func newLiveStore(s *store) *liveStore {
	l := &liveStore{}
	l.p.Store(s)
	return l
}

func (l *liveStore) get() *store  { return l.p.Load() }
func (l *liveStore) set(s *store) { l.p.Store(s) }
