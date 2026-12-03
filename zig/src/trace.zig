// Vexia trace inspection — parsing and flagging logic.
//
// A conversation trace is the recorded transcript of one
// conversation: the customer messages and the agent turns that
// answered them, each turn carrying its reasoning trace, tool
// calls, citations, and grounding. This module parses that JSON
// (the shape scripts/seed.py writes into cli/data/transcripts.json,
// and src/data/history.ts records as SEED_TRANSCRIPTS) and flags
// what a human reviewer looks for:
//
//   - an UNGROUNDED agent turn (an answer with no citations),
//   - a HANDOFF (the turn escalated to a human),
//   - a PENDING APPROVAL (a mutating action waiting in the gate),
//   - a REFUSAL (a guardrail step that blocked an action, e.g. the
//     second refund of an already-refunded order),
//   - a turn with NO TRACE (an agent message with no turn at all).
//
// A trace is *invalid* when it is malformed JSON, is not an array
// of messages (or an object with a "messages" array), is empty, or
// a message is missing a required field. Invalidity is a property
// of the input, not of the agent's behaviour: a trace full of
// handoffs is valid, and a trace with one malformed message is not.
//
// The module is pure: it takes parsed JSON and returns owned
// summaries. The `vexia-trace` CLI in main.zig owns the file I/O
// and the pretty-printing.
const std = @import("std");

/// What the inspector found worth flagging in one agent turn.
pub const Flag = enum {
    /// The answer has no citations.
    ungrounded,
    /// The turn escalated to a human.
    handoff,
    /// A mutating action waits in the approval gate.
    pending_approval,
    /// A guardrail step blocked an action.
    refusal,
    /// An agent message with no turn attached.
    no_turn,

    pub fn label(self: Flag) []const u8 {
        return switch (self) {
            .ungrounded => "UNGROUNDED",
            .handoff => "HANDOFF",
            .pending_approval => "PENDING APPROVAL",
            .refusal => "REFUSAL",
            .no_turn => "NO TURN",
        };
    }
};

/// One trace step, as recorded by the engine.
pub const TraceStep = struct {
    kind: []const u8,
    label: []const u8,
    detail: []const u8,
};

/// One tool call the agent made during a turn.
pub const ToolCall = struct {
    tool: []const u8,
    result: []const u8,
};

/// One citation the agent gave for an answer.
pub const Citation = struct {
    id: []const u8,
    kind: []const u8,
    title: []const u8,
};

/// The agent's full answer to one customer message.
pub const AgentTurn = struct {
    answer: []const u8,
    grounded: bool,
    citations: []Citation,
    trace: []TraceStep,
    tools: []ToolCall,
    explanation: []const u8,
    escalated: bool,
    worker: []const u8,
    requires_approval: bool,
    has_pending_action: bool,
    pending_action_kind: []const u8,
    pending_action_summary: []const u8,

    /// The flags for this turn, in a fixed order.
    pub fn flags(self: *const AgentTurn, allocator: std.mem.Allocator) ![]Flag {
        var found: std.ArrayList(Flag) = .empty;
        if (!self.grounded) try found.append(allocator, .ungrounded);
        if (self.escalated) try found.append(allocator, .handoff);
        if (self.requires_approval or self.has_pending_action) try found.append(allocator, .pending_approval);
        for (self.trace) |step| {
            if (std.mem.eql(u8, step.kind, "guardrail")) {
                try found.append(allocator, .refusal);
                break;
            }
        }
        return found.toOwnedSlice(allocator);
    }
};

/// One message in a recorded conversation transcript.
pub const Message = struct {
    id: []const u8,
    role: []const u8,
    text: []const u8,
    turn: ?AgentTurn,

    pub fn isAgent(self: *const Message) bool {
        return std.mem.eql(u8, self.role, "agent");
    }
};

