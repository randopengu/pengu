# Pengu demos

Run the commands below from the repository root. The [language build](../README.md#native-tools)
works independently of this directory.

| Demo | What to try |
| --- | --- |
| [Frostline](frostline/README.md) | Play one 3D level in the browser, Node, the VM or the LLVM JIT |
| [Qwen Chat](qwen-chat/README.md) | Run Qwen3.5 locally on the CPU with your own model file |
| [Pengu Lab](lab/main.pg) | Edit a program offline and rebuild the compiler in a browser |
| [Score counter](web/main.pgx) | Mount a stateful component in a [PGX document](web/index.pgx) |
| [Nested components](counter/Counter.pgx) | Import a widget and compare it with a [typed counter](counter/TypedCounter.pgx) |
| [Station](station/station-v12.pg) | Simulate a supply depot and replay 128 scenarios |
| [Workers](workers/reduction.pg) | Compute a sum in parallel or [filter pixels](workers/pixels.pg) |
| [SQLite](sqlite/main.pg) | Insert a score with a prepared statement and read it back |
| [P3D](p3d/scene.pg) | Construct a scene or [trace a ray](p3d/bounce.pg) |
| [Files](files/files.pg) | Read arguments and write files from Pengu on Node |

## With Node.js 22.16 or later

```sh
bin/pengu make lab
bin/pengu node demos/lab/main.pg
bin/pengu node demos/workers/reduction.pg --stats
bin/pengu node demos/sqlite/main.pg
bin/pengu web demos/web/main.pgx --out demos/dist/component.html
```

Open `demos/dist/Pengu Lab.html` and change 18 to 24 in the first example.
The result changes from 42 to 48. **Rebuild compiler** checks that the
new compiler matches the bundled one byte for byte.

To build all three browser pages, run `bin/pengu make demos --web`. The
game opens from `demos/frostline/dist/Frostline.html`. On Windows see
[the portable commands](../docs/APPS.md#windows).

## With the native tools

Install the [native dependencies](../README.md#native-tools), including
SDL2, OpenGL and zlib for the game. Build the language first.

```sh
bin/pengu make
bin/pengu make demos
bin/pengu demo frostline --native
bin/pengu demo qwen-chat --native /path/to/Qwen3.5-4B-Q8_0.gguf
```

Each demo also builds separately. Qwen Chat needs no graphics libraries.
For a terminal chat through Node, use `bin/pengu demo qwen-chat --node MODEL`.
The model weights are separate.

## Verification

`bin/pengu make test-demos` runs the demo tests after the full demo build.
`bin/pengu make test --demos` includes the language tests as well. Both use
Chrome and Playwright. Linux window tests need [additional tools](frostline/README.md#verification).

[Build results](evidence/BUILD.md) · [Original recordings](evidence/README.md) · [Site build](site/README.md)
