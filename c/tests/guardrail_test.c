/* Guardrail tests for the Vexia C library.
 *
 * An assert-based test runner: each check prints one line, any
 * failure aborts the run with a message naming the check, and the
 * exit code is 1; a full pass prints the count and exits 0. Run it
 * with `make test`.
 *
 * The expectations mirror the TypeScript behaviour they encode:
 * the refund worker's already-refunded refusal, the approval gate's
 * threshold rule, the subscription worker's cancellation rule, and
 * the engine's grounding refusal — all with the DEFAULT_SETTINGS
 * thresholds from src/agent/settings.ts.
 *
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 Ali Berrehail
 */

#include <stdio.h>
#include <string.h>

#include "guardrail.h"

static int g_checks = 0;
static int g_failures = 0;

#define CHECK(condition, name)                                             \
    do {                                                                   \
        g_checks++;                                                        \
        if (condition) {                                                   \
            printf("ok   %s\n", (name));                                   \
        } else {                                                           \
            g_failures++;                                                  \
            printf("FAIL %s\n", (name));                                   \
        }                                                                  \
    } while (0)

#define CHECK_DECISION(actual, expected, name)                             \
    CHECK((actual) == (expected),                                          \
          (name));                                                         \
    CHECK(strcmp(vexia_decision_name(actual),                              \
                 vexia_decision_name(expected)) == 0,                      \
          (name " (name matches)"))

static vexia_action action(void) {
    vexia_action a;
    memset(&a, 0, sizeof a);
    a.amount_cents = -1;
    return a;
}

static void test_decision_names(void) {
    CHECK(strcmp(vexia_decision_name(VEXIA_ALLOW), "ALLOW") == 0,
          "decision name ALLOW");
    CHECK(strcmp(vexia_decision_name(VEXIA_NEEDS_APPROVAL),
                 "NEEDS_APPROVAL") == 0,
          "decision name NEEDS_APPROVAL");
    CHECK(strcmp(vexia_decision_name(VEXIA_REFUSE), "REFUSE") == 0,
          "decision name REFUSE");
}

static void test_default_settings(void) {
    vexia_settings s = vexia_default_settings();
    CHECK(s.refund_approval_limit_cents == 0,
          "default refund limit is 0 (every refund needs approval)");
    CHECK(s.require_approval_for_cancellation == 1,
          "default cancellation needs approval");
    CHECK(s.escalate_on_ungrounded == 0,
          "default ungrounded turns are refused, not escalated");
    char err[256];
    CHECK(vexia_validate_settings(&s, err, sizeof err) == 0,
          "default settings are valid");
}

static void test_settings_validation(void) {
    vexia_settings s = vexia_default_settings();
    char err[256];
    s.refund_approval_limit_cents = -1;
    CHECK(vexia_validate_settings(&s, err, sizeof err) != 0,
          "negative refund limit is invalid");
    CHECK(strstr(err, "$0") != NULL,
          "negative limit error mentions $0");
    s = vexia_default_settings();
    s.refund_approval_limit_cents = 100001;
    CHECK(vexia_validate_settings(&s, err, sizeof err) != 0,
          "refund limit above $1,000 is invalid");
    s = vexia_default_settings();
    s.refund_approval_limit_cents = 100000;
    CHECK(vexia_validate_settings(&s, err, sizeof err) == 0,
          "refund limit of exactly $1,000 is valid");
    CHECK(vexia_validate_settings(NULL, err, sizeof err) != 0,
          "NULL settings are invalid");
}

static void test_grounded_answer_allowed(void) {
    vexia_settings s = vexia_default_settings();
    vexia_action a = action();
    char reason[512];
    a.kind = "answer";
    a.grounded = 1;
    a.citation_count = 2;
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_ALLOW, "grounded answer is allowed");
    CHECK(strstr(reason, "2 citations") != NULL,
          "grounded reason names the citation count");
}

static void test_ungrounded_answer_refused_by_default(void) {
    vexia_settings s = vexia_default_settings();
    vexia_action a = action();
    char reason[512];
    a.kind = "answer";
    a.grounded = 0;
    a.citation_count = 0;
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_REFUSE, "ungrounded answer is refused by default");
    CHECK(strstr(reason, "not grounded") != NULL,
          "ungrounded refusal says the answer is not grounded");
}

static void test_ungrounded_answer_escalates_when_configured(void) {
    vexia_settings s = vexia_default_settings();
    s.escalate_on_ungrounded = 1;
    vexia_action a = action();
    char reason[512];
    a.kind = "answer";
    a.grounded = 0;
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_NEEDS_APPROVAL,
                   "ungrounded answer escalates when escalate_on_ungrounded");
    CHECK(strstr(reason, "escalate") != NULL,
          "escalation reason says escalate");
}

static void test_refund_needs_approval_at_default_limit(void) {
    vexia_settings s = vexia_default_settings();
    vexia_action a = action();
    char reason[512];
    a.kind = "refund";
    a.order_id = "ORD-1042";
    a.amount_cents = 12900;
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_NEEDS_APPROVAL,
                   "refund needs approval when the limit is $0");
    CHECK(strstr(reason, "$129.00") != NULL,
          "refund reason names the amount");
    CHECK(strstr(reason, "ORD-1042") != NULL,
          "refund reason names the order");
}

