/* vexia-guard — evaluate one Vexia turn or action against the
 * guardrail policy and print the decision.
 *
 * Usage:
 *
 *   vexia-guard [turn.json]
 *   echo '{"kind":"refund","orderId":"ORD-1042","amountCents":12900}' | vexia-guard
 *
 * The input is one JSON object read from the file, or from stdin
 * when no file is given:
 *
 *   {"kind":"answer","grounded":true,"citations":["KB-1","KB-2"]}
 *   {"kind":"answer","grounded":false,"citations":[]}
 *   {"kind":"refund","orderId":"ORD-1042","amountCents":12900,"alreadyRefunded":false}
 *   {"kind":"cancel-subscription","customerId":"CUS-103"}
 *   {"kind":"escalate","reason":"customer request"}
 *
 * A "settings" object may override the defaults (which match
 * DEFAULT_SETTINGS in src/agent/settings.ts):
 *
 *   {"kind":"refund","orderId":"ORD-1042","amountCents":5000,
 *    "settings":{"refundApprovalLimitCents":10000,
 *                "requireApprovalForCancellation":true,
 *                "escalateOnUngrounded":false}}
 *
 * The same three settings can also be given as flags:
 *
 *   --refund-limit-cents N   auto-approve refunds at or below N cents (0..100000)
 *   --allow-cancellation     cancellations skip the approval gate
 *   --escalate-on-ungrounded ungrounded answers escalate instead of being refused
 *
 * Output is two lines: the decision, then the reason:
 *
 *   NEEDS_APPROVAL
 *   refund of $129.00 for order ORD-1042 needs approval (every refund ...)
 *
 * Exit codes: 0 the input was evaluated (whatever the decision),
 * 1 usage error, 2 the input JSON or the settings are invalid.
 *
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 Ali Berrehail
 */

#include <ctype.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "guardrail.h"

/* ---------------------------------------------------------------------------
 * Reading input.
 * --------------------------------------------------------------------------- */

/* Read a whole file (or stdin when path is "-") into a NUL-terminated
 * buffer. Returns NULL on failure. */
static char *read_all(const char *path) {
    FILE *in = stdin;
    if (path != NULL && strcmp(path, "-") != 0) {
        in = fopen(path, "r");
        if (in == NULL) {
            return NULL;
        }
    }
    size_t cap = 4096;
    size_t len = 0;
    char *buf = malloc(cap);
    if (buf == NULL) {
        if (in != stdin) {
            fclose(in);
        }
        return NULL;
    }
    size_t n;
    while ((n = fread(buf + len, 1, cap - len - 1, in)) > 0) {
        len += n;
        if (len + 1 >= cap) {
            cap *= 2;
            char *grown = realloc(buf, cap);
            if (grown == NULL) {
                free(buf);
                if (in != stdin) {
                    fclose(in);
                }
                return NULL;
            }
            buf = grown;
        }
    }
    buf[len] = '\0';
    if (in != stdin) {
        fclose(in);
    }
    return buf;
}

/* ---------------------------------------------------------------------------
 * A small JSON reader.
 *
 * Only what this tool needs: top-level string / integer / boolean
 * fields, the length of the "citations" array, and the nested
 * "settings" object. Strings are unescaped into a fixed buffer.
 * Anything malformed is an error, never a silent default — a
 * guardrail that guesses at its input is worse than one that
 * refuses to run.
 * --------------------------------------------------------------------------- */

typedef struct json_reader {
    const char *text;
    size_t pos;
    char error[256];
} json_reader;

static void json_fail(json_reader *r, const char *message) {
    if (r->error[0] == '\0') {
        snprintf(r->error, sizeof r->error, "%s at byte %zu", message, r->pos);
    }
}

static void json_ws(json_reader *r) {
    while (isspace((unsigned char)r->text[r->pos])) {
        r->pos++;
    }
}

static int json_peek(json_reader *r) {
    json_ws(r);
    return (unsigned char)r->text[r->pos];
}

/* Read a JSON string starting at the opening quote. */
static int json_string(json_reader *r, char *out, size_t out_len) {
    if (r->text[r->pos] != '"') {
        json_fail(r, "expected a string");
        return 0;
    }
    r->pos++;
    size_t len = 0;
    while (r->text[r->pos] != '\0') {
        char ch = r->text[r->pos++];
        if (ch == '"') {
            out[len] = '\0';
            return 1;
        }
        if (ch == '\\' && r->text[r->pos] != '\0') {
            char esc = r->text[r->pos++];
            switch (esc) {
                case '"': ch = '"'; break;
                case '\\': ch = '\\'; break;
                case '/': ch = '/'; break;
                case 'b': ch = '\b'; break;
                case 'f': ch = '\f'; break;
                case 'n': ch = '\n'; break;
                case 'r': ch = '\r'; break;
                case 't': ch = '\t'; break;
                case 'u':
                    /* The guardrail only compares ids and kinds, so
                     * a \u escape is kept as a placeholder rather
                     * than decoded. Four hex digits are skipped. */
                    for (int i = 0; i < 4 && r->text[r->pos] != '\0'; i++) {
                        r->pos++;
                    }
                    ch = '?';
                    break;
                default:
                    json_fail(r, "unknown string escape");
                    return 0;
            }
        }
        if (len + 1 < out_len) {
            out[len++] = ch;
        }
    }
    json_fail(r, "unterminated string");
    return 0;
}

