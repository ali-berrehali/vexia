/* Vexia native guardrail / policy evaluator — public header.
 *
 * The guardrail is the last check before the agent acts. The
 * TypeScript workspace enforces the same rules in three places —
 * the refund worker (src/agent/workers.ts), the approval gate
 * (src/agent/approval.ts), and the workspace settings
 * (src/agent/settings.ts) — and this library is the native twin of
 * those rules, so a turn or an action can be judged offline, in
 * microseconds, with no JavaScript runtime:
 *
 *   - Grounding: an answer whose claims are not backed by citations
 *     is refused. When escalate_on_ungrounded is on, it is handed
 *     to a human instead (reported as NEEDS_APPROVAL with an
 *     escalation reason).
 *   - Refunds: an amount above the auto-approval limit needs a
 *     human. A second refund of an already-refunded order is
 *     refused outright. An invalid amount, or a refund with no
 *     order, is refused.
 *   - Cancellations: when require_approval_for_cancellation is on
 *     (the default), cancelling a subscription needs a human.
 *   - Escalation: handing a conversation to a human is always
 *     allowed — refusing a handoff would trap the customer.
 *
 * Thresholds come from a vexia_settings value, not from constants
 * in this file: the defaults match DEFAULT_SETTINGS in
 * src/agent/settings.ts (refund limit 0 cents, cancellation needs
 * approval, ungrounded turns are refused), and the workspace can
 * raise the refund limit up to $1,000 (100,000 cents) the same way
 * the settings page allows.
 *
 * The library is dependency-free C11. It never reads files and
 * never allocates: every function takes caller-owned buffers, so it
 * is safe to call from a long-running process or an embedded
 * context. The vexia-guard CLI in src/main.c is the thin wrapper
 * that parses JSON and prints the decision.
 *
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 Ali Berrehail
 */

#ifndef VEXIA_GUARDRAIL_H
#define VEXIA_GUARDRAIL_H

#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

/* ---------------------------------------------------------------------------
 * Decisions.
 * --------------------------------------------------------------------------- */

/* What the guardrail says about a turn or an action. */
typedef enum vexia_decision {
    /* The turn may be answered / the action may execute. */
    VEXIA_ALLOW = 0,
    /* A human must approve first (refund over the limit, a
     * cancellation, or an ungrounded answer when escalation is on). */
    VEXIA_NEEDS_APPROVAL = 1,
    /* The turn must not be answered / the action must not execute. */
    VEXIA_REFUSE = 2
} vexia_decision;

/* "ALLOW", "NEEDS_APPROVAL", or "REFUSE". */
const char *vexia_decision_name(vexia_decision decision);

/* ---------------------------------------------------------------------------
 * Settings.
 * --------------------------------------------------------------------------- */

/* The guardrail thresholds, mirroring WorkspaceSettings in
 * src/agent/settings.ts. */
typedef struct vexia_settings {
    /* Refund amounts at or below this (cents) skip the approval
     * gate. 0 = every refund needs approval. Valid range: 0..100000
     * ($1,000), the same cap the settings page enforces. */
    long refund_approval_limit_cents;
    /* When true, cancelling a subscription goes through the approval
     * gate; when false, the agent cancels it directly. */
    int require_approval_for_cancellation;
    /* When true, a question with no grounding is handed to a human
     * instead of ending with a refusal. */
    int escalate_on_ungrounded;
} vexia_settings;

/* The workspace defaults (DEFAULT_SETTINGS): limit 0, cancellation
 * needs approval, ungrounded turns are refused. */
vexia_settings vexia_default_settings(void);

/* Validate settings the way validateSettings() does. Returns 0 when
 * valid; otherwise returns -1 and writes a human-readable reason
 * into err (up to err_len bytes, always NUL-terminated). */
int vexia_validate_settings(const vexia_settings *settings,
                            char *err, size_t err_len);

/* ---------------------------------------------------------------------------
 * Actions and turns.
 * --------------------------------------------------------------------------- */

/* One proposed action or answer, as the guardrail sees it.
 * Only the fields for the action's kind are read; the rest are
 * ignored. Strings are borrowed — the caller keeps them alive for
 * the call. */
typedef struct vexia_action {
    /* "refund", "cancel-subscription", "escalate", or "answer".
     * Anything else is refused as unknown. */
    const char *kind;
    /* Refund: the order to refund (e.g. "ORD-1042"). */
    const char *order_id;
    /* Cancel-subscription: the customer (e.g. "CUS-103"). */
    const char *customer_id;
    /* Refund: the amount in cents. -1 when the caller did not give
     * one. */
    long amount_cents;
    /* Refund: true when the order is already marked refunded. */
    int already_refunded;
    /* Answer: true when every factual claim is backed by a citation. */
    int grounded;
    /* Answer: how many citations the answer carries. */
    size_t citation_count;
    /* Escalate: why the conversation is handed to a human
     * (e.g. "customer request"). May be NULL. */
    const char *reason;
} vexia_action;

/* Evaluate an answer turn: grounded answers are allowed; ungrounded
 * answers are refused, or escalated (NEEDS_APPROVAL) when
 * escalate_on_ungrounded is on. Writes a human-readable reason into
 * reason_out (up to reason_len bytes, always NUL-terminated).
 * Returns the decision. */
vexia_decision vexia_evaluate_answer(const vexia_settings *settings,
                                     const vexia_action *action,
                                     char *reason_out, size_t reason_len);

/* Evaluate a mutating action (refund, cancel-subscription) or a
 * handoff request (escalate). Writes a human-readable reason into
 * reason_out (up to reason_len bytes, always NUL-terminated).
 * Returns the decision. */
vexia_decision vexia_evaluate_action(const vexia_settings *settings,
                                     const vexia_action *action,
                                     char *reason_out, size_t reason_len);

/* Evaluate anything: dispatches on action->kind — "answer" goes to
 * vexia_evaluate_answer, everything else to
 * vexia_evaluate_action. A NULL kind or a NULL action is refused. */
vexia_decision vexia_evaluate(const vexia_settings *settings,
                              const vexia_action *action,
                              char *reason_out, size_t reason_len);

#ifdef __cplusplus
}
#endif

#endif /* VEXIA_GUARDRAIL_H */
