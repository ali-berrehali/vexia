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
// Builds on Zig 0.15.x and Zig 0.17. On 0.17, main receives a
// std.process.Init (argument vector plus I/O interface); 0.15 has no
// such type and instead uses std.fs with std.process.argsWithAllocator.
// `main` below selects the matching entry point at compile time, so
// only the code for the compiler in use is analysed. Everything after
// the input is read (parsing, printing, exit code) is shared.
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

fn showMessage(writer: *std.Io.Writer, message: *const trace.Message, allocator: std.mem.Allocator) !void {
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

const CliOptions = struct {
    path: ?[]const u8 = null,
    strict: bool = false,
};

const ParseOutcome = union(enum) {
    run: CliOptions,
    exit: u8,
};

/// Parse the command line. `args` is any iterator with `next()`
/// returning `?[]const u8`, positioned after the program name.
fn readOptions(args: anytype, stdout: *std.Io.Writer, stderr: *std.Io.Writer) !ParseOutcome {
    var options: CliOptions = .{};
    while (args.next()) |arg| {
        if (std.mem.eql(u8, arg, "--help") or std.mem.eql(u8, arg, "-h")) {
            try stdout.writeAll(usage);
            try stdout.flush();
            return .{ .exit = 0 };
        } else if (std.mem.eql(u8, arg, "--strict")) {
            options.strict = true;
        } else if (std.mem.startsWith(u8, arg, "-")) {
            stderr.print("vexia-trace: unknown option {s}\n", .{arg}) catch {};
            try stderr.flush();
            return .{ .exit = 2 };
        } else if (options.path == null) {
            options.path = arg;
        } else {
            stderr.print("vexia-trace: takes at most one input file\n", .{}) catch {};
            try stderr.flush();
            return .{ .exit = 2 };
        }
    }
    return .{ .run = options };
}

/// Read the whole of a reader into an owned buffer.
fn slurpReader(reader: *std.Io.Reader, allocator: std.mem.Allocator) ![]u8 {
    var collected: std.ArrayList(u8) = .empty;
    var chunk: [4096]u8 = undefined;
    while (true) {
        const n = try reader.readSliceShort(&chunk);
        if (n == 0) break;
        try collected.appendSlice(allocator, chunk[0..n]);
    }
    return collected.toOwnedSlice(allocator);
}

fn noteReadError(stderr: *std.Io.Writer, path: ?[]const u8, err: anyerror) !u8 {
    if (path) |file_path| {
        stderr.print("vexia-trace: cannot read {s}: {}\n", .{ file_path, err }) catch {};
    } else {
        stderr.print("vexia-trace: cannot read stdin: {}\n", .{err}) catch {};
    }
    try stderr.flush();
    return 1;
}

/// Parse, print, and summarise a trace that has already been read.
fn runInspection(allocator: std.mem.Allocator, text: []const u8, strict: bool, stdout: *std.Io.Writer, stderr: *std.Io.Writer) !u8 {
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
        try showMessage(stdout, message, allocator);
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

/// The entry point for the compiler in use (see the header comment).
pub const main = if (@hasDecl(std.process, "Init")) mainNew else mainOld;

/// Zig 0.17 entry point: std.process.Init carries args and I/O.
fn mainNew(init: std.process.Init) !u8 {
    const allocator = init.arena.allocator();
    const io = init.io;

    var stdout_buffer: [4096]u8 = undefined;
    var stdout_writer = std.Io.File.stdout().writer(io, &stdout_buffer);
    const stdout = &stdout_writer.interface;
    var stderr_buffer: [1024]u8 = undefined;
    var stderr_writer = std.Io.File.stderr().writer(io, &stderr_buffer);
    const stderr = &stderr_writer.interface;

    var args = std.process.Args.Iterator.init(init.minimal.args);
    _ = args.skip(); // program name
    const options = switch (try readOptions(&args, stdout, stderr)) {
        .exit => |code| return code,
        .run => |options| options,
    };

    const text: []const u8 = blk: {
        if (options.path) |file_path| {
            break :blk std.Io.Dir.cwd().readFileAlloc(io, file_path, allocator, .limited(16 * 1024 * 1024)) catch |err|
                return noteReadError(stderr, options.path, err);
        }
        var stdin_buffer: [4096]u8 = undefined;
        var stdin_reader = std.Io.File.stdin().reader(io, &stdin_buffer);
        break :blk slurpReader(&stdin_reader.interface, allocator) catch |err|
            return noteReadError(stderr, null, err);
    };
    return runInspection(allocator, text, options.strict, stdout, stderr);
}

/// Zig 0.15.x entry point: std.fs files and an allocated arg iterator.
fn mainOld() !u8 {
    var arena = std.heap.ArenaAllocator.init(std.heap.page_allocator);
    defer arena.deinit();
    const allocator = arena.allocator();

    var stdout_buffer: [4096]u8 = undefined;
    var stdout_writer = std.fs.File.stdout().writer(&stdout_buffer);
    const stdout = &stdout_writer.interface;
    var stderr_buffer: [1024]u8 = undefined;
    var stderr_writer = std.fs.File.stderr().writer(&stderr_buffer);
    const stderr = &stderr_writer.interface;

    var args = try std.process.argsWithAllocator(allocator);
    defer args.deinit();
    _ = args.skip(); // program name
    const options = switch (try readOptions(&args, stdout, stderr)) {
        .exit => |code| return code,
        .run => |options| options,
    };

    const text: []const u8 = blk: {
        if (options.path) |file_path| {
            break :blk std.fs.cwd().readFileAlloc(allocator, file_path, 16 * 1024 * 1024) catch |err|
                return noteReadError(stderr, options.path, err);
        }
        var stdin_buffer: [4096]u8 = undefined;
        var stdin_reader = std.fs.File.stdin().reader(&stdin_buffer);
        break :blk slurpReader(&stdin_reader.interface, allocator) catch |err|
            return noteReadError(stderr, null, err);
    };
    return runInspection(allocator, text, options.strict, stdout, stderr);
}