/* Skip one JSON value of any shape. */
static int json_skip_value(json_reader *r);

static int json_skip_object(json_reader *r) {
    if (json_peek(r) != '{') {
        json_fail(r, "expected '{'");
        return 0;
    }
    r->pos++;
    if (json_peek(r) == '}') {
        r->pos++;
        return 1;
    }
    for (;;) {
        char key[128];
        if (!json_string(r, key, sizeof key)) {
            return 0;
        }
        if (json_peek(r) != ':') {
            json_fail(r, "expected ':' after object key");
            return 0;
        }
        r->pos++;
        if (!json_skip_value(r)) {
            return 0;
        }
        int ch = json_peek(r);
        if (ch == ',') {
            r->pos++;
            continue;
        }
        if (ch == '}') {
            r->pos++;
            return 1;
        }
        json_fail(r, "expected ',' or '}' in object");
        return 0;
    }
}

static int json_skip_array(json_reader *r) {
    if (json_peek(r) != '[') {
        json_fail(r, "expected '['");
        return 0;
    }
    r->pos++;
    if (json_peek(r) == ']') {
        r->pos++;
        return 1;
    }
    for (;;) {
        if (!json_skip_value(r)) {
            return 0;
        }
        int ch = json_peek(r);
        if (ch == ',') {
            r->pos++;
            continue;
        }
        if (ch == ']') {
            r->pos++;
            return 1;
        }
        json_fail(r, "expected ',' or ']' in array");
        return 0;
    }
}

static int json_skip_value(json_reader *r) {
    int ch = json_peek(r);
    if (ch == '"') {
        char ignored[64];
        return json_string(r, ignored, sizeof ignored);
    }
    if (ch == '{') {
        return json_skip_object(r);
    }
    if (ch == '[') {
        return json_skip_array(r);
    }
    size_t start = r->pos;
    while (r->text[r->pos] != '\0' && strchr(",}] \t\r\n", r->text[r->pos]) == NULL) {
        r->pos++;
    }
    if (r->pos == start) {
        json_fail(r, "expected a value");
        return 0;
    }
    return 1;
}

/* Count the elements of the array starting at the current position
 * (which must point at '['). */
static int json_array_length(json_reader *r, size_t *count) {
    if (json_peek(r) != '[') {
        json_fail(r, "expected an array");
        return 0;
    }
    r->pos++;
    *count = 0;
    if (json_peek(r) == ']') {
        r->pos++;
        return 1;
    }
    for (;;) {
        (*count)++;
        if (!json_skip_value(r)) {
            return 0;
        }
        int ch = json_peek(r);
        if (ch == ',') {
            r->pos++;
            continue;
        }
        if (ch == ']') {
            r->pos++;
            return 1;
        }
        json_fail(r, "expected ',' or ']' in array");
        return 0;
    }
}

/* ---------------------------------------------------------------------------
 * Parsing the turn / action object.
 * --------------------------------------------------------------------------- */

/* The parsed input: the action for the guardrail, the settings to
 * judge it with, and whether each settings field was given (so a
 * flag can override the JSON, and the JSON can override the
 * defaults, without either one silently winning). */
typedef struct input {
    vexia_action action;
    vexia_settings settings;
    /* Storage for the strings the action borrows. */
    char kind[64];
    char order_id[64];
    char customer_id[64];
    char reason[256];
    int has_settings;
} input;

static void input_init(input *in) {
    memset(in, 0, sizeof *in);
    in->action.kind = in->kind;
    in->action.order_id = in->order_id;
    in->action.customer_id = in->customer_id;
    in->action.reason = in->reason;
    in->action.amount_cents = -1;
    in->settings = vexia_default_settings();
}

/* Parse the nested "settings" object. The reader is positioned at
 * its opening '{'. */
