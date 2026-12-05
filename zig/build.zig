// Build script for vexia-trace.
//
//   zig build            build zig-out/bin/vexia-trace
//   zig build test       run the trace parsing/flagging tests, build
//                        vexia-trace, and run it on both examples
//                        (a CLI that does not compile fails the step)
//   zig build run -- [trace.json]   run the tool
const std = @import("std");

pub fn build(b: *std.Build) void {
    const target = b.standardTargetOptions(.{});
    const optimize = b.standardOptimizeOption(.{});

    const exe = b.addExecutable(.{
        .name = "vexia-trace",
        .root_module = b.createModule(.{
            .root_source_file = b.path("src/main.zig"),
            .target = target,
            .optimize = optimize,
        }),
    });
    b.installArtifact(exe);

    const run_cmd = b.addRunArtifact(exe);
    run_cmd.step.dependOn(b.getInstallStep());
    const run_step = b.step("run", "Run vexia-trace");
    run_step.dependOn(&run_cmd.step);

    const unit_tests = b.addTest(.{
        .root_module = b.createModule(.{
            .root_source_file = b.path("src/trace.zig"),
            .target = target,
            .optimize = optimize,
        }),
    });
    const run_unit_tests = b.addRunArtifact(unit_tests);
    const test_step = b.step("test", "Run the trace unit tests and the CLI smoke runs");
    test_step.dependOn(&run_unit_tests.step);

    // The CLI belongs to the test step: it has to compile, and it has
    // to accept both example traces (exit 0; flags are findings).
    for ([_][]const u8{ "examples/trace-conv-301.json", "examples/trace-conv-302.json" }) |example| {
        const smoke = b.addRunArtifact(exe);
        smoke.addFileArg(b.path(example));
        smoke.expectExitCode(0);
        test_step.dependOn(&smoke.step);
    }
}