/// A whole inspected trace: the messages plus the summary counts.
pub const Trace = struct {
    messages: []Message,
    /// Conversation id, when the input carried one.
    id: ?[]const u8,

    pub fn deinit(self: *Trace, allocator: std.mem.Allocator) void {
        for (self.messages) |*message| {
            if (message.turn) |*turn| {
                allocator.free(turn.citations);
                allocator.free(turn.trace);
                allocator.free(turn.tools);
            }
        }
        allocator.free(self.messages);
        if (self.id) |id| allocator.free(id);
    }

    pub fn agentTurns(self: *const Trace) usize {
        var count: usize = 0;
        for (self.messages) |*message| {
            if (message.turn != null) count += 1;
        }
        return count;
    }

    /// Workers that acted, in the order they first acted.
    pub fn workers(self: *const Trace, allocator: std.mem.Allocator) ![][]const u8 {
        var seen: std.ArrayList([]const u8) = .empty;
        for (self.messages) |*message| {
            if (message.turn) |turn| {
                var already = false;
                for (seen.items) |worker| {
                    if (std.mem.eql(u8, worker, turn.worker)) already = true;
                }
                if (!already) try seen.append(allocator, turn.worker);
            }
        }
        return seen.toOwnedSlice(allocator);
    }
};

/// Summary counts for a trace, for the final report line.
pub const Summary = struct {
    messages: usize,
    agent_turns: usize,
    handoffs: usize,
    ungrounded_turns: usize,
    pending_approvals: usize,
    refusals: usize,
    turns_without_trace: usize,

    pub fn flagCount(self: *const Summary) usize {
        return self.handoffs + self.ungrounded_turns + self.pending_approvals + self.refusals + self.turns_without_trace;
    }

    pub fn summarize(trace: *const Trace) Summary {
        var summary = Summary{
            .messages = trace.messages.len,
            .agent_turns = 0,
            .handoffs = 0,
            .ungrounded_turns = 0,
            .pending_approvals = 0,
            .refusals = 0,
            .turns_without_trace = 0,
        };
        for (trace.messages) |*message| {
            if (!message.isAgent()) continue;
            const turn = message.turn orelse {
                summary.turns_without_trace += 1;
                continue;
            };
            summary.agent_turns += 1;
            if (turn.escalated) summary.handoffs += 1;
            if (!turn.grounded) summary.ungrounded_turns += 1;
            if (turn.requires_approval or turn.has_pending_action) summary.pending_approvals += 1;
            for (turn.trace) |step| {
                if (std.mem.eql(u8, step.kind, "guardrail")) {
                    summary.refusals += 1;
                    break;
                }
            }
        }
        return summary;
    }
};

/// Why a trace could not be parsed. The message names the problem;
/// the caller decides the exit code.
pub const TraceError = error{
    NotJson,
    NotATrace,
    EmptyTrace,
    MissingField,
    WrongType,
    OutOfMemory,
};

fn getString(object: std.json.ObjectMap, key: []const u8) TraceError![]const u8 {
    const value = object.get(key) orelse return TraceError.MissingField;
    if (value != .string) return TraceError.WrongType;
    return value.string;
}

fn getBool(object: std.json.ObjectMap, key: []const u8, default: bool) TraceError!bool {
    const value = object.get(key) orelse return default;
    if (value != .bool) return TraceError.WrongType;
    return value.bool;
}

fn parseTraceStep(allocator: std.mem.Allocator, value: std.json.Value) TraceError!TraceStep {
    _ = allocator;
    if (value != .object) return TraceError.WrongType;
    return TraceStep{
        .kind = try getString(value.object, "kind"),
        .label = try getString(value.object, "label"),
        .detail = try getString(value.object, "detail"),
    };
}

fn parseToolCall(allocator: std.mem.Allocator, value: std.json.Value) TraceError!ToolCall {
    _ = allocator;
    if (value != .object) return TraceError.WrongType;
    return ToolCall{
        .tool = try getString(value.object, "tool"),
        .result = try getString(value.object, "result"),
    };
}

fn parseCitation(allocator: std.mem.Allocator, value: std.json.Value) TraceError!Citation {
    _ = allocator;
    if (value != .object) return TraceError.WrongType;
    return Citation{
        .id = try getString(value.object, "id"),
        .kind = try getString(value.object, "kind"),
        .title = try getString(value.object, "title"),
    };
}