static void test_refund_under_and_over_a_raised_limit(void) {
    vexia_settings s = vexia_default_settings();
    s.refund_approval_limit_cents = 10000; /* $100.00 */
    vexia_action a = action();
    char reason[512];
    a.kind = "refund";
    a.order_id = "ORD-1043";
    a.amount_cents = 8900; /* $89.00, under the limit */
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_ALLOW, "refund under the limit is allowed");
    a.amount_cents = 10000; /* exactly at the limit */
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_ALLOW, "refund exactly at the limit is allowed");
    a.amount_cents = 10001; /* one cent over */
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_NEEDS_APPROVAL,
                   "refund one cent over the limit needs approval");
}

static void test_refund_of_already_refunded_order(void) {
    vexia_settings s = vexia_default_settings();
    s.refund_approval_limit_cents = 100000; /* even with a high limit */
    vexia_action a = action();
    char reason[512];
    a.kind = "refund";
    a.order_id = "ORD-1044";
    a.amount_cents = 12900;
    a.already_refunded = 1;
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_REFUSE,
                   "second refund of an already-refunded order is refused");
    CHECK(strstr(reason, "already refunded") != NULL,
          "second-refund refusal names the rule");
}

static void test_refund_validation(void) {
    vexia_settings s = vexia_default_settings();
    s.refund_approval_limit_cents = 100000;
    vexia_action a = action();
    char reason[512];
    a.kind = "refund";
    a.amount_cents = 12900;
    /* No order id. */
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_REFUSE, "refund with no order id is refused");
    a.order_id = "ORD-1042";
    a.amount_cents = -1; /* no amount given */
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_REFUSE, "refund with no amount is refused");
    a.amount_cents = 0;
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_REFUSE, "refund of $0.00 is refused");
    a.amount_cents = -500;
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_REFUSE, "negative refund is refused");
}

static void test_cancellation_needs_approval_by_default(void) {
    vexia_settings s = vexia_default_settings();
    vexia_action a = action();
    char reason[512];
    a.kind = "cancel-subscription";
    a.customer_id = "CUS-103";
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_NEEDS_APPROVAL,
                   "cancellation needs approval by default");
    CHECK(strstr(reason, "CUS-103") != NULL,
          "cancellation reason names the customer");
}

static void test_cancellation_allowed_when_gate_off(void) {
    vexia_settings s = vexia_default_settings();
    s.require_approval_for_cancellation = 0;
    vexia_action a = action();
    char reason[512];
    a.kind = "cancel-subscription";
    a.customer_id = "CUS-103";
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_ALLOW,
                   "cancellation is allowed when the gate is off");
}

static void test_cancellation_without_customer_refused(void) {
    vexia_settings s = vexia_default_settings();
    vexia_action a = action();
    char reason[512];
    a.kind = "cancel-subscription";
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_REFUSE,
                   "cancellation with no customer is refused");
}

static void test_escalation_always_allowed(void) {
    vexia_settings s = vexia_default_settings();
    vexia_action a = action();
    char reason[512];
    a.kind = "escalate";
    a.reason = "customer request";
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_ALLOW, "handoff is always allowed");
    CHECK(strstr(reason, "customer request") != NULL,
          "handoff reason repeats the reason");
    a.reason = NULL;
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_ALLOW, "handoff without a reason is allowed");
}

static void test_unknown_and_missing_kinds(void) {
    vexia_settings s = vexia_default_settings();
    vexia_action a = action();
    char reason[512];
    a.kind = "teleport";
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_REFUSE, "unknown action kind is refused");
    CHECK(strstr(reason, "teleport") != NULL,
          "unknown-kind refusal names the kind");
    a.kind = NULL;
    CHECK_DECISION(vexia_evaluate(&s, &a, reason, sizeof reason),
                   VEXIA_REFUSE, "missing kind is refused");
    CHECK_DECISION(vexia_evaluate(&s, NULL, reason, sizeof reason),
                   VEXIA_REFUSE, "NULL action is refused");
}

static void test_null_settings_fall_back_to_defaults(void) {
    /* The library treats NULL settings as the defaults: limit 0,
     * cancellation needs approval, ungrounded refused. */
    vexia_action a = action();
    char reason[512];
    a.kind = "refund";
    a.order_id = "ORD-1042";
    a.amount_cents = 100;
    CHECK_DECISION(vexia_evaluate(NULL, &a, reason, sizeof reason),
                   VEXIA_NEEDS_APPROVAL,
                   "NULL settings refuse a refund like the $0 default");
}

int main(void) {
    test_decision_names();
    test_default_settings();
    test_settings_validation();
    test_grounded_answer_allowed();
    test_ungrounded_answer_refused_by_default();
    test_ungrounded_answer_escalates_when_configured();
    test_refund_needs_approval_at_default_limit();
    test_refund_under_and_over_a_raised_limit();
    test_refund_of_already_refunded_order();
    test_refund_validation();
    test_cancellation_needs_approval_by_default();
    test_cancellation_allowed_when_gate_off();
    test_cancellation_without_customer_refused();
    test_escalation_always_allowed();
    test_unknown_and_missing_kinds();
    test_null_settings_fall_back_to_defaults();

    printf("\n%d checks, %d failures\n", g_checks, g_failures);
    return g_failures == 0 ? 0 : 1;
}
