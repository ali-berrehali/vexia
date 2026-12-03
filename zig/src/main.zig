// vexia-trace — inspect a Vexia conversation trace from the command line.
//
// Usage:
//
//   vexia-trace [trace.json] [--strict]
//   cat trace.json | vexia-trace
//
// The input is a conversation trace as JSON: an array of messages,
// or an object with a "messages" array (see zig/examples/), or a
// single agent turn object. It is read from the file, or from stdin
// when no file is given. The tool pretty-prints the steps —
// customer messages, agent answers, trace steps, tool calls,
// citations — flags ungrounded turns and escalations, and prints a
// summary line.
//
// Exit codes: 0 the trace is valid (even when it has flags — flags
// are findings, not errors), 1 the trace is invalid (malformed JSON
// or a missing required field), 2 usage error, 3 --strict was given
// and the trace has at least one flag.
//
// Written for Zig 0.17: main takes std.process.Init, which carries
// the argument vector and the threaded I/O interface.
const std = @import("std");
const trace = @import("trace.zig");

const usage =
    \\Usage: vexia-trace [trace.json] [--strict]
    \\
    \\Inspect a Vexia conversation trace: pretty-print its steps and
    \\flag ungrounded turns, escalations, pending approvals, and
    \\refusals. The input is a JSON array of messages, an object
    \\with a "messages" array, or a single agent turn object, read
    \\from the file or from stdin when no file is given.
    \\
    \\Options:
    \\  --strict   exit 3 when the trace has any flag
    \\  --help     print this help
    \\
    \\Exit codes: 0 valid, 1 invalid trace, 2 usage error,
    \\3 --strict and the trace has flags.
    \\
;

fn printMessage(writer: *std.Io.Writer, message: *const trace.Message, allocator: std.mem.Allocator) !void {
    if (std.mem.eql(u8, message.role, "user")) {
        try writer.print("Customer: {s}\n", .{message.text});
        return;
    }
    try writer.print("Agent: {s}\n", .{message.text});
    const turn = message.turn orelse {
        try writer.print("  flags: NO TURN\n", .{});
        return;
    };
    try writer.print("  worker: {s}  grounded: {}  escalated: {}\n", .{
        turn.worker,
        turn.grounded,
        turn.escalated,
    });
    const flags = try turn.flags(allocator);
    defer allocator.free(flags);
    if (flags.len > 0) {
        try writer.print("  flags: ", .{});
        for (flags, 0..) |flag, i| {
            if (i > 0) try writer.print(", ", .{});
            try writer.print("{s}", .{flag.label()});
        }
        try writer.print("\n", .{});
    }
    if (turn.citations.len > 0) {
        try writer.print("  sources:\n", .{});
        for (turn.citations) |citation| {
            try writer.print("    - {s} [{s}] {s}\n", .{ citation.id, citation.kind, citation.title });
        }
    }
    if (turn.trace.len > 0) {
        try writer.print("  trace:\n", .{});
        for (turn.trace) |step| {
            try writer.print("      [{s}] {s} — {s}\n", .{ step.kind, step.label, step.detail });
        }
    }
    if (turn.tools.len > 0) {
        try writer.print("  tools:\n", .{});
        for (turn.tools) |tool| {
            try writer.print("    - {s} => {s}\n", .{ tool.tool, tool.result });
        }
    }
    if (turn.has_pending_action) {
        try writer.print("  [pending action] {s} — {s}\n", .{ turn.pending_action_kind, turn.pending_action_summary });
    }
    try writer.print("  why: {s}\n", .{turn.explanation});
}

/// Read all of stdin into an owned buffer.
fn readStdin(io: std.Io, allocator: std.mem.Allocator) ![]u8 {
    var buffer: [4096]u8 = undefined;
    var stdin_reader = std.Io.File.stdin().reader(io, &buffer);
    const reader = &stdin_reader.interface;
    var collected: std.ArrayList(u8) = .empty;
    var chunk: [4096]u8 = undefined;
    while (true) {
        const n = try reader.readSliceShort(&chunk);
        if (n == 0) break;
        try collected.appendSlice(allocator, chunk[0..n]);
    }
    return collected.toOwnedSlice(allocator);
}

