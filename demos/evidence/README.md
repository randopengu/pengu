# Reproducing the Pengu demo

See [the current build](BUILD.md) for the Pengu implementation of the runtime.
The measurements below describe the December 2026 recording build at `bde90d1`.
See the
[build instructions](../../README.md) and [Frostline test suite](../frostline/README.md#verification).

## Regression checks

The [browser checks](../frostline/tests/web.pg) and desktop tests
compare game state across runtimes. Each reference covers 2,184 records
of 4,675 little-endian signed 32-bit integers. Transport length prefixes
are excluded. GPU output can vary across drivers.

| Fixture | SHA-256 of the states |
| --- | --- |
| Mission | `fc8c41876db8fdf13b05de455322d8d715e7b92b9ded37d5d9b2010d6a5e426a` |
| Variant | `2f285b40daa9f3702fbe0ae935fa2efebbc6c6683312210a965fa8f838b1a70a` |

## Platforms

| Machine | Checks |
| --- | --- |
| macOS, Apple M4 Pro, Node 22.23.2 | Native tools, self-build, VM, LLVM, Node and Chrome. Both replays and the offline compiler |
| Linux x86-64, Node 22.22.3 | Native tools, self-build, VM, LLVM, Node and Chrome. Both replays. Window controls and captures on one driver |
| Windows 11, QEMU/KVM, Node 22.23.2 | Portable Node tools, the original replay in Node and Chrome, desktop and touch input in Chrome, both replay digests in Edge |

The earlier Chrome checks on Windows preceded the loading indicator and a
shader identifier rename for Apple drivers. We used the recorded offline HTML
for the two Edge runs. We did not test a native Windows host.

## Four recordings

[Watch the complete mission](https://randopengu.github.io/pengu/four/).
We captured the original input file once in each environment. Its first line
is the title screen. Each subsequent line advances the game by one tick.
The main demo cuts from the full-screen view at tick 1,459 to the four
recordings at tick 1,460. The last frame of the excerpt is tick 2,059.

| Position | System | Execution | Graphics |
| --- | --- | --- | --- |
| Top left | Windows 11 in QEMU/KVM | Edge 159, WebAssembly | WebGL 2, ANGLE, Direct3D 11 WARP |
| Top right | macOS on Apple M4 Pro | LLVM JIT | OpenGL 4.1 |
| Bottom left | Linux x86-64 | Pengu VM | Mesa OpenGL 4.5, llvmpipe |
| Bottom right | macOS on Apple M4 Pro | Chrome 159, WebAssembly | WebGL 2, ANGLE, Metal |

The browser captures matched the original state digest above. We checked
the game mode, health and kill count in the desktop capture logs against
the same reference at all 2,184 ticks. The byte-for-byte test of the desktop
runtimes runs separately. The videos play at 60 ticks per second regardless
of how long each machine took to render a frame. All four views share one
track of game sound effects.

During the second Windows check, Edge failed to create
a fresh WebGL 2 context with WARP after the recording session. We ran
that check with SwiftShader and obtained the second digest above.

On Linux the desktop window paths produced identical captures at 39 mission
checkpoints and seven portrait frames on the same driver. The controls
check covers movement, firing, changing weapons, pausing and restarting.

## Recording build artifacts

The [bootstrap](../../docs/BOOTSTRAP.md) compared three successive bytecode
images. The 170,327-byte WebAssembly compiler had no imports and produced
an identical copy of itself. The suite included 230 Rust unit tests,
32 diagnostic comparisons and six invalid imports.

| File | SHA-256 |
| --- | --- |
| `bin/pengu-compiler.pgi` | `a4c7695eb7d5b06936e7c33e89185b7517b3dc308c872236013caaa1e116f032` |
| `bin/pengu-compiler.wasm` | `ff653fe470f5a25575442f1925e2de6b47582f5e7ccb1d4c85452cf0e5c94ef9` |
| `demos/frostline/dist/client.pgi` | `ce798367ace7784e87236099a000f2988d0a7c188c24ba2ca7e4f7aefe0af3e7` |
| `demos/frostline/dist/client.wasm` | `2e9abe4317ad27f1a4c97f726233c95325f83879aefffc075a65450cf9c7b62c` |
| `demos/frostline/dist/Frostline.html` | `050e068f8c218a32904b285157821714f6a4ef17c654fc981524802303234465` |

## A short inference check

[Qwen Chat](../qwen-chat/README.md) ran Qwen3.5-4B Q8_0 on the CPU in Node and LLVM
on macOS and Linux. We asked “Name the capitals of France, Italy and Japan.
Use one line separated by commas.” All four runs produced the same five
output IDs, `[57590, 11, 21047, 11, 25358]`, decoding to “Paris, Rome, Tokyo”.
This is a single prompt with one set of weights. The model is distributed separately.
