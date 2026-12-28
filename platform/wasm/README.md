# Native WebAssembly hosts

Pengu implements the command line, ABI checks, heap, strings, scheduler and UI.
The statically linked WAMR 2.4.6 fast interpreter validates and executes guest
instructions. The standalone hosts run without Node.js, Rust, Cargo or Python.

## Build and test

Run from the repository root with the Pengu compiler installed. The build uses
Node.js for the compiler and installer, Clang for linking, and CMake, tar and
patch for WAMR. Set `PENGU_WAMR_ARCHIVE` to a local release archive for an
offline build. The installer verifies its SHA-256 and caches the library under
`.tools/wamr`.

```sh
bin/pengu make wasm
bin/pengu make test-wasm
```

The test script builds the hosts and the Pengu test runner, then runs them with
an empty executable search path. It checks real Wasm guests, invalid imports,
growth and instruction limits, concurrent jobs, CLI output and 10,000 UI input
cycles. Use `bin/pengu make wasm --test` for just the runner and `bin/pengu make test-wasm --built` to reuse
all required binaries.

## Run a Pengu host module

```text
bin/pengu-wasm MODULE.wasm [--scheduler-stats]
bin/pengu-wasm MODULE.wasm [--scheduler-stats] --invoke EXPORT [I32 ...]
bin/pengu-wasm MODULE.wasm --parallel-invoke EXPORT WORKERS I32 ...
bin/pengu-wasm MODULE.wasm --ui [--stats]
```

The default mode runs the manifest entry. Explicit calls accept i32 arguments
and print numeric results one per line. Parallel calls require an i32-to-i32
export, 2–16 workers and 1–4096 inputs. Each input gets a fresh instance and a
share of the batch budget. Results print in input order after all workers succeed.

UI mode reads newline-delimited JSON events such as `{"event":1,"value":"Ada"}`
and writes `pengu.ui.v1` frames to stdout. It refreshes the instruction budget
for each event and render. Scheduler and UI statistics go to stderr.

## ABI and limits

Modules require one `pengu.host.v1` manifest, explicit lifecycle exports and
unshared wasm32 `env.memory`. The host checks every imported function against
the registered `env` and `pengu.math.v1` signatures. WASI and Wasm start sections
are unsupported. Limits include an 8 MiB module, 64 MiB linear memory, one
funcref table of up to 4096 entries and 50 million metered instructions per run.
Registered parallel mappers execute as isolated, import-free integer kernels.

`tools/wamr-host.patch` keeps host and interpreter instruction accounting in
sync, preserves page boundaries for host allocations and lets the strict ABI
trap immediately on memory or table limit violations. Map batches reserve half
the remaining budget and futures reserve one quarter before dispatch.

## macOS compatibility host

```sh
bin/pengu make wasm --legacy
PENGU_RENDER_HTML_NO_OPEN=1 bin/pengu-macos-native-host app.wasm app_glue.h
```

This optional entry reads the historical c-host header, runs its lifecycle and
supports HTML, SwiftUI text output via `PENGU_NATIVE_UI_JSON`, and timers via
`PENGU_HOST_PUMP_MS`. Omitting the header selects the adjacent `*_glue.h`.
Only this entry preserves the original compatibility hooks that returned zero
or ignored calls. It retains the 256-slot imported table and ordinary Wasm
growth failure result of -1. The module, memory and instruction budgets above
also apply here, tightening the former macOS host's limits.
