//! Conversation trace replay for the Vexia agent CLI.
//!
//! The conversations page replays a recorded transcript with the
//! same trace view the live workspace showed (`src/data/history.ts`
//! and `TraceView`). This module is the terminal twin: `vexia-cli
//! replay CONV-301` prints the conversation — customer messages,
//! agent answers, and every trace step, tool call, citation, and
//! approval decision — in reading order, with the flags a human
//! reviewer looks for:
//!
//! * an **ungrounded** agent turn (an answer with no citations),
//! * a **handoff** (the turn escalated to a human),
//! * a **pending approval** (a mutating action waiting in the gate),
//! * a **refusal** (a guardrail step that blocked an action, e.g.
//!   the second refund of an already-refunded order).
//!
//! The replay also prints a one-line summary per conversation:
//! how many turns it took, which workers acted, whether it ended
//! resolved or handed off, and how many of the agent's answers were
//! grounded.

use crate::dataset::Dataset;
use crate::model::{format_amount, worker_label, ChatMessage, Conversation};

/// What the replay found worth flagging in one agent turn.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TurnFlag {
    /// The answer has no citations.
    Ungrounded,
    /// The turn escalated to a human.
    Handoff,
    /// A mutating action waits in the approval gate.
    PendingApproval,
    /// A guardrail step blocked an action.
    Refusal,
}

impl TurnFlag {
    pub fn label(&self) -> &'static str {
        match self {
            TurnFlag::Ungrounded => "UNGROUNDED",
            TurnFlag::Handoff => "HANDOFF",
            TurnFlag::PendingApproval => "PENDING APPROVAL",
            TurnFlag::Refusal => "REFUSAL",
        }
    }
}

/// The flags for one agent turn, derived from its trace and fields.
pub fn flags_for_turn(turn: &crate::model::AgentTurn) -> Vec<TurnFlag> {
    let mut flags = Vec::new();
    if !turn.grounded {
        flags.push(TurnFlag::Ungrounded);
    }
    if turn.escalated {
        flags.push(TurnFlag::Handoff);
    }
    if turn.requires_approval.unwrap_or(false) || turn.pending_action.is_some() {
        flags.push(TurnFlag::PendingApproval);
    }
    if turn.trace.iter().any(|step| step.kind == "guardrail") {
        flags.push(TurnFlag::Refusal);
    }
    flags
}

/// Summary of a whole replayed conversation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReplaySummary {
    pub messages: usize,
    pub agent_turns: usize,
    /// Workers that acted, in the order they first acted.
    pub workers: Vec<String>,
    pub handoffs: usize,
    pub ungrounded_turns: usize,
    pub pending_approvals: usize,
    pub refusals: usize,
    /// The conversation's recorded status.
    pub status: String,
}

/// Summarize a transcript without printing it.
pub fn summarize_transcript(
    conversation: &Conversation,
    messages: &[ChatMessage],
) -> ReplaySummary {
    let mut workers: Vec<String> = Vec::new();
    let mut handoffs = 0;
    let mut ungrounded = 0;
    let mut pending = 0;
    let mut refusals = 0;
    let mut agent_turns = 0;
    for message in messages {
        if let Some(turn) = &message.turn {
            agent_turns += 1;
            if !workers.contains(&turn.worker) {
                workers.push(turn.worker.clone());
            }
            let flags = flags_for_turn(turn);
            if flags.contains(&TurnFlag::Handoff) {
                handoffs += 1;
            }
            if flags.contains(&TurnFlag::Ungrounded) {
                ungrounded += 1;
            }
            if flags.contains(&TurnFlag::PendingApproval) {
                pending += 1;
            }
            if flags.contains(&TurnFlag::Refusal) {
                refusals += 1;
            }
        }
    }
    ReplaySummary {
        messages: messages.len(),
        agent_turns,
        workers,
        handoffs,
        ungrounded_turns: ungrounded,
        pending_approvals: pending,
        refusals,
        status: conversation.status.clone(),
    }
}

/// Render one trace step as a single indented line.
fn render_step(step: &crate::model::TraceStep) -> String {
    format!("      [{}] {} — {}", step.kind, step.label, step.detail)
}

