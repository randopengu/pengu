# Pengu

Pengu is an experimental typed language. The [compiler](compiler/main.pg),
[virtual machine](native/vm/execute.pg) and [LLVM JIT](native/jit/compile.pg)
are written in Pengu. The compiler also emits WebAssembly for browsers and Node.js.

**[Watch the demo](https://randopengu.github.io/pengu/) · [Play Frostline](https://randopengu.github.io/pengu/frostline/) · [Try Pengu Lab](https://randopengu.github.io/pengu/lab/)**

[Language guide](docs/SYNTAX.md) · [Build and test](docs/BUILD.md) · [PGX](docs/PGX.md) · [Shaders](docs/SHADERS.md) · [Demos](demos/README.md) · [Qwen Chat](demos/qwen-chat/README.md)

## Try it

Run this [program](tests/programs/names.pg) with Node.js 22.16 or later.

```pengu
component Names {
    function format(names: string[]): string {
        return names
            .map(name => name.trim())
            .filter(name => name.length > 0)
            .join(", ");
    }

    function main(): string {
        const guests = ["  Ada", "  ", "Kai ", "Lin"];
        return `Welcome, ${this.format(guests)}!`;
    }
}
export { Names }
```

```sh
bin/pengu node tests/programs/names.pg
# Welcome, Ada, Kai, Lin!
```

For a one-page guide to writing a first program, see [llms.txt](llms.txt).
To rebuild the WebAssembly compiler and compare it byte for byte with the
bundled version, run `bin/pengu self-test`.
For numeric array loops, `bin/pengu wasm program.pg app.wasm --simd`
enables [WebAssembly SIMD128](docs/PERFORMANCE.md#optional-simd128-output).

## Demos

[The demo directory](demos/README.md) contains the applications, the offline
editor, the example programs from the video and the source for the demo site.
The language builds and passes its own tests without that directory.

```sh
bin/pengu make demos --web
```

Open `demos/dist/Pengu Lab.html` to edit code or
`demos/frostline/dist/Frostline.html` to play. Both run offline.
For local inference see [Qwen Chat](demos/qwen-chat/README.md).

## Build a project

Put a `build.pg` in the working directory and run `pengu make`. The build
program receives the remaining arguments. Run `pengu test` to execute
`*.test.pg` files in separate processes. The [guide](docs/BUILD.md) includes
a small project. The [SDK build](build.pg) uses the same commands.

## Native tools

On Linux x86-64 and Apple Silicon, install Node.js 22.16 or later, Clang,
the LLVM shared library (15 or later), CMake, Make, curl, tar, patch, unzip
and the SQLite and zlib development files. For desktop graphics add SDL2
and OpenGL. On macOS install the Command Line Tools and a separate LLVM library.
If discovery fails, set `PENGU_LLVM` to the absolute path of that library and
`PENGU_CC` to the Clang executable.

The build downloads pinned Z3 and WAMR releases and checks their hashes.
[WAMR](platform/wasm/README.md) supplies the interpreter used by the standalone
WebAssembly host. The compiler starts with the included images. No Rust or
Python toolchain is required.

```sh
# Linux
MODE=release bin/pengu make

# macOS on Apple Silicon
bin/pengu make macos --test
```

Use the command for your platform, then try the VM and JIT.

```sh
bin/pengu run tests/programs/hello.pg main --vm
bin/pengu run tests/programs/hello.pg main --jit
bin/pengu build tests/programs/hello.pg -o hello.pgi
bin/pengu run hello.pgi main --jit
```

The compiler puts a program and its imports in one binary
[Pengu image](docs/IMAGES.md) (`.pgi`). Both execution modes read the same
file. `pengu run` selects code sections from the entry point. Use
`pengu check hello.pgi` to verify every method in the file.

The [native runtime](native/README.md) includes the verifier, VM and JIT.
The [bootstrap](docs/BOOTSTRAP.md) starts from
a checked-in seed. The [CLI](integration/cli.pg), proof checker and development suites are
Pengu programs that use the Node SDK. After compilation, the native hosts
can run their program images directly.

On Windows, use Node for the portable commands above or try
`pengu.cmd self-test` and `pengu.cmd node tests\programs\names.pg`. See the
[Windows and browser notes](docs/APPS.md#windows) for the web build.

## Examples and limits

* [Strings, arrays and loops](docs/SYNTAX.md) · [Errors, effects and contracts](docs/FUNCTIONS.md)
* [Numeric types](docs/SYNTAX.md#f32) · [Layouts](docs/LAYOUTS.md) · [Packages](language/packages/README.md)
* [Web and Node](docs/APPS.md) · [Media](docs/MEDIA.md) · [Native calls](docs/PLATFORM.md)
* [Loop performance](docs/PERFORMANCE.md) · [Profiler](docs/PROFILING.md) · [Debugger](docs/DEBUG.md) · [Chrome DevTools](docs/DEVTOOLS.md)
* [Parallel integer kernels](docs/CONCURRENCY.md) · [SQLite](docs/SQLITE.md)
* [Incremental builds](docs/INCREMENTAL.md) · [Ownership](docs/OWNERSHIP.md) · [Contracts](docs/CONTRACTS.md) · [Reducing failures](docs/REDUCTION.md)

Expect changes to the language and bytecode. Run trusted programs.
The Node and native hosts can use local files and system services.

## Verification

Run `bin/pengu make test` after building the native tools. The suite uses
Chrome, Playwright and Binaryen. Set `CHROME` to override the browser path.
For the game, local inference and web apps, see [the demo tests](demos/README.md#verification)
and [recorded results](demos/evidence/BUILD.md).

## License

[MIT](LICENSE). See [third-party notices](THIRD_PARTY.md) for the original
language license, fonts, geometry and dependencies.
