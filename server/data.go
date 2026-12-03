// Data model for the Vexia API server.
//
// Every type mirrors the TypeScript workspace's own model, so the
// JSON the server returns is the same data the web app shows:
//
//   - TurnRecord: one row of the 30-turn analytics sample
//     (src/agent/analytics.ts, SEED_TURN_RECORDS).
//   - Article: one knowledge-base article (src/agent/demo.ts).
//   - Playbook / PlaybookVersion: a seeded playbook with its version
//     history (src/data/store.ts, SEED_PLAYBOOKS).
//   - Conversation: a seeded conversation (src/data/store.ts).
//   - Customer / Order: the demo customers and orders behind the
//     transcripts (src/agent/demo.ts).
//   - ChatMessage / AgentTurn / TraceStep: a recorded transcript turn
//     (src/data/history.ts, SEED_TRANSCRIPTS).
//
// Field names use camelCase JSON tags to match the TypeScript
// objects exactly, so a client written against the web app's data
// can read the API without renaming anything.
package main

import "fmt"

// SampleStart and SampleEnd bound the 30-turn demo sample.
const (
	SampleStart = "2026-11-27"
	SampleEnd   = "2026-12-03"
)

// WorkerOrder is the order the analytics page lists the workers in.
var WorkerOrder = []string{"refund", "tracking", "subscription", "escalation", "fallback"}

// WorkerLabels is the human-readable label for each worker.
var WorkerLabels = map[string]string{
	"refund":       "Refund",
	"tracking":     "Order tracking",
	"subscription": "Subscription",
	"escalation":   "Escalation",
	"fallback":     "General",
}

// isWorker reports whether name is one of the five known workers.
func isWorker(name string) bool {
	for _, w := range WorkerOrder {
		if w == name {
			return true
		}
	}
	return false
}

// WorkerLabel returns the display label for a worker, or "Unknown".
func WorkerLabel(worker string) string {
	if label, ok := WorkerLabels[worker]; ok {
		return label
	}
	return "Unknown"
}

// TurnRecord is one agent turn from the analytics sample: one
// customer message and the agent's handling of it, reduced to the
// facts the metrics need.
type TurnRecord struct {
	// turn-1 .. turn-30, in the order the sample lists them.
	ID string `json:"id"`
	// The conversation this turn belongs to (CONV-271 ..).
	ConversationID string `json:"conversationId"`
	// ISO date (YYYY-MM-DD) the turn happened.
	Date string `json:"date"`
	// Chat or Voice.
	Channel string `json:"channel"`
	// Which worker handled the turn.
	Worker string `json:"worker"`
	// True when the answer was backed by citations.
	Grounded bool `json:"grounded"`
	// True when the turn was handed to a human.
	Escalated bool `json:"escalated"`
	// True when the turn ended resolved (by the agent, or by a human
	// after a handoff).
	Resolved bool `json:"resolved"`
	// Milliseconds to the agent's first reply.
	FirstReplyMs int `json:"firstReplyMs"`
}

// Article is a knowledge-base article the agent may cite. The
// grounding rule is that every factual claim must come from one of
// these records (or an order / customer record); a question with no
// grounding is refused, never answered from invented facts.
type Article struct {
	// KB-1, KB-2, or KB-3.
	ID string `json:"id"`
	Title string `json:"title"`
	Body string `json:"body"`
	// ISO date (YYYY-MM-DD) the article was last revised. The
	// ranker uses this for its recency term.
	UpdatedAt string `json:"updatedAt"`
}

// TraceStep is one step of a recorded agent trace: understanding the
// intent, the supervisor delegating to a worker, retrieving a
// policy, calling a tool, a guardrail decision, drafting the answer,
// or handing off to a human.
type TraceStep struct {
	// intent, supervisor, retrieve, tool, guardrail, answer, handoff.
	Kind string `json:"kind"`
	Label string `json:"label"`
	Detail string `json:"detail"`
}

// Citation is a source the agent cited for an answer.
type Citation struct {
	// KB-1 for an article, ORD-1042 for an order, ...
	ID string `json:"id"`
	// article, order, customer, or policy.
	Kind string `json:"kind"`
	Title string `json:"title"`
}

// ToolCall is one tool call the agent made during a turn.
type ToolCall struct {
	// lookupOrder, lookupCustomer, getPolicy, draftReply, escalate.
	Tool string `json:"tool"`
	Args map[string]string `json:"args"`
	// Human-readable summary of what the tool returned.
	Result string `json:"result"`
}