/// Render a full replay as text.
pub fn render_replay(
    dataset: &Dataset,
    conversation: &Conversation,
    messages: &[ChatMessage],
) -> String {
    let summary = summarize_transcript(conversation, messages);
    let mut out = String::new();
    out.push_str(&format!(
        "Replay {} — {} ({}, {}, started {})\n",
        conversation.id,
        conversation.customer,
        conversation.topic,
        conversation.channel,
        conversation.started_at
    ));
    out.push_str(&format!("Status: {}\n", conversation.status));
    out.push('\n');

    for message in messages {
        match message.role.as_str() {
            "user" => {
                out.push_str(&format!("Customer: {}\n", message.text));
            }
            "agent" => {
                out.push_str(&format!("Agent: {}\n", message.text));
                if let Some(turn) = &message.turn {
                    out.push_str(&format!(
                        "  worker: {} ({})  grounded: {}  escalated: {}\n",
                        turn.worker,
                        worker_label(&turn.worker),
                        turn.grounded,
                        turn.escalated
                    ));
                    let flags = flags_for_turn(turn);
                    if !flags.is_empty() {
                        let labels: Vec<&str> =
                            flags.iter().map(|f| f.label()).collect();
                        out.push_str(&format!("  flags: {}\n", labels.join(", ")));
                    }
                    if !turn.citations.is_empty() {
                        out.push_str("  sources:\n");
                        for citation in &turn.citations {
                            out.push_str(&format!(
                                "    - {} [{}] {}\n",
                                citation.id, citation.kind, citation.title
                            ));
                        }
                    }
                    if !turn.trace.is_empty() {
                        out.push_str("  trace:\n");
                        for step in &turn.trace {
                            out.push_str(&render_step(step));
                            out.push('\n');
                        }
                    }
                    if !turn.tools.is_empty() {
                        out.push_str("  tools:\n");
                        for tool in &turn.tools {
                            out.push_str(&format!(
                                "    - {} {} => {}\n",
                                tool.tool,
                                tool.args,
                                tool.result
                            ));
                        }
                    }
                    if let Some(block) = &turn.generative {
                        // The card's order is also in the store: show
                        // the customer it belongs to, from the order
                        // record rather than the embedded copy.
                        let owner = dataset
                            .order(&block.order.id)
                            .and_then(|o| dataset.customer(&o.customer_id))
                            .map(|c| c.name.as_str())
                            .unwrap_or("unknown customer");
                        out.push_str(&format!(
                            "  [order card] {} — {} — {} — {} — {}\n",
                            block.order.id,
                            block.order.item,
                            format_amount(block.order.amount_cents),
                            block.order.status,
                            owner
                        ));
                    }
                    if let Some(action) = &turn.pending_action {
                        out.push_str(&format!(
                            "  [pending action] {} ({}) — {} — status: {}\n",
                            action.id, action.kind, action.summary, action.status
                        ));
                    }
                    out.push_str(&format!("  why: {}\n", turn.explanation));
                }
            }
            other => {
                out.push_str(&format!("{}: {}\n", other, message.text));
            }
        }
        out.push('\n');
    }

    out.push_str("Summary:\n");
    out.push_str(&format!(
        "  {} messages, {} agent turns, workers: {}\n",
        summary.messages,
        summary.agent_turns,
        if summary.workers.is_empty() {
            "none".to_string()
        } else {
            summary
                .workers
                .iter()
                .map(|w| worker_label(w))
                .collect::<Vec<_>>()
                .join(", ")
        }
    ));
    out.push_str(&format!(
        "  handoffs: {}, ungrounded turns: {}, pending approvals: {}, refusals: {}\n",
        summary.handoffs,
        summary.ungrounded_turns,
        summary.pending_approvals,
        summary.refusals
    ));
    out
}

