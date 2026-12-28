# Profiling Pengu programs

Run a native program without editing it. Start with a function profile, then
turn on statement timing to narrow the search. Build the native tools first
as described in [Build and test](BUILD.md).

```sh
bin/pengu profile tests/programs/world/main.pg recursion --args '[8]' --functions-only
bin/pengu profile tests/programs/names.pg --jit --repeat 100 --sort bytes --top 5
bin/pengu profile tests/programs/names.pg --repeat 100 -o before.json --html report.html
bin/pengu profile tests/programs/names.pg --repeat 100 --baseline before.json --json
bin/pengu profile tests/programs/names.pg --repeat 100 --speedscope stacks.speedscope.json
bin/pengu test tests/profile.pg
```

Open `report.html` locally. Add `--jit` to see a breakdown of preparation,
LLVM optimization and machine code generation in both the terminal and
the HTML report. These timings are separate from profiled program time. HTML can include **source excerpts**. Inspect the
report before sharing it. Import the Speedscope file in a compatible viewer and
use its left-heavy or sandwich view. Each weighted sample stands for an
aggregated call path. The order of samples has no timing significance.

For the first example, the guest prints `21`. Expect one call to
`World.recursion`, 67 calls to `Rules.fib` and a peak depth of 9. Recursive
calls count separately. Compare the **self** column to see where time went.
Follow a hot **inclusive** caller down the stack to find the expensive child.

## Profile a Frostline frame

From a full SDK checkout, run the following commands with a new output directory.

```sh
bin/pengu make frostline
bin/pengu make profile-frostline bridgeFight out
```

The tool replays the [recorded inputs](../demos/frostline/tests/mission.trace) up to the requested event. For `bridgeFight` it takes the state just before frame 542, passes that state and the recorded input to `Frostline.frame` and profiles 32 calls in each tier. It checks the bytecode hash against the game and compares the complete returned frame with the normal replay. This measures game logic and frame construction. Rendering on the GPU and presentation time are outside this measurement.

Open `out/vm.html` and `out/jit.html` offline. Choose a call path or a function to see line-level costs, or switch to files. Use table headers to sort. The directory also contains the machine-readable reports and Speedscope exports. To inspect another scene, replace `bridgeFight` with a different label from the trace and choose another output directory.

## Command

```text
pengu profile FILE.pg|FILE.pgi [FUNCTION] [--args JSON | --args-stdin]
    [--vm | --jit] [--repeat N] [--functions-only] [--top N]
    [--sort self|total|calls|bytes] [--json] [-o FILE]
    [--baseline FILE] [--html FILE] [--speedscope FILE] [--label TEXT]
```

- `--label` names the capture in the HTML and JSON reports.
- The entry defaults to `main`. VM is the default. `--jit` instruments the
  generated LLVM functions themselves. Automatic promotion and OSR stay off.
- Use `--root DIR` and `--ownership` with source. The compiler returns the
  normal bytecode plus a separate PC-to-line map. The runtime verifies the
  executable before applying the map. Existing images use whatever metadata
  was saved with them. An ordinary `.pgi` often has only declaration lines.
- `--repeat` runs in the same session with the same arguments. Changes to
  state persist between successful calls. All runs contribute to the totals.
  `--fuel`, `--arena-mib`, `--jit-ir-mib`, `--files` and `--sqlite` have the same
  meaning as for `run`. Profile only trusted programs. Side effects are real.
- The JIT checks the instrumented module against the same IR limit as an
  ordinary run (2 MiB by default). If the module exceeds the limit, the
  error shows the emitted byte count and the limit. "Emitted so far" means
  generation stopped early and the full module would have been larger.
- The text report goes to stderr. Program output stays on stdout. `--top`
  selects 1–100 rows per table (default 10). Sorting by `total` selects
  inclusive function time. Tables without the requested metric use self time.
- `--json` writes one complete JSON document to stdout with captured program
  output in `stdout`. `-o FILE` saves the complete JSON report, independently
  of the text ranking. Output files must be distinct and new. Use new names
  for each run. A guest fault returns nonzero and includes a partial report,
  the reason and the failing instruction when available. Compilation, argument
  or launcher errors can occur before a report exists.
- `--baseline` takes an earlier JSON report. Match entry, tier, run count and
  tracing mode. Keep inputs and environment comparable. Deltas are current
  minus baseline, matched by fully qualified name. A renamed function appears
  as a removal and an addition. Compare repeated runs before drawing conclusions.

## Measurements and limitations