fn parseTurn(allocator: std.mem.Allocator, value: std.json.Value) TraceError!AgentTurn {
    if (value != .object) return TraceError.WrongType;
    const object = value.object;

    var citations: std.ArrayList(Citation) = .empty;
    if (object.get("citations")) |citations_value| {
        if (citations_value != .array) return TraceError.WrongType;
        for (citations_value.array.items) |item| {
            try citations.append(allocator, try parseCitation(allocator, item));
        }
    }
    var trace: std.ArrayList(TraceStep) = .empty;
    if (object.get("trace")) |trace_value| {
        if (trace_value != .array) return TraceError.WrongType;
        for (trace_value.array.items) |item| {
            try trace.append(allocator, try parseTraceStep(allocator, item));
        }
    }
    var tools: std.ArrayList(ToolCall) = .empty;
    if (object.get("tools")) |tools_value| {
        if (tools_value != .array) return TraceError.WrongType;
        for (tools_value.array.items) |item| {
            try tools.append(allocator, try parseToolCall(allocator, item));
        }
    }

    var pending_kind: []const u8 = "";
    var pending_summary: []const u8 = "";
    var has_pending = false;
    if (object.get("pendingAction")) |pending| {
        if (pending != .object) return TraceError.WrongType;
        has_pending = true;
        pending_kind = try getString(pending.object, "kind");
        pending_summary = try getString(pending.object, "summary");
    }

    return AgentTurn{
        .answer = try getString(object, "answer"),
        .grounded = try getBool(object, "grounded", false),
        .citations = try citations.toOwnedSlice(allocator),
        .trace = try trace.toOwnedSlice(allocator),
        .tools = try tools.toOwnedSlice(allocator),
        .explanation = try getString(object, "explanation"),
        .escalated = try getBool(object, "escalated", false),
        .worker = try getString(object, "worker"),
        .requires_approval = try getBool(object, "requiresApproval", false),
        .has_pending_action = has_pending,
        .pending_action_kind = pending_kind,
        .pending_action_summary = pending_summary,
    };
}

fn parseMessage(allocator: std.mem.Allocator, value: std.json.Value) TraceError!Message {
    if (value != .object) return TraceError.WrongType;
    const object = value.object;
    const role = try getString(object, "role");
    if (!std.mem.eql(u8, role, "user") and !std.mem.eql(u8, role, "agent")) {
        return TraceError.WrongType;
    }
    var turn: ?AgentTurn = null;
    if (object.get("turn")) |turn_value| {
        if (turn_value != .null) {
            turn = try parseTurn(allocator, turn_value);
        }
    }
    return Message{
        .id = try getString(object, "id"),
        .role = role,
        .text = try getString(object, "text"),
        .turn = turn,
    };
}

/// The result of parsing trace JSON: the parsed JSON value (which
/// owns the strings the Trace borrows) plus the Trace itself.
pub const ParsedTrace = struct {
    parsed: std.json.Parsed(std.json.Value),
    trace: Trace,
};

/// Parse trace JSON into a Trace.
///
/// Accepted shapes (all from the same transcript model):
///   - a JSON array of messages,
///   - an object with a "messages" array (and an optional "id"),
///   - a single agent turn object (answer/grounded/trace/...),
///     wrapped as a one-message trace.
///
/// The returned Trace borrows string contents from the parsed JSON
/// value: the caller must keep the `std.json.Parsed` alive as long
/// as the Trace is used, and call `trace.deinit` for the slices
/// (citations, trace steps, tools, messages) afterwards.
pub fn parseTrace(allocator: std.mem.Allocator, text: []const u8) TraceError!ParsedTrace {
    var parsed = std.json.parseFromSlice(std.json.Value, allocator, text, .{}) catch |err| switch (err) {
        error.OutOfMemory => return TraceError.OutOfMemory,
        else => return TraceError.NotJson,
    };
    errdefer parsed.deinit();

    var messages: std.ArrayList(Message) = .empty;
    errdefer {
        for (messages.items) |*message| {
            if (message.turn) |*turn| {
                allocator.free(turn.citations);
                allocator.free(turn.trace);
                allocator.free(turn.tools);
            }
        }
        messages.deinit(allocator);
    }
    var id: ?[]const u8 = null;

    const value = parsed.value;
    if (value == .array) {
        for (value.array.items) |item| {
            try messages.append(allocator, try parseMessage(allocator, item));
        }
    } else if (value == .object) {
        if (value.object.get("messages")) |messages_value| {
            if (messages_value != .array) return TraceError.WrongType;
            if (value.object.get("id")) |id_value| {
                if (id_value != .string) return TraceError.WrongType;
                id = try allocator.dupe(u8, id_value.string);
            }
            for (messages_value.array.items) |item| {
                try messages.append(allocator, try parseMessage(allocator, item));
            }
        } else if (value.object.get("answer") != null) {
            // A single agent turn on its own.
            const turn = try parseTurn(allocator, value);
            try messages.append(allocator, Message{
                .id = "turn-1",
                .role = "agent",
                .text = turn.answer,
                .turn = turn,
            });
        } else {
            return TraceError.NotATrace;
        }
    } else {
        return TraceError.NotATrace;
    }

    if (messages.items.len == 0) return TraceError.EmptyTrace;
    if (!std.mem.eql(u8, messages.items[0].role, "user")) {
        // A trace starts with the customer speaking. A single-turn
        // input is the exception: it has no customer message.
        if (messages.items.len != 1 or !messages.items[0].isAgent()) {
            return TraceError.MissingField;
        }
    }
    return .{
        .parsed = parsed,
        .trace = Trace{ .messages = try messages.toOwnedSlice(allocator), .id = id },
    };
}