pub fn main(init: std.process.Init) !u8 {
    const allocator = init.arena.allocator();
    const io = init.io;

    var stdout_buffer: [4096]u8 = undefined;
    var stdout_writer = std.Io.File.stdout().writer(io, &stdout_buffer);
    const stdout = &stdout_writer.interface;
    var stderr_buffer: [1024]u8 = undefined;
    var stderr_writer = std.Io.File.stderr().writer(io, &stderr_buffer);
    const stderr = &stderr_writer.interface;

    var path: ?[]const u8 = null;
    var strict = false;
    var args = std.process.Args.Iterator.init(init.minimal.args);
    _ = args.skip(); // program name
    while (args.next()) |arg| {
        if (std.mem.eql(u8, arg, "--help") or std.mem.eql(u8, arg, "-h")) {
            try stdout.writeAll(usage);
            try stdout.flush();
            return 0;
        } else if (std.mem.eql(u8, arg, "--strict")) {
            strict = true;
        } else if (std.mem.startsWith(u8, arg, "-")) {
            stderr.print("vexia-trace: unknown option {s}\n", .{arg}) catch {};
            try stderr.flush();
            return 2;
        } else if (path == null) {
            path = arg;
        } else {
            stderr.print("vexia-trace: takes at most one input file\n", .{}) catch {};
            try stderr.flush();
            return 2;
        }
    }

    const text: []const u8 = blk: {
        if (path) |file_path| {
            break :blk std.Io.Dir.cwd().readFileAlloc(io, file_path, allocator, .limited(16 * 1024 * 1024)) catch |err| {
                stderr.print("vexia-trace: cannot read {s}: {}\n", .{ file_path, err }) catch {};
                try stderr.flush();
                return 1;
            };
        }
        break :blk readStdin(io, allocator) catch |err| {
            stderr.print("vexia-trace: cannot read stdin: {}\n", .{err}) catch {};
            try stderr.flush();
            return 1;
        };
    };

    var result = trace.parseTrace(allocator, text) catch |err| {
        const message = switch (err) {
            trace.TraceError.NotJson => "input is not valid JSON",
            trace.TraceError.NotATrace => "input is not a trace (expected a message array, an object with \"messages\", or a single turn)",
            trace.TraceError.EmptyTrace => "trace is empty",
            trace.TraceError.MissingField => "a message is missing a required field (id, role, or text) or the trace does not start with a customer message",
            trace.TraceError.WrongType => "a field has the wrong type (e.g. an unknown role, or a turn field that is not an object)",
            trace.TraceError.OutOfMemory => "out of memory",
        };
        stderr.print("vexia-trace: invalid trace: {s}\n", .{message}) catch {};
        try stderr.flush();
        return 1;
    };
    defer result.parsed.deinit();
    defer result.trace.deinit(allocator);

    const inspected = &result.trace;
    if (inspected.id) |id| {
        try stdout.print("Trace {s}\n\n", .{id});
    }

    for (inspected.messages) |*message| {
        try printMessage(stdout, message, allocator);
        try stdout.print("\n", .{});
    }

    const summary = trace.Summary.summarize(inspected);
    const workers = try inspected.workers(allocator);
    defer allocator.free(workers);
    try stdout.print("Summary:\n", .{});
    try stdout.print("  {d} messages, {d} agent turns", .{ summary.messages, summary.agent_turns });
    if (workers.len > 0) {
        try stdout.print(", workers: ", .{});
        for (workers, 0..) |worker, i| {
            if (i > 0) try stdout.print(", ", .{});
            try stdout.print("{s}", .{worker});
        }
    }
    try stdout.print("\n", .{});
    try stdout.print("  handoffs: {d}, ungrounded turns: {d}, pending approvals: {d}, refusals: {d}, turns without a turn: {d}\n", .{
        summary.handoffs,
        summary.ungrounded_turns,
        summary.pending_approvals,
        summary.refusals,
        summary.turns_without_trace,
    });
    try stdout.flush();

    if (strict and summary.flagCount() > 0) {
        stderr.print("vexia-trace: strict mode: {d} flag(s) found\n", .{summary.flagCount()}) catch {};
        try stderr.flush();
        return 3;
    }
    return 0;
}
