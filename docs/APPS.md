# A Pengu program on Node or the web

## A web component

A template can consist of a single line.

```html
<pengu-root></pengu-root>
```

Save a component in `main.pgx`.

```pengu
component Score {
    state { hits:int=0; }
    function hit():void {this.hits++;}
    render {
        <button on:click={this.hit}>{"Hits: "+this.hits}</button>
    }
}
```

Run `pengu web` in that directory and open `dist/index.html`. Pengu compiles
the component to WebAssembly and embeds the runtime, styles and code in
one offline page. Put the surrounding markup and a `style` block in
[`index.pgx`](PGX.md). If no template exists the builder supplies a root.
An existing `index.html` or sibling `main.css` also works. Specify alternate
files with `--style`, `--template` and `--out`.

Each root gets independent state. Set `component="Score"` to choose a
specific render function. The default is the first exported view. Existing
content outside the roots stays in place. The browser bindings update a
root on Pengu events. No page-specific JavaScript is required.

Try [the complete score example](../demos/web/main.pgx).

```sh
bin/pengu web demos/web/main.pgx --out dist/score.html
```

## A Node program

```pengu
import {IO,Process} from "packages/node";

component Hello {
    function main():void {
        let args=Process.args();
        let who=args.length>0?args[0]:"world";
        IO.writeText("hello.txt","Hello "+who);
        IO.print(IO.builtText("hello.txt"));
    }
}
```

```sh
pengu node main.pg -- "Pengu"
pengu node main.pg Hello_main --root . --out build -- "Pengu"
```

The launcher discovers a unique exported `main`. Use `Component_function`
to choose another zero-argument entry. Pass a prebuilt `.wasm` instead of
a source file to skip compilation. The [Node package](../language/packages/node/index.pg)
includes file operations, UTF-8, compression, process streams, arguments,
JSON fields, SHA-256 and access to the installed compiler.
[SQLite](SQLITE.md) and [parallel batches](CONCURRENCY.md) share this host.
Use `--stats` to print worker counts to standard error.

Inputs resolve relative to the source directory or `--root`. Outputs are
relative to `--out`, which defaults to the project's `dist` directory.
Processes receive an argument vector and run in the project directory.
Use `Process.run(program, args, text)` for a string on standard input.
`Process.fromFile(program, args, path)` opens an existing file as standard
input, waits for the child and closes the descriptor. Both return the exit
status, standard output and standard error.
Use trusted local code. The Node runner can access the local filesystem
and launch programs. Path checks on build outputs provide no isolation. Browser pages do not expose Node services.

### Async programs and process state

See [awaiting I/O](CONCURRENCY.md#awaiting-io-on-node) for an executable
example. Import only the Node packages you need.

* `packages/node/runtime.pg` exposes `NodeProcess`. Its `argv()` includes
  the Node executable and guest path before the arguments after `--`.
  `Process.args()` keeps returning only the arguments after `--`.
  `env(key)` distinguishes a missing key (null) from an empty string.
  Writes affect the host process, including the final exit code.
* `packages/node/input.pg` exposes UTF-8 input, terminal mode and
  synchronous zero-argument readable handlers. They run while the host
  owns the program. Closing the instance removes its subscriptions and
  restores any raw-mode change. `timing.pg` exposes the process timeline
  and memory samples. `intl.pg` and `text.pg` expose segmentation and
  Node UTF-16 operations, including isolated surrogate code units.
* `packages/node/events.pg` supplies `NodeEvents.on`, `once`, `off`,
  `listeners`, `removeAllListeners`, `emit` and `emitWarning`. Use these for
  process events with one Error argument. `listeners` returns a snapshot of
  type `((Error)=>void)[]`. Function identity works for named methods and
  closures. An event handler is synchronous and can run during an await.
* `packages/node/errors.pg` supplies `Error`, `Unknown` and `NodeError`.
  Read `name`, `message`, optional `stack` and opaque `cause`. Use
  `NodeError.kind` and `NodeError.isError` to narrow a cause before reading it.
  The CLI drains scheduled warnings and removes its subscriptions on exit.
  When embedding, call `await app.drain()` before `app.close()`. A custom
  `emitter` option on `nodeProgram` isolates synchronous event delivery.
* `packages/node/modules.pg` supports lazy loading of other generated
  Pengu modules. `NodeModules.open(name,digest,initializer)` reads
  `pengu_modules/<sha256>.pg` beside the entry file, verifies the actual
  source bytes and compiles them with this SDK. Initialization runs once
  per module name and application. An empty digest is an unresolved
  dependency and fails on load. Deploy the accompanying `pengu_modules`
  directory beside the entry even when running a prebuilt Wasm file.

The typed import ABI for generated callers uses `NodeLink.sync_<signature>`
and `NodeLink.async_<signature>`. The first letter specifies the result,
followed by the argument types, using `v` for void, `s` for string, `n` for
decimal and `b` for bool. The first two parameters are the module handle
and exported entry name. Each instance has a separate memory. Strings are
copied across the boundary. Async calls use `async wasm function`.
The loader accepts Pengu modules only and never evaluates TypeScript.

## A media application

[The Frostline template](../demos/frostline/index.pgx) uses the same
one-line root. The [media manifest](../demos/frostline/media.json) names
the program, shaders, resource file and optional touch controls. The SDK
provides a canvas, WebGL 2, Web Audio, timing, physical key codes and
pointer events. The application implements [Session](../demos/frostline/src/session.pg)
in Pengu. Windowed Node and the browser consume the exact same module.

```sh
cd demos/frostline
../../bin/pengu web --media dist/media.json --template index.pgx --out dist/Frostline.html
../../bin/pengu node --media dist/media.json
```

Build those inputs first using [the game guide](../demos/frostline/README.md).
A desktop application also needs the native media device for its OS.

## Check it

Run `bin/pengu node tests/sdk.pg --root .` with Playwright and Chrome installed. It
builds pages in a temporary directory, tests separate roots offline and
checks argument quoting, child processes, binary copies, output paths and
worker threads. The SDK lives in [platform/node](../platform/node),
[platform/web](../platform/web) and [platform/media](../platform/media).

## Windows

Use Node.js 22.16 or newer in Command Prompt. Start in the repository root.

```bat
pengu.cmd self-test
pengu.cmd make demos --web
pengu.cmd demo frostline --browser
```

The last command opens the local page. You can also open
`demos\frostline\dist\Frostline.html` directly. An earlier Windows 11 run covered Node and
the browser. The native window instructions cover macOS and Linux.
