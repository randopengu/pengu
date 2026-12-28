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