// ---------------------------------------------------------------------------
// Tests.
// ---------------------------------------------------------------------------

const testing = std.testing;

fn parseForTest(allocator: std.mem.Allocator, text: []const u8) TraceError!ParsedTrace {
    return parseTrace(allocator, text);
}

test "grounded turn has no flags" {
    var arena = std.heap.ArenaAllocator.init(testing.allocator);
    defer arena.deinit();
    const allocator = arena.allocator();
    const text =
        \\[{"id":"u1","role":"user","text":"Where is my order?"},
        \\ {"id":"a1","role":"agent","text":"Shipped.","turn":{
        \\  "answer":"Shipped.","grounded":true,
        \\  "citations":[{"id":"ORD-1042","kind":"order","title":"Aurora Headphones"}],
        \\  "trace":[{"kind":"answer","label":"Draft answer","detail":"Composed."}],
        \\  "tools":[],"explanation":"Grounded.","escalated":false,"worker":"tracking"}}]
    ;
    var result = try parseForTest(allocator, text);
    defer result.parsed.deinit();
    defer result.trace.deinit(allocator);
    try testing.expectEqual(@as(usize, 2), result.trace.messages.len);
    const turn = result.trace.messages[1].turn.?;
    const flags = try turn.flags(allocator);
    defer allocator.free(flags);
    try testing.expectEqual(@as(usize, 0), flags.len);
}

test "ungrounded turn is flagged" {
    var arena = std.heap.ArenaAllocator.init(testing.allocator);
    defer arena.deinit();
    const allocator = arena.allocator();
    const text =
        \\[{"id":"u1","role":"user","text":"Hi"},
        \\ {"id":"a1","role":"agent","text":"I do not know.","turn":{
        \\  "answer":"I do not know.","grounded":false,"citations":[],
        \\  "trace":[],"tools":[],"explanation":"No grounding.",
        \\  "escalated":false,"worker":"fallback"}}]
    ;
    var result = try parseForTest(allocator, text);
    defer result.parsed.deinit();
    defer result.trace.deinit(allocator);
    const turn = result.trace.messages[1].turn.?;
    const flags = try turn.flags(allocator);
    defer allocator.free(flags);
    try testing.expectEqual(@as(usize, 1), flags.len);
    try testing.expectEqual(Flag.ungrounded, flags[0]);
    try testing.expectEqualStrings("UNGROUNDED", flags[0].label());
}

test "escalated turn is flagged as handoff" {
    var arena = std.heap.ArenaAllocator.init(testing.allocator);
    defer arena.deinit();
    const allocator = arena.allocator();
    const text =
        \\[{"id":"u1","role":"user","text":"Talk to a human"},
        \\ {"id":"a1","role":"agent","text":"Handing off.","turn":{
        \\  "answer":"Handing off.","grounded":true,"citations":[],
        \\  "trace":[{"kind":"handoff","label":"Escalate to human","detail":"Customer asked."}],
        \\  "tools":[],"explanation":"Escalated.","escalated":true,"worker":"escalation"}}]
    ;
    var result = try parseForTest(allocator, text);
    defer result.parsed.deinit();
    defer result.trace.deinit(allocator);
    const flags = try result.trace.messages[1].turn.?.flags(allocator);
    defer allocator.free(flags);
    try testing.expectEqual(@as(usize, 1), flags.len);
    try testing.expectEqual(Flag.handoff, flags[0]);
}