The coordinator reads a monotonic clock at function entry and exit, statement
boundaries and basic-block entries. The measured intervals include probe work,
native services, suspension and waiting. They exclude frontend work, image
loading, startup, argument conversion, JIT compilation, final result serialization
and state commit. Parallel worker bodies are outside the trace. `worker_items`
counts work delegated to workers. The caller includes time spent waiting.

Statement timing follows the first line of a statement. Generated code, function
entry, contracts and instructions before the first source location can appear on
line 0. Line 0 stays in JSON for accounting and is omitted from the text ranking.
A multiline expression can share one line. A line can have several basic blocks.
`visits` counts probe hits, so it can exceed the number of source iterations.
`--functions-only` avoids statement probes and keeps the breakdown by function,
file and call path.

The VM combines verified sequences of loads, arithmetic and array access
inside a single basic block. If the remaining instruction budget is too
small for a group, the VM executes one instruction at a time so that the
failure still points to the same instruction. Breakpoints and statement
profiling also use individual instructions. Function profiling can use
the grouped path.

Line probes can prevent LLVM from eliminating or vectorizing work. Use
`pengu run ... --stats` on the uninstrumented program to verify a speedup.
Record the execution tier, count first-call compilation separately and
check that the result and fuel usage still agree. See [array and loop
performance](PERFORMANCE.md) for the guards used by LLVM and WebAssembly.

## Sampling the native host

Release builds give internal functions a method number and a readable
component and method name when those names are short identifiers. For
example, a sample can show `pg_m1065.VM.interpret`. The number can change
between builds. Inlining or stripping can remove symbols.

To measure work inside the interpreter or its host services, use a system
sampler such as Instruments or Linux perf on `bin/pengu-native` during a
long run. These names identify the implementation running the guest
program. Use `pengu profile` for guest functions, source lines and calls.

## JSON fields

`schema` is `pengu-profile-v1`. Durations are in nanoseconds. All table rows
are included, regardless of `--top`.

| Field | Meaning |
| --- | --- |
| `entry`, `image_sha256`, `tier`, `runs`, `functions_only` | Qualified entry, verified image identity, actual VM or LLVM tier, attempted invocations and probe mode |
| `duration_ns`, `compile_ns`, `max_depth` | Sum of coordinator self times, separate runtime compilation time and peak stack depth |
| `arena_bytes` | Bytes claimed from the guest arena after argument setup. Includes headers, copies and backing arrays. Excludes host memory, RSS and retained state from earlier calls |
| `vm_plan_bytes` | Payload of the VM dispatch tables created during verification, in bytes. Excludes page overhead and per-method pointers |
| `vm_plan_methods` | Number of methods with a dispatch table, including methods that did not run |
| `vm_total_methods` | All methods in the program directory, including deferred methods |
| `image_sections`, `image_sections_loaded` | Total code sections in the image and distinct sections fetched for this entry |
| `image_methods_decoded` | Method bodies decoded for verification, including statically reachable branches |
| `image_bytes`, `image_index_bytes`, `image_bytes_read` | File size, header plus directory size and bytes read by the image loader, including the index |
| `last_llvm_ir_bytes` | LLVM IR bytes emitted for the last main entry compilation including probes, zero in VM mode |
| `llvm_ir_limit_bytes` | Configured IR byte limit per compilation |
| `jit_prepare_ns` | Main entry compilation outside LLVM optimization and code generation, including IR generation, parsing and verification |
| `jit_optimize_ns` | Target configuration and the LLVM optimization pipeline |
| `jit_codegen_ns` | MCJIT engine creation and lookup of the executable entry point |
| `functions` | Method ID, name, file, declaration line, calls, self time, inclusive time and exclusive arena bytes |
| `lines` | Method ID, file, statement line, visits, self time and exclusive arena bytes |
| `files` | Calls, self time and exclusive arena bytes grouped by file |
| `stacks` | Method ID, calls, self time and zero-based parent row index (`-1` at the root) |
| `omitted_calls` | Calls beyond the 16,383 distinct stack limit. Function and line totals stay complete. Speedscope export requires complete stacks |
| `error`, `site`, `error_line` | Guest fault, instruction metadata and mapped line when available |
| `changes`, `delta_ns`, `baseline_sha256` | Per-function deltas, overall time delta and baseline image hash when comparing |

The three JIT times accumulate across main entry compilations. They exclude
worker and on-stack replacement compilations. They stay zero for VM-only
runs. The same fields appear under `runtime` in `--stats`.

Sum `self_ns` once per table to recover `duration_ns` (complete stacks only).
`inclusive_ns` includes all descendants, so adding it across functions or
recursive activations can exceed the elapsed time.
