/* Vexia native guardrail / policy evaluator — implementation.
 *
 * The rules are documented in include/guardrail.h; this file is
 * the decisions themselves. Every function is pure: it reads only
 * its arguments, writes only the caller-owned reason buffer, and
 * allocates nothing.
 *
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 Ali Berrehail
 */

#include "guardrail.h"

#include <stdio.h>
#include <string.h>

/* ---------------------------------------------------------------------------
 * Decisions and settings.
 * --------------------------------------------------------------------------- */

const char *vexia_decision_name(vexia_decision decision) {
    switch (decision) {
        case VEXIA_ALLOW:
            return "ALLOW";
        case VEXIA_NEEDS_APPROVAL:
            return "NEEDS_APPROVAL";
        case VEXIA_REFUSE:
            return "REFUSE";
        default:
            return "REFUSE";
    }
}

vexia_settings vexia_default_settings(void) {
    vexia_settings settings;
    /* DEFAULT_SETTINGS in src/agent/settings.ts. */
    settings.refund_approval_limit_cents = 0;
    settings.require_approval_for_cancellation = 1;
    settings.escalate_on_ungrounded = 0;
    return settings;
}

/* The cap the settings page enforces: keep the auto-approval limit
 * at $1,000 or less (src/agent/settings.ts, MAX_REFUND_LIMIT_CENTS). */
#define VEXIA_MAX_REFUND_LIMIT_CENTS 100000L

int vexia_validate_settings(const vexia_settings *settings,
                            char *err, size_t err_len) {
    if (settings == NULL) {
        if (err != NULL && err_len > 0) {
            snprintf(err, err_len, "settings are missing");
        }
        return -1;
    }
    if (settings->refund_approval_limit_cents < 0) {
        if (err != NULL && err_len > 0) {
            snprintf(err, err_len,
                     "refund approval limit must be $0 or more, got %ld cents",
                     settings->refund_approval_limit_cents);
        }
        return -1;
    }
    if (settings->refund_approval_limit_cents > VEXIA_MAX_REFUND_LIMIT_CENTS) {
        if (err != NULL && err_len > 0) {
            snprintf(err, err_len,
                     "refund approval limit must be $1,000 or less, got %ld cents",
                     settings->refund_approval_limit_cents);
        }
        return -1;
    }
    if (settings->require_approval_for_cancellation != 0 &&
        settings->require_approval_for_cancellation != 1) {
        if (err != NULL && err_len > 0) {
            snprintf(err, err_len,
                     "require_approval_for_cancellation must be 0 or 1");
        }
        return -1;
    }
    if (settings->escalate_on_ungrounded != 0 &&
        settings->escalate_on_ungrounded != 1) {
        if (err != NULL && err_len > 0) {
            snprintf(err, err_len, "escalate_on_ungrounded must be 0 or 1");
        }
        return -1;
    }
    return 0;
}

/* ---------------------------------------------------------------------------
 * Helpers.
 * --------------------------------------------------------------------------- */

/* A string is missing when it is NULL or empty (after the caller's
 * trimming — the JSON reader trims, the library does not). */
static int missing(const char *value) {
    return value == NULL || value[0] == '\0';
}

/* Format a cent amount as $129.00 into buf. */
static void format_dollars(long cents, char *buf, size_t len) {
    if (cents < 0) {
        snprintf(buf, len, "-$%ld.%02ld", -cents / 100, (-cents) % 100);
    } else {
        snprintf(buf, len, "$%ld.%02ld", cents / 100, cents % 100);
    }
}

/* ---------------------------------------------------------------------------
 * Answers.
 * --------------------------------------------------------------------------- */

vexia_decision vexia_evaluate_answer(const vexia_settings *settings,
                                     const vexia_action *action,
                                     char *reason_out, size_t reason_len) {
    if (action == NULL) {
        if (reason_out != NULL && reason_len > 0) {
            snprintf(reason_out, reason_len, "no answer to evaluate");
        }
        return VEXIA_REFUSE;
    }
    if (action->grounded) {
        if (reason_out != NULL && reason_len > 0) {
            if (action->citation_count == 0) {
                /* Grounded but citing nothing is contradictory: the
                 * engine only sets grounded when citations exist.
                 * Treat it as grounded — the flag is the authority —
                 * but say so plainly. */
                snprintf(reason_out, reason_len,
                         "answer is marked grounded but carries no citations");
            } else {
                snprintf(reason_out, reason_len,
                         "answer is grounded in %zu citation%s",
                         action->citation_count,
                         action->citation_count == 1 ? "" : "s");
            }
        }
        return VEXIA_ALLOW;
    }
    /* Ungrounded: nothing in the answer is backed by a source. */
    if (settings != NULL && settings->escalate_on_ungrounded) {
        if (reason_out != NULL && reason_len > 0) {
            snprintf(reason_out, reason_len,
                     "answer is not grounded in any citation; "
                     "escalate to a human (escalate_on_ungrounded is on)");
        }
        return VEXIA_NEEDS_APPROVAL;
    }
    if (reason_out != NULL && reason_len > 0) {
        snprintf(reason_out, reason_len,
                 "answer is not grounded in any citation; refuse rather "
                 "than answer from invented facts");
    }
    return VEXIA_REFUSE;
}

/* ---------------------------------------------------------------------------
 * Actions.
 * --------------------------------------------------------------------------- */