test "guardrail step is flagged as refusal" {
    var arena = std.heap.ArenaAllocator.init(testing.allocator);
    defer arena.deinit();
    const allocator = arena.allocator();
    const text =
        \\[{"id":"u1","role":"user","text":"Refund ORD-1044"},
        \\ {"id":"a1","role":"agent","text":"Already refunded.","turn":{
        \\  "answer":"Already refunded.","grounded":true,"citations":[],
        \\  "trace":[{"kind":"guardrail","label":"Guardrail: already refunded","detail":"No second refund."}],
        \\  "tools":[],"explanation":"Refused.","escalated":false,"worker":"refund"}}]
    ;
    var result = try parseForTest(allocator, text);
    defer result.parsed.deinit();
    defer result.trace.deinit(allocator);
    const flags = try result.trace.messages[1].turn.?.flags(allocator);
    defer allocator.free(flags);
    try testing.expectEqual(@as(usize, 1), flags.len);
    try testing.expectEqual(Flag.refusal, flags[0]);
}

test "pending approval is flagged" {
    var arena = std.heap.ArenaAllocator.init(testing.allocator);
    defer arena.deinit();
    const allocator = arena.allocator();
    const text =
        \\[{"id":"u1","role":"user","text":"Cancel my subscription"},
        \\ {"id":"a1","role":"agent","text":"Prepared.","turn":{
        \\  "answer":"Prepared.","grounded":true,"citations":[],
        \\  "trace":[],"tools":[],"explanation":"Needs approval.",
        \\  "escalated":false,"worker":"subscription","requiresApproval":true,
        \\  "pendingAction":{"id":"act-1","kind":"cancel-subscription",
        \\   "summary":"Cancel the Scale plan."}}}]
    ;
    var result = try parseForTest(allocator, text);
    defer result.parsed.deinit();
    defer result.trace.deinit(allocator);
    const turn = result.trace.messages[1].turn.?;
    try testing.expect(turn.has_pending_action);
    try testing.expectEqualStrings("cancel-subscription", turn.pending_action_kind);
    const flags = try turn.flags(allocator);
    defer allocator.free(flags);
    try testing.expectEqual(@as(usize, 1), flags.len);
    try testing.expectEqual(Flag.pending_approval, flags[0]);
}

test "object with messages array parses, id kept" {
    var arena = std.heap.ArenaAllocator.init(testing.allocator);
    defer arena.deinit();
    const allocator = arena.allocator();
    const text =
        \\{"id":"CONV-301","messages":[
        \\ {"id":"u1","role":"user","text":"Where is my order?"},
        \\ {"id":"a1","role":"agent","text":"Shipped.","turn":{
        \\  "answer":"Shipped.","grounded":true,"citations":[],
        \\  "trace":[],"tools":[],"explanation":"Grounded.",
        \\  "escalated":false,"worker":"tracking"}}]}
    ;
    var result = try parseForTest(allocator, text);
    defer result.parsed.deinit();
    defer result.trace.deinit(allocator);
    try testing.expectEqualStrings("CONV-301", result.trace.id.?);
    try testing.expectEqual(@as(usize, 2), result.trace.messages.len);
}

test "single turn object parses as a one-message trace" {
    var arena = std.heap.ArenaAllocator.init(testing.allocator);
    defer arena.deinit();
    const allocator = arena.allocator();
    const text =
        \\{"answer":"Shipped.","grounded":true,"citations":[],
        \\ "trace":[],"tools":[],"explanation":"Grounded.",
        \\ "escalated":false,"worker":"tracking"}
    ;
    var result = try parseForTest(allocator, text);
    defer result.parsed.deinit();
    defer result.trace.deinit(allocator);
    try testing.expectEqual(@as(usize, 1), result.trace.messages.len);
    try testing.expect(result.trace.messages[0].isAgent());
}

