# Pengu media interface

Use `import { Media } from "pengu:media";` in a Pengu module. The
[declarations](../platform/media/media.pg) assign a stable operation number
and a checked signature to each service. A function takes up to five signed
32-bit arguments and returns one signed 32-bit value. Host code owns device
handles and validates byte ranges into the resource pack.

    import { Media } from "pengu:media";
    component Screen {
        function clear():void {
            Media.viewport(0,0,Media.screenWidth(),Media.screenHeight());
            Media.clearColor(12,35,61);
            Media.clear(1);
            Media.present();
        }
    }

The caller must have opened a window first. The media provider is installed
by the application. The plain runner provides no media device. No arbitrary
shared library entry points are resolved from user source.

| Path | How a Pengu operation reaches a device |
|---|---|
| VM | A registered intrinsic invokes the provider bound to the current session |
| AOT | Linked callbacks run the precompiled game through the same media provider |
| LLVM | Generated code calls the registered host symbol using the same provider |
| Node | The WASM module imports Media functions bound to the Pengu Node-API library |
| Browser | WASM imports reach WebGL 2 and Web Audio, with DOM input and browser scheduling |

The [native entry](../platform/media/main.pg) loads the verified
`client.pgi` image once. It calls `enter()` and schedules `pump()` until the window
closes. It checks which execution tier ran each callback. The [session](../native/vm/runtime.pg)
holds a device callback and an opaque context for the life of the window. A missing provider or an unknown operation fails.

The [Node launcher](../platform/node/media.mjs) uses the same
window loop and bindings from [the device library](../platform/media/node.pg).
The library opens SDL2 and OpenGL, copies checked resource segments, compiles
GLSL, submits low-level GPU operations, mixes PCM clips and captures PNGs.
The launcher and the device library receive no game state array.
`ratio` and `multiply` pass rounded float32 bits across the integer interface.
The desktop host validates the profile and reads filenames from
[media.json](../demos/frostline/media.json).

## Linked desktop builds

Run these commands from the SDK root with a prepared game directory. It
must contain the manifest, the program image it names and its assets.

```sh
bin/pengu make media --aot "$GAME" "$GAME/client.pgi"
"$GAME/pengu-window-aot" --manifest "$GAME/media.json" --aot
```

The [builder](../tools/build/media.pg) compiles the verified `enter` and
`pump` call graphs to native objects using the LLVM path. Both entry points
must take no arguments and return an int. Worker kernels are unsupported.
The [linked host](../platform/media/linked.pg) defaults to AOT. It checks
the image byte for byte against both linked copies before running any game
code. Rebuild the executable when the image changes. The same binary can
also select `--jit` or `--vm` with the supplied program image. It retains
the runtime dependencies for those modes, including LLVM.

## Frame memory in WebAssembly

Single-threaded programs importing `pengu:media` expose
`__pengu_collect()`. [The session adapter](../platform/media/session.mjs)
calls it between callbacks, before `step`, `advance` and `pump`. The
[collector](../compiler/runtime/frame.pg) follows typed state references
and compacts the live objects after 8 MiB of new allocations. Static text
remains in place. Collection needs scratch space in the same 256 MiB
memory. The collector skips a pass if the used heap exceeds one quarter
of the available space. Keep individual callbacks and persistent data
within that budget.

Call these entry points with scalars only. Reacquire `session.words()`
after each callback and copy any data the host needs to keep. A raw host
can call the export between completed callbacks while no guest stack or
host-held pointer is live. Collection does not run during a callback.
See [the alias, cycle and growth tests](../tests/media-heap.mjs).

## Ownership in Frostline

[Session](../demos/frostline/src/session.pg) creates and owns the application
record. [Client](../demos/frostline/src/client.pg) drives desktop timing and
sound and coordinates rendering. [ControlsMap](../demos/frostline/src/controls.pg)
interprets device events. [Assets](../demos/frostline/src/assets.pg) checks the
game resource format, uploads meshes and textures and addresses the sounds.
[Renderer](../demos/frostline/src/renderer.pg) computes the viewport and camera,
selects render passes, sets uniforms and submits triangles. The [shader
compiler](SHADERS.md) checks Pengu source and produces GLSL for the driver.
A small [Pengu controller](../platform/media/web/player.pg) schedules fixed
steps and adjusts resolution. [Controls](../platform/media/web/controls.pg)
tracks touches, movement and focus. JavaScript delivers DOM events and calls
the browser's graphics, pointer lock, fullscreen and audio APIs.

