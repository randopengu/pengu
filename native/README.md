# Pengu native runtime

The standalone runner, streaming runner, persistent session, verifier, VM,
LLVM emitters and desktop hosts are implemented in Pengu. They share the
compiler in `compiler/` with the command line and browser.

## Build and test

Run the following from the repository root. The bootstrap uses Node.js and
`bin/pengu-compiler.wasm`. Linking requires Clang, a shared LLVM library
(version 15 or newer), pthreads, SQLite and zlib. Desktop targets also
require SDL2 with `sdl2-config` and OpenGL. The Linux Node addon links the
system `libz.a` privately so its captures use the same compression as the
standalone window.

```sh
bin/pengu make native all
bin/pengu make test-native
bin/pengu make media
bin/pengu make test-native --media
```

Use `PENGU_CC` to select Clang, `PENGU_NODE` to select Node.js and
`PENGU_LLVM` to supply an absolute path to the LLVM shared library. Without
an override the build checks `llvm-config` and common installation paths.
Each build publishes its output after the compiler and linker succeed.

| Target | Output | Use |
| --- | --- | --- |
| `compiler` | `.scratch/pengu-aot` | Force a fresh compiler bootstrap |
| `runner` | `bin/pengu-native` | Check, inspect or invoke an image |
| `stream` | `bin/pengu-stream` | Read three integers per input frame |
| `protocol` | `bin/pengu-runtime` | Hold a session over JSON lines |
| `all` | All three executables | Build the runtime and its compiler |
| `media` | `bin/pengu-window` and `pengu-media.node` | Build both desktop hosts |

The main tests exercise the verifier, VM, compiled calls, loop transitions,
work queues, SQLite, host isolation, reload and the shared source compiler.
They read the fixtures in `reference-tests/`, `tests/programs/generics/` and
`tests/programs/generic-components/`. The optional media tests also exercise a
dummy SDL2 audio device. Pass an output directory after `media` to install both files there.
The optional window and replay checks live under
`demos/frostline/tests/`.

## Compiler boundary

[NativeBuild](../tools/build/system.pg) supplies the entry points.
The [in-memory compiler](../compiler/projects.pg) requests the source files
from Node and resolves individual imports. The seed compiles the Pengu backend in `native/aot/main.pg`. That
backend emits LLVM IR for `native/aot/driver.pg`. Clang links the driver,
which then rebuilds its own LLVM module. The build compares both modules
byte for byte before installing the driver.

The system compiler is for trusted runtime sources. Its host declarations
can access raw memory and external symbols. Ordinary application images
use a separate verified execution path. The checks in `native/image/`
cover structural and resource bounds, types, branches, initialization,
ownership, task lifetimes and effects before guest code runs. The runner
limits ordinary arguments and results to 262,144 wire values each. With
`--args-stdin`, `--compiler-input` allows 1,048,576 input values including
metadata. The frontend sets `--compiler-output` for compiler responses.
It allows an `int[]` of at most 1,048,575 elements plus its array header.
This option requires `--compiler-input`. The 16 MiB result byte cap and
persistent state limits still apply to these calls.

Image compilation additionally sets `--compiler-image` with
`--compiler-output --compiler-input --args-stdin`. It raises the transfer
allowance to carry the image and optional metadata, and allows a temporary
compiler arena of 384 MiB to 2 GiB, sized by [source length](vm/arena-limit.pg).
[ImageLimit](../compiler/image-limit.pg) defines the image transfer budgets.

The [PGI loader](../docs/IMAGES.md) supports one entry with `Load.file`
or several with `Load.entries`. Name every entry that the host will call.
An empty selection requests full verification. Both `--check` and
`--image-summary` verify every body. The latter returns entry and ownership
metadata for builds that do not need a full JSON dump of the program.

Use the build command to link a standalone streaming runner.

```sh
bin/pengu make aot native/app/stream.pg .scratch/stream
```

An application with a trusted native host can set `PENGU_HOST_ROOT` for a
single invocation. The directory must end in `/native` and contain the selected
entry. The driver restricts imports to that directory and the standard system
sources. See the [chat build](../demos/qwen-chat/build.pg).

Extra `NAME=PATH` arguments embed assets as a byte count followed by the file
contents. Embedded `.pgi` files have the 16 MiB program image limit.
Other resources are limited to 4 MiB each.
Set `PENGU_LINK_LLVM=0` only for hosts without a JIT dependency.
Build recipes pass compiler flags and libraries to `NativeBuild.compile` as
separate string arrays.

## Execution and host ownership

The VM and LLVM lowering share the checked operation model. Compiled loops
can resume from a VM frame. The two paths use the same fuel, exception,
depth and transaction rules. A failed invocation discards its working
state. Successful calls compact live data and preserve alias identity.

`Runtime.open` creates a session. Keep its program and callback context alive
until `Runtime.close`. The synchronous callback receives a borrowed `Port`
from `native/vm/ports.pg`. The two memory spans count 64-bit cells. A host
must finish all access before returning. Each session owns its provider
and worker pool. Use `Arena.mark` and `Arena.release` to reclaim temporary
allocations after each call.

`bin/pengu-runtime` accepts `invoke`, `status`, `stats`, `reactivity`,
`reload` and `close`. Reload checks the candidate program and persistent
schema before moving compatible kernels to the next session. See
[explicit reexports](REEXPORTS_R21M.md) for public names and ownership.