test "malformed JSON is an error" {
    var arena = std.heap.ArenaAllocator.init(testing.allocator);
    defer arena.deinit();
    const allocator = arena.allocator();
    try testing.expectError(TraceError.NotJson, parseForTest(allocator, "{not json"));
}

test "empty array is an error" {
    var arena = std.heap.ArenaAllocator.init(testing.allocator);
    defer arena.deinit();
    const allocator = arena.allocator();
    try testing.expectError(TraceError.EmptyTrace, parseForTest(allocator, "[]"));
}

test "object without messages is not a trace" {
    var arena = std.heap.ArenaAllocator.init(testing.allocator);
    defer arena.deinit();
    const allocator = arena.allocator();
    try testing.expectError(TraceError.NotATrace, parseForTest(allocator, "{\"foo\":1}"));
}

test "message without text is an error" {
    var arena = std.heap.ArenaAllocator.init(testing.allocator);
    defer arena.deinit();
    const allocator = arena.allocator();
    try testing.expectError(
        TraceError.MissingField,
        parseForTest(allocator, "[{\"id\":\"u1\",\"role\":\"user\"}]"),
    );
}

test "unknown role is an error" {
    var arena = std.heap.ArenaAllocator.init(testing.allocator);
    defer arena.deinit();
    const allocator = arena.allocator();
    try testing.expectError(
        TraceError.WrongType,
        parseForTest(allocator, "[{\"id\":\"u1\",\"role\":\"system\",\"text\":\"Hi\"}]"),
    );
}

test "agent message without a turn counts in the summary" {
    var arena = std.heap.ArenaAllocator.init(testing.allocator);
    defer arena.deinit();
    const allocator = arena.allocator();
    const text =
        \\[{"id":"u1","role":"user","text":"Hi"},
        \\ {"id":"a1","role":"agent","text":"Hello"}]
    ;
    var result = try parseForTest(allocator, text);
    defer result.parsed.deinit();
    defer result.trace.deinit(allocator);
    const summary = Summary.summarize(&result.trace);
    try testing.expectEqual(@as(usize, 1), summary.turns_without_trace);
    try testing.expectEqual(@as(usize, 0), summary.agent_turns);
    try testing.expectEqual(@as(usize, 1), summary.flagCount());
}

test "summary counts workers in order" {
    var arena = std.heap.ArenaAllocator.init(testing.allocator);
    defer arena.deinit();
    const allocator = arena.allocator();
    const text =
        \\[{"id":"u1","role":"user","text":"Refund?"},
        \\ {"id":"a1","role":"agent","text":"No.","turn":{
        \\  "answer":"No.","grounded":true,"citations":[],
        \\  "trace":[],"tools":[],"explanation":"Refused.",
        \\  "escalated":false,"worker":"refund"}},
        \\ {"id":"u2","role":"user","text":"Human please"},
        \\ {"id":"a2","role":"agent","text":"Handing off.","turn":{
        \\  "answer":"Handing off.","grounded":true,"citations":[],
        \\  "trace":[],"tools":[],"explanation":"Escalated.",
        \\  "escalated":true,"worker":"escalation"}}]
    ;
    var result = try parseForTest(allocator, text);
    defer result.parsed.deinit();
    defer result.trace.deinit(allocator);
    const summary = Summary.summarize(&result.trace);
    try testing.expectEqual(@as(usize, 4), summary.messages);
    try testing.expectEqual(@as(usize, 2), summary.agent_turns);
    try testing.expectEqual(@as(usize, 1), summary.handoffs);
    const workers = try result.trace.workers(allocator);
    defer allocator.free(workers);
    try testing.expectEqual(@as(usize, 2), workers.len);
    try testing.expectEqualStrings("refund", workers[0]);
    try testing.expectEqualStrings("escalation", workers[1]);
}

test "flag labels are the printed names" {
    try testing.expectEqualStrings("UNGROUNDED", Flag.ungrounded.label());
    try testing.expectEqualStrings("HANDOFF", Flag.handoff.label());
    try testing.expectEqualStrings("PENDING APPROVAL", Flag.pending_approval.label());
    try testing.expectEqualStrings("REFUSAL", Flag.refusal.label());
    try testing.expectEqualStrings("NO TURN", Flag.no_turn.label());
}