Run `bin/pengu node demos/frostline/tools/inspect-graphics.pg --root .` to count static imports and direct
calls by name. The shared browser and Node module contains both desktop and
web entry points. A count in the module doesn't mean that each path executes
every operation. The actual desktop replay logs include counts of executed
media operations and the recorded execution tier.

## Loading a browser game

The [page builder](../platform/web/media.pg) emits a progress indicator
inside `<pengu-root>` ahead of the inline module and asset data. Set
`web.loading` in the media manifest to label the indicator. The SDK uses
the title when the label is absent. The indicator stays visible through
decompression and WebGL setup. The first paint removes it. A startup
error replaces it with an alert.

The [streaming test](../demos/frostline/tests/loading.pg) sends 4 KiB of
Frostline, checks the indicator with the rest of the response withheld and
then delivers the remaining bytes. It covers normal and failed starts.

## Loading large scenes

The payload starts with a little-endian 32-bit length and a zlib stream. The
length counts decompressed bytes and must be between 1 and 268435456. Offsets
passed to Media address this unpacked data. The [web packer](../platform/web/media-file.pg)
streams the payload into the HTML in 196608-byte blocks. A full block has
no Base64 padding, so only the final block can add padding.

Set `arenaMiB` in the desktop manifest for clients with large persistent
state. The native runtime uses this limit for the transaction arena and
snapshot storage. It defaults to 2 MiB and accepts integers from 2 to 32.
The packed scene has its own size limit.

## Indexed and instanced meshes

Upload the vertex buffer first. [Instances](../platform/media/instances.pg)
validates the following operations on the native device. WebGL 2 accepts
the same units.

| Operation | Arguments and lifetime |
|---|---|
| `instanceBuffer(stride, capacity)` | Allocate once. Use a stride of 4 through 252 bytes, divisible by four. Total storage is limited to 16 MiB. |
| `instanceAttribute(slot, size, offset)` | Assign 1 to 4 float32 components to a slot from 1 through 15. The byte offset is four-byte aligned and relative to a record. |
| `instanceRange(offset, count)` | Append whole records from the payload at a byte offset. Several ranges can feed the next draw. |
| `drawInstances(first, count)` | Draw a vertex range once for each queued instance and consume the queue. |
| `elementBuffer(offset, count)` | Upload one array of little-endian uint32 indices from a payload byte offset. Each index must address a vertex. |
| `indexedTriangles(first, count)` | Draw a range measured in indices. |
| `indexedInstances(first, count)` | Draw that index range for every queued instance and consume the queue. |
| `floatTexture(unit, width, height, offset)` | Create a single-level RGBA32F lookup texture with clamp and nearest sampling, using a payload byte offset. |

## One explicit save slot

Set `saveId` to a string matching `[a-z0-9][a-z0-9_-]{0,47}` to opt in.
Replays and manifests without a valid identifier have no slot. Desktop
editions share `~/.pengu-media/<saveId>.pgs`. The browser stores Base64 at
`pengu-media:<saveId>` in local storage. The browser origin controls access.

1. Call `saveBegin(n)` with 1 to 16384 words. Call `saveWrite(word)` exactly
   that many times, then `saveCommit()`. Check for 1 after each operation.
   Desktop commits replace the previous file with a completed temporary file.
2. Call `saveLoad()` to validate a packet. A positive result is the word
   count, zero means no file and -1 indicates a failure or unavailable slot.
3. Read indices 0 through count minus one with `saveRead(index)`. Validate
   application versions and invariants before replacing live game state.

The packet contains four ASCII bytes `PGS1`, a uint32 word count, a uint32
CRC-32 of the body and the signed int32 words. All integers use little-endian
order. See [the cross-runtime test](../tests/media-save.mjs) for examples.