/// Look up a conversation and render its replay, or explain why
/// there is nothing to replay.
pub fn replay_conversation(dataset: &Dataset, conversation_id: &str) -> Result<String, String> {
    let conversation = dataset.conversation(conversation_id).ok_or_else(|| {
        let known: Vec<&str> = dataset
            .conversations
            .iter()
            .map(|c| c.id.as_str())
            .collect();
        format!(
            "unknown conversation \"{}\" (known: {})",
            conversation_id,
            known.join(", ")
        )
    })?;
    let messages = dataset.transcript(conversation_id).ok_or_else(|| {
        format!(
            "conversation {} has no recorded transcript",
            conversation_id
        )
    })?;
    Ok(render_replay(dataset, conversation, messages))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{AgentTurn, ChatMessage, Conversation};

    fn conversation() -> Conversation {
        Conversation {
            id: "CONV-301".to_string(),
            customer_id: "CUS-101".to_string(),
            customer: "Maya Chen".to_string(),
            topic: "Order ORD-1042 tracking".to_string(),
            status: "Resolved by agent".to_string(),
            channel: "Chat".to_string(),
            started_at: "2026-12-02".to_string(),
        }
    }

    fn turn(grounded: bool, escalated: bool, worker: &str) -> AgentTurn {
        AgentTurn {
            answer: "Shipped.".to_string(),
            grounded,
            citations: vec![],
            trace: vec![],
            tools: vec![],
            explanation: "Grounded in the order record.".to_string(),
            escalated,
            worker: worker.to_string(),
            generative: None,
            requires_approval: None,
            pending_action: None,
        }
    }

    fn messages() -> Vec<ChatMessage> {
        vec![
            ChatMessage {
                id: "u1".to_string(),
                role: "user".to_string(),
                text: "Where is my order?".to_string(),
                turn: None,
            },
            ChatMessage {
                id: "a1".to_string(),
                role: "agent".to_string(),
                text: "Shipped.".to_string(),
                turn: Some(turn(true, false, "tracking")),
            },
        ]
    }

    #[test]
    fn grounded_turn_has_no_flags() {
        assert!(flags_for_turn(&turn(true, false, "tracking")).is_empty());
    }

    #[test]
    fn ungrounded_turn_is_flagged() {
        let flags = flags_for_turn(&turn(false, false, "fallback"));
        assert_eq!(flags, vec![TurnFlag::Ungrounded]);
    }

    #[test]
    fn escalated_turn_is_flagged_as_handoff() {
        let flags = flags_for_turn(&turn(true, true, "escalation"));
        assert_eq!(flags, vec![TurnFlag::Handoff]);
    }

    #[test]
    fn guardrail_step_is_flagged_as_refusal() {
        let mut t = turn(true, false, "refund");
        t.trace.push(crate::model::TraceStep {
            kind: "guardrail".to_string(),
            label: "Guardrail: already refunded".to_string(),
            detail: "A second refund is not allowed.".to_string(),
        });
        assert!(flags_for_turn(&t).contains(&TurnFlag::Refusal));
    }

    #[test]
    fn pending_action_is_flagged() {
        let mut t = turn(true, false, "subscription");
        t.requires_approval = Some(true);
        t.pending_action = Some(crate::model::PendingAction {
            id: "act-1".to_string(),
            kind: "cancel-subscription".to_string(),
            order_id: None,
            customer_id: Some("CUS-103".to_string()),
            amount_cents: None,
            summary: "Cancel the Scale plan.".to_string(),
            status: "pending".to_string(),
            created_at: "2026-12-03T10:00:00Z".to_string(),
        });
        let flags = flags_for_turn(&t);
        assert_eq!(flags, vec![TurnFlag::PendingApproval]);
    }

    #[test]
    fn summarize_transcript_counts_workers_in_order() {
        let mut msgs = messages();
        msgs.push(ChatMessage {
            id: "u2".to_string(),
            role: "user".to_string(),
            text: "And refund it.".to_string(),
            turn: None,
        });
        msgs.push(ChatMessage {
            id: "a2".to_string(),
            role: "agent".to_string(),
            text: "Refunded.".to_string(),
            turn: Some(turn(true, false, "refund")),
        });
        let summary = summarize_transcript(&conversation(), &msgs);
        assert_eq!(summary.messages, 4);
        assert_eq!(summary.agent_turns, 2);
        assert_eq!(summary.workers, vec!["tracking", "refund"]);
        assert_eq!(summary.status, "Resolved by agent");
    }

    #[test]
    fn render_replay_includes_messages_trace_and_summary() {
        let dataset = crate::dataset::Dataset {
            turns: vec![],
            articles: vec![],
            playbooks: vec![],
            conversations: vec![conversation()],
            customers: vec![],
            orders: vec![],
            transcripts: std::collections::BTreeMap::new(),
        };
        let text = render_replay(&dataset, &conversation(), &messages());
        assert!(text.contains("Replay CONV-301"));
        assert!(text.contains("Customer: Where is my order?"));
        assert!(text.contains("Agent: Shipped."));
        assert!(text.contains("worker: tracking (Order tracking)"));
        assert!(text.contains("Summary:"));
        assert!(text.contains("2 messages, 1 agent turns"));
    }

    #[test]
    fn replay_conversation_errors_on_unknown_id() {
        let dataset = crate::dataset::Dataset {
            turns: vec![],
            articles: vec![],
            playbooks: vec![],
            conversations: vec![conversation()],
            customers: vec![],
            orders: vec![],
            transcripts: std::collections::BTreeMap::new(),
        };
        let err = replay_conversation(&dataset, "CONV-999").unwrap_err();
        assert!(err.contains("unknown conversation"));
        assert!(err.contains("CONV-301"));
    }
}