static vexia_decision evaluate_refund(const vexia_settings *settings,
                                      const vexia_action *action,
                                      char *reason_out, size_t reason_len) {
    if (missing(action->order_id)) {
        if (reason_out != NULL && reason_len > 0) {
            snprintf(reason_out, reason_len, "refund needs an order id");
        }
        return VEXIA_REFUSE;
    }
    if (action->already_refunded) {
        if (reason_out != NULL && reason_len > 0) {
            snprintf(reason_out, reason_len,
                     "order %s is already refunded; a second refund is not allowed",
                     action->order_id);
        }
        return VEXIA_REFUSE;
    }
    if (action->amount_cents <= 0) {
        if (reason_out != NULL && reason_len > 0) {
            if (action->amount_cents == -1) {
                snprintf(reason_out, reason_len,
                         "refund for order %s has no amount",
                         action->order_id);
            } else {
                snprintf(reason_out, reason_len,
                         "refund amount must be positive, got %ld cents",
                         action->amount_cents);
            }
        }
        return VEXIA_REFUSE;
    }
    const long limit =
        settings == NULL ? 0 : settings->refund_approval_limit_cents;
    if (action->amount_cents > limit) {
        if (reason_out != NULL && reason_len > 0) {
            char amount[32];
            char cap[32];
            format_dollars(action->amount_cents, amount, sizeof amount);
            format_dollars(limit, cap, sizeof cap);
            if (limit == 0) {
                snprintf(reason_out, reason_len,
                         "refund of %s for order %s needs approval "
                         "(every refund needs approval: auto-approval limit is $0.00)",
                         amount, action->order_id);
            } else {
                snprintf(reason_out, reason_len,
                         "refund of %s for order %s exceeds the auto-approval "
                         "limit of %s and needs approval",
                         amount, action->order_id, cap);
            }
        }
        return VEXIA_NEEDS_APPROVAL;
    }
    if (reason_out != NULL && reason_len > 0) {
        char amount[32];
        char cap[32];
        format_dollars(action->amount_cents, amount, sizeof amount);
        format_dollars(limit, cap, sizeof cap);
        snprintf(reason_out, reason_len,
                 "refund of %s for order %s is at or below the auto-approval "
                 "limit of %s",
                 amount, action->order_id, cap);
    }
    return VEXIA_ALLOW;
}

static vexia_decision evaluate_cancellation(const vexia_settings *settings,
                                            const vexia_action *action,
                                            char *reason_out,
                                            size_t reason_len) {
    if (missing(action->customer_id)) {
        if (reason_out != NULL && reason_len > 0) {
            snprintf(reason_out, reason_len,
                     "cancellation needs a customer id");
        }
        return VEXIA_REFUSE;
    }
    const int needs_approval =
        settings == NULL ? 1 : settings->require_approval_for_cancellation;
    if (needs_approval) {
        if (reason_out != NULL && reason_len > 0) {
            snprintf(reason_out, reason_len,
                     "cancelling the subscription for customer %s needs "
                     "approval (require_approval_for_cancellation is on)",
                     action->customer_id);
        }
        return VEXIA_NEEDS_APPROVAL;
    }
    if (reason_out != NULL && reason_len > 0) {
        snprintf(reason_out, reason_len,
                 "cancelling the subscription for customer %s is allowed "
                 "(require_approval_for_cancellation is off)",
                 action->customer_id);
    }
    return VEXIA_ALLOW;
}

static vexia_decision evaluate_escalation(const vexia_action *action,
                                          char *reason_out,
                                          size_t reason_len) {
    /* Handing a conversation to a human is always allowed — refusing
     * a handoff would trap the customer with an agent that cannot
     * help them. */
    if (reason_out != NULL && reason_len > 0) {
        if (!missing(action->reason)) {
            snprintf(reason_out, reason_len,
                     "handoff to a human is allowed (%s)", action->reason);
        } else {
            snprintf(reason_out, reason_len,
                     "handoff to a human is allowed");
        }
    }
    return VEXIA_ALLOW;
}

vexia_decision vexia_evaluate_action(const vexia_settings *settings,
                                     const vexia_action *action,
                                     char *reason_out, size_t reason_len) {
    if (action == NULL || missing(action->kind)) {
        if (reason_out != NULL && reason_len > 0) {
            snprintf(reason_out, reason_len, "no action to evaluate");
        }
        return VEXIA_REFUSE;
    }
    if (strcmp(action->kind, "refund") == 0) {
        return evaluate_refund(settings, action, reason_out, reason_len);
    }
    if (strcmp(action->kind, "cancel-subscription") == 0) {
        return evaluate_cancellation(settings, action, reason_out, reason_len);
    }
    if (strcmp(action->kind, "escalate") == 0) {
        return evaluate_escalation(action, reason_out, reason_len);
    }
    if (strcmp(action->kind, "answer") == 0) {
        return vexia_evaluate_answer(settings, action, reason_out, reason_len);
    }
    if (reason_out != NULL && reason_len > 0) {
        snprintf(reason_out, reason_len, "unknown action kind \"%s\"",
                 action->kind);
    }
    return VEXIA_REFUSE;
}

vexia_decision vexia_evaluate(const vexia_settings *settings,
                              const vexia_action *action,
                              char *reason_out, size_t reason_len) {
    if (action == NULL || missing(action->kind)) {
        if (reason_out != NULL && reason_len > 0) {
            snprintf(reason_out, reason_len, "no action to evaluate");
        }
        return VEXIA_REFUSE;
    }
    if (strcmp(action->kind, "answer") == 0) {
        return vexia_evaluate_answer(settings, action, reason_out, reason_len);
    }
    return vexia_evaluate_action(settings, action, reason_out, reason_len);
}