// GenerativeBlock is a rich block the agent renders inline in the
// conversation. Phase 3 ships one block type: an order card, whose
// actions never execute silently — a refund goes through the human
// approval gate.
type GenerativeBlock struct {
	// Always "order-card" in the seeded data.
	Type string `json:"type"`
	Order Order `json:"order"`
}

// PendingAction is a mutating action the agent prepared but has NOT
// executed. It sits in the approval gate until a human approves,
// rejects, or edits it.
type PendingAction struct {
	ID string `json:"id"`
	// refund or cancel-subscription.
	Kind string `json:"kind"`
	OrderID *string `json:"orderId,omitempty"`
	CustomerID *string `json:"customerId,omitempty"`
	AmountCents *int `json:"amountCents,omitempty"`
	Summary string `json:"summary"`
	Status string `json:"status"`
	CreatedAt string `json:"createdAt"`
}

// AgentTurn is the agent's full answer to one customer message.
type AgentTurn struct {
	// The assistant's reply text.
	Answer string `json:"answer"`
	// True when every factual claim is backed by a citation.
	Grounded bool `json:"grounded"`
	Citations []Citation `json:"citations"`
	Trace []TraceStep `json:"trace"`
	Tools []ToolCall `json:"tools"`
	// Why the agent answered this way — shown as "Why this answer".
	Explanation string `json:"explanation"`
	// True when the agent hands the conversation to a human.
	Escalated bool `json:"escalated"`
	// The specialised worker that handled this turn.
	Worker string `json:"worker"`
	// Generative UI rendered inline with the answer, if any.
	Generative *GenerativeBlock `json:"generative,omitempty"`
	// True when the turn prepared a mutating action.
	RequiresApproval *bool `json:"requiresApproval,omitempty"`
	// The action waiting in the approval gate, if any.
	PendingAction *PendingAction `json:"pendingAction,omitempty"`
}

// ChatMessage is one message in a recorded conversation transcript.
type ChatMessage struct {
	ID string `json:"id"`
	// user or agent.
	Role string `json:"role"`
	Text string `json:"text"`
	// Present on agent messages: the turn that produced the reply.
	Turn *AgentTurn `json:"turn,omitempty"`
}

// Customer is a demo customer.
type Customer struct {
	ID string `json:"id"`
	Name string `json:"name"`
	Email string `json:"email"`
	Plan string `json:"plan"`
}

// Order is a demo order.
type Order struct {
	ID string `json:"id"`
	CustomerID string `json:"customerId"`
	Item string `json:"item"`
	AmountCents int `json:"amountCents"`
	// shipped, processing, delivered, or refunded.
	Status string `json:"status"`
	Tracking string `json:"tracking"`
}

// FormatAmount renders a cent amount as $129.00.
func FormatAmount(cents int) string {
	return fmt.Sprintf("$%d.%02d", cents/100, cents%100)
}

// PlaybookVersion is one version of a playbook.
type PlaybookVersion struct {
	Version int `json:"version"`
	Title string `json:"title"`
	Steps []string `json:"steps"`
	// Short human-readable summary of what changed in this version.
	ChangeSummary string `json:"changeSummary"`
	UpdatedAt string `json:"updatedAt"`
}

// Playbook is the plain-language procedure the agent follows.
type Playbook struct {
	ID string `json:"id"`
	Title string `json:"title"`
	// Plain-language steps the agent follows, in order.
	Steps []string `json:"steps"`
	// draft or live.
	Status string `json:"status"`
	// Current version number; every save creates a new version.
	Version int `json:"version"`
	UpdatedAt string `json:"updatedAt"`
	Versions []PlaybookVersion `json:"versions"`
}

// Conversation is a seeded conversation.
type Conversation struct {
	ID string `json:"id"`
	CustomerID string `json:"customerId"`
	Customer string `json:"customer"`
	Topic string `json:"topic"`
	// Resolved by agent or Handed off.
	Status string `json:"status"`
	Channel string `json:"channel"`
	// ISO date (YYYY-MM-DD) the conversation started.
	StartedAt string `json:"startedAt"`
}

// ConversationDetail is one conversation plus its transcript and
// the sample turns that belong to it — the payload of
// GET /api/conversations/:id.
type ConversationDetail struct {
	Conversation
	Messages []ChatMessage `json:"messages"`
	Turns []TurnRecord `json:"turns"`
	// Workers that handled the conversation, in the order they acted.
	Workers []string `json:"workers"`
}

// FormatRate renders a 0-1 rate as a whole-number percentage.
func FormatRate(value float64) string {
	return fmt.Sprintf("%d%%", int(value*100+0.5))
}

// FormatReplyTime renders milliseconds as seconds with one decimal.
func FormatReplyTime(ms float64) string {
	return fmt.Sprintf("%.1fs", ms/1000)
}
