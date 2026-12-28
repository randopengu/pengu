# One self-hosted Pengu compiler

[Compiler](../compiler/main.pg) exposes the same operations in a Pengu VM,
through LLVM and as a standalone WebAssembly module. There is one language
implementation. Selecting a target changes the emitter and external ABI.
See [updates, iteration, slices and binary32](SYNTAX.md) for the language
examples and [binary program images](IMAGES.md) for the runtime format.

1. [Lexer](../compiler/lexer.pg) and [Imports](../compiler/imports.pg) read
   UTF-16 input. [Projects](../compiler/projects.pg) requests one file at a time,
   resolves imports and assembles the graph. The host supplies file contents.
2. [Symbols](../compiler/symbols.pg), [Inheritance](../compiler/inheritance.pg),
   [Specialize](../compiler/specialize.pg) and [Headers](../compiler/headers.pg)
   resolve declarations. The same passes process layouts and host declarations.
3. [Emit](../compiler/emit.pg) checks functions and emits typed instructions.
   [Ownership](../compiler/ownership/check.pg) checks moves and borrows when
   enabled. Contracts and runtime checks travel with the program.
4. `Compiler.compile` returns the bytes of a PGI image. The
   [linker](../compiler/sections.pg) groups methods into sections and the
   [encoder](../compiler/image-bytes.pg) writes the directory and bodies.
   The VM and LLVM share a [verifier](../native/image/verify.pg).
   `Compiler.web` uses the same typed instructions,
   structured control-flow marks and [Pengu runtime modules](../compiler/runtime)
   to [write the WebAssembly binary](../compiler/wasm/module.pg) directly.

## Building the system executables

`bin/pengu make` first builds a [Pengu driver](../native/aot/driver.pg)
for system programs. [NativeBuild](../tools/build/system.pg) uses the bundled
WebAssembly compiler to compile the [system backend](../native/aot/main.pg).
The backend emits LLVM IR for the driver.
Clang links the driver, which then regenerates its own IR. The build compares
both files byte for byte before installing the driver under `.scratch`.

The driver compiles [the VM](../native/vm/execute.pg), the
[LLVM emitter](../native/jit/compile.pg) and the other native entry points.
A system executable can link C libraries. Normal application imports remain
restricted to their declared target. The [native launcher](../native/app/main.pg)
executes images, while the [CLI](../integration/cli.pg) handles paths and
invokes the compiler. It uses a separate input allowance for the compiler's
source graph. When emitting WebAssembly, the frontend explicitly requests
a [larger integer-array result](../native/README.md). A single result can
carry up to 1,048,575 bytes of Wasm. The image compiler has a separate
allowance for the binary output, source maps and incremental data. Ordinary
argument, result and persistent state limits stay the same.

For requests of 65,536 code units or more, [Invoke](../frontend/invoke.pg)
writes JSON to a private temporary directory. The child reads the file
through standard input. This avoids a blocked pipe during a synchronous
build. The CLI removes the request file when the process returns.

## Reproduce the build

    bin/pengu bootstrap --jit-check --wasm-check -o /tmp/pengu-boot-new

Choose a new directory. Add `--install` to replace the installed images after
verification. Use both checks to install both formats.

* [The pinned seed](../bootstrap/seed.pgi) is a binary image of the compiler core.
  The build checks its SHA-256 before use. It compiles the [compiler
  core](../compiler/engine.pg) with its array interface into stage 0.
* Stage 0 builds the [full compiler](../compiler/main.pg), including the
  in-memory file loader, as stage 1. Stages 1 and 2 repeat the compilation. The driver
  compares the actual bytes of stages 1, 2 and 3. With `--jit-check` LLVM
  performs the final compilation. The result must compile a program returning
  42 on both native execution tiers.
* With `--wasm-check`, stage 3 generates compiler.wasm. Node instantiates it
  with **zero imports**. It must reproduce both `stage3.pgi` and
  `compiler.wasm` byte for byte. See [the cross-check](../frontend/selfcheck.pg).
* report.json gives the hashes, module counts, compiled function counts and
  actual execution tiers. The installed files are `bin/pengu-compiler.pgi`
  and `bin/pengu-compiler.wasm`.

## Running the compiler without a native host

[The WebAssembly adapter](../platform/web/compiler.mjs) accepts an in-memory
dictionary of source files. It supplies text for each requested path and
copies out the result. [ModulePath](../compiler/path.pg) handles relative
imports, package names and default extensions in Pengu.
The caller supplies the modules in compiler/runtime under the names
`pengu:runtime/strings.pg`, `pengu:runtime/arrays.pg`,
`pengu:runtime/text.pg` and `pengu:runtime/memory.pg` for a WebAssembly build.

```js
import {compileProject} from './platform/web/compiler.mjs'
const compiler = await WebAssembly.compile(compilerBytes)
const files = {'main.pg': 'component A {function main():int {return 6*7;}}'}
const image = compileProject(compiler, files, 'main.pg', {target:'bytecode'})
console.log(image.slice(0, 4)) // Uint8Array [80, 71, 73, 5]
const wasm = compileProject(compiler, {...files, ...runtimeFiles}, 'main.pg')
const {instance} = await WebAssembly.instantiate(wasm)
console.log(instance.exports.A_main())
```

[The offline Chrome test](../demos/frostline/tests/compiler.pg) compiles the compiler
inside Chrome. The freshly created compiler then produces the two Frostline
artifacts from game sources and a separate program returning 42. The test
also checks a rejected use after move. The reference outputs stay outside
the browser and are only compared after the build.

## Limits and responsibilities

Each source graph is limited to 524,288 UTF-16 units including runtime files,
1,024 modules and 64 nested imports. The native CLI additionally limits each source
file to 128 KiB. The trusted system build allows 900,000 units for the
combined compiler and backend. Relative imports stay within the source root set by `--root`.
The loader also recognizes `pengu:media` and confined package imports.
Standard collections use [typed arrays](../language/README.md).

The portable and native compilers generate identical [binary images](IMAGES.md).
The linker splits large programs automatically and stores the shared part
of each section's method names once. The whole file can occupy up to
16 MiB. Section, directory and decoded size budgets apply independently.

The CLI handles paths, processes, publication and cache storage.
The [diagnostic formatter](../compiler/diagnostics.pg) is shared by the
CLI, system compiler and browser compiler. Codes include the file, line
and UTF-16 column when the source is available.
The native verifier checks untrusted program images. Machine code generation
uses LLVM. [Worker execution](CONCURRENCY.md) supports native threads,
Node worker threads and isolated dedicated browser workers. The browser
window runs the ordered Wasm loop. See [platform boundaries](PLATFORM.md)
for available imports.

The checked-in images are bootstrap inputs. Regenerating the compiler tests
that today’s sources reproduce the same compiler from those inputs.