static int parse_settings(json_reader *r, input *in) {
    if (json_peek(r) != '{') {
        json_fail(r, "settings must be an object");
        return 0;
    }
    r->pos++;
    in->has_settings = 1;
    if (json_peek(r) == '}') {
        r->pos++;
        return 1;
    }
    for (;;) {
        char key[64];
        if (!json_string(r, key, sizeof key)) {
            return 0;
        }
        if (json_peek(r) != ':') {
            json_fail(r, "expected ':' after settings key");
            return 0;
        }
        r->pos++;
        if (strcmp(key, "refundApprovalLimitCents") == 0) {
            char number[32];
            size_t i = 0;
            json_ws(r);
            if (r->text[r->pos] == '-') {
                number[i++] = r->text[r->pos++];
            }
            while (isdigit((unsigned char)r->text[r->pos]) && i + 1 < sizeof number) {
                number[i++] = r->text[r->pos++];
            }
            number[i] = '\0';
            if (i == 0) {
                json_fail(r, "refundApprovalLimitCents must be a number");
                return 0;
            }
            in->settings.refund_approval_limit_cents = strtol(number, NULL, 10);
        } else if (strcmp(key, "requireApprovalForCancellation") == 0) {
            json_ws(r);
            if (strncmp(r->text + r->pos, "true", 4) == 0) {
                in->settings.require_approval_for_cancellation = 1;
                r->pos += 4;
            } else if (strncmp(r->text + r->pos, "false", 5) == 0) {
                in->settings.require_approval_for_cancellation = 0;
                r->pos += 5;
            } else {
                json_fail(r, "requireApprovalForCancellation must be true or false");
                return 0;
            }
        } else if (strcmp(key, "escalateOnUngrounded") == 0) {
            json_ws(r);
            if (strncmp(r->text + r->pos, "true", 4) == 0) {
                in->settings.escalate_on_ungrounded = 1;
                r->pos += 4;
            } else if (strncmp(r->text + r->pos, "false", 5) == 0) {
                in->settings.escalate_on_ungrounded = 0;
                r->pos += 5;
            } else {
                json_fail(r, "escalateOnUngrounded must be true or false");
                return 0;
            }
        } else {
            if (!json_skip_value(r)) {
                return 0;
            }
        }
        int ch = json_peek(r);
        if (ch == ',') {
            r->pos++;
            continue;
        }
        if (ch == '}') {
            r->pos++;
            return 1;
        }
        json_fail(r, "expected ',' or '}' in settings");
        return 0;
    }
}

/* Parse the top-level object into in. */
static int parse_input(json_reader *r, input *in) {
    if (json_peek(r) != '{') {
        json_fail(r, "input must be a JSON object");
        return 0;
    }
    r->pos++;
    if (json_peek(r) == '}') {
        r->pos++;
        return 1;
    }
    for (;;) {
        char key[64];
        if (!json_string(r, key, sizeof key)) {
            return 0;
        }
        if (json_peek(r) != ':') {
            json_fail(r, "expected ':' after key");
            return 0;
        }
        r->pos++;
        if (strcmp(key, "kind") == 0) {
            if (!json_string(r, in->kind, sizeof in->kind)) {
                return 0;
            }
        } else if (strcmp(key, "orderId") == 0) {
            if (!json_string(r, in->order_id, sizeof in->order_id)) {
                return 0;
            }
        } else if (strcmp(key, "customerId") == 0) {
            if (!json_string(r, in->customer_id, sizeof in->customer_id)) {
                return 0;
            }
        } else if (strcmp(key, "reason") == 0) {
            if (!json_string(r, in->reason, sizeof in->reason)) {
                return 0;
            }
        } else if (strcmp(key, "amountCents") == 0) {
            char number[32];
            size_t i = 0;
            json_ws(r);
            if (r->text[r->pos] == '-') {
                number[i++] = r->text[r->pos++];
            }
            while (isdigit((unsigned char)r->text[r->pos]) && i + 1 < sizeof number) {
                number[i++] = r->text[r->pos++];
            }
            number[i] = '\0';
            if (i == 0) {
                json_fail(r, "amountCents must be a number");
                return 0;
            }
            in->action.amount_cents = strtol(number, NULL, 10);
        } else if (strcmp(key, "alreadyRefunded") == 0) {
            json_ws(r);
            if (strncmp(r->text + r->pos, "true", 4) == 0) {
                in->action.already_refunded = 1;
                r->pos += 4;
            } else if (strncmp(r->text + r->pos, "false", 5) == 0) {
                in->action.already_refunded = 0;
                r->pos += 5;
            } else {
                json_fail(r, "alreadyRefunded must be true or false");
                return 0;
            }
        } else if (strcmp(key, "grounded") == 0) {
            json_ws(r);
            if (strncmp(r->text + r->pos, "true", 4) == 0) {
                in->action.grounded = 1;
                r->pos += 4;
            } else if (strncmp(r->text + r->pos, "false", 5) == 0) {
                in->action.grounded = 0;
                r->pos += 5;
            } else {
                json_fail(r, "grounded must be true or false");
                return 0;
            }
        } else if (strcmp(key, "citations") == 0) {
            size_t count = 0;
            if (!json_array_length(r, &count)) {
                return 0;
            }
            in->action.citation_count = count;
        } else if (strcmp(key, "settings") == 0) {
            if (!parse_settings(r, in)) {
                return 0;
            }
        } else {
            if (!json_skip_value(r)) {
                return 0;
            }
        }
        int ch = json_peek(r);
        if (ch == ',') {
            r->pos++;
            continue;
        }
        if (ch == '}') {
            r->pos++;
            return 1;
        }
        json_fail(r, "expected ',' or '}' in input");
        return 0;
    }
}

/* ---------------------------------------------------------------------------
 * CLI.
 * --------------------------------------------------------------------------- */

static void print_usage(const char *program) {
    printf("Usage: %s [turn.json] [options]\n", program);
    printf("\n");
    printf("Evaluate one Vexia turn or action against the guardrail policy.\n");
    printf("The input is a JSON object read from the file, or from stdin.\n");
    printf("\n");
    printf("Options:\n");
    printf("  --refund-limit-cents N    auto-approve refunds at or below N cents (0..100000)\n");
    printf("  --allow-cancellation      cancellations skip the approval gate\n");
    printf("  --escalate-on-ungrounded  ungrounded answers escalate instead of being refused\n");
    printf("  --help                    print this help\n");
    printf("\n");
    printf("Exit codes: 0 evaluated, 1 usage error, 2 invalid input or settings.\n");
}

int main(int argc, char *argv[]) {
    const char *path = NULL;
    long flag_limit = -1;
    int flag_allow_cancellation = 0;
    int flag_escalate = 0;

    for (int i = 1; i < argc; i++) {
        const char *arg = argv[i];
        if (strcmp(arg, "--help") == 0 || strcmp(arg, "-h") == 0) {
            print_usage(argv[0]);
            return 0;
        }
        if (strcmp(arg, "--refund-limit-cents") == 0) {
            if (i + 1 >= argc) {
                fprintf(stderr, "vexia-guard: --refund-limit-cents needs a number\n");
                return 1;
            }
            char *end = NULL;
            flag_limit = strtol(argv[++i], &end, 10);
            if (end == argv[i] || *end != '\0') {
                fprintf(stderr, "vexia-guard: --refund-limit-cents needs a whole number\n");
                return 1;
            }
        } else if (strcmp(arg, "--allow-cancellation") == 0) {
            flag_allow_cancellation = 1;
        } else if (strcmp(arg, "--escalate-on-ungrounded") == 0) {
            flag_escalate = 1;
        } else if (arg[0] == '-') {
            fprintf(stderr, "vexia-guard: unknown option %s\n", arg);
            return 1;
        } else if (path == NULL) {
            path = arg;
        } else {
            fprintf(stderr, "vexia-guard: takes at most one input file\n");
            return 1;
        }
    }

    char *text = read_all(path);
    if (text == NULL) {
        fprintf(stderr, "vexia-guard: cannot read %s\n",
                path == NULL ? "stdin" : path);
        return 2;
    }

    input in;
    input_init(&in);
    json_reader reader = {text, 0, ""};
    if (!parse_input(&reader, &in)) {
        fprintf(stderr, "vexia-guard: invalid JSON: %s\n", reader.error);
        free(text);
        return 2;
    }
    json_ws(&reader);
    if (reader.text[reader.pos] != '\0') {
        fprintf(stderr, "vexia-guard: invalid JSON: trailing characters after the object\n");
        free(text);
        return 2;
    }

    /* Flags override the JSON settings, which override the defaults. */
    if (flag_limit >= 0) {
        in.settings.refund_approval_limit_cents = flag_limit;
    }
    if (flag_allow_cancellation) {
        in.settings.require_approval_for_cancellation = 0;
    }
    if (flag_escalate) {
        in.settings.escalate_on_ungrounded = 1;
    }

    char settings_error[256];
    if (vexia_validate_settings(&in.settings, settings_error,
                                 sizeof settings_error) != 0) {
        fprintf(stderr, "vexia-guard: invalid settings: %s\n", settings_error);
        free(text);
        return 2;
    }

    if (in.kind[0] == '\0') {
        fprintf(stderr, "vexia-guard: invalid input: \"kind\" is required\n");
        free(text);
        return 2;
    }

    char reason[512];
    vexia_decision decision =
        vexia_evaluate(&in.settings, &in.action, reason, sizeof reason);
    printf("%s\n%s\n", vexia_decision_name(decision), reason);
    free(text);
    return 0;
}
