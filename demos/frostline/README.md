# Frostline · Sector 07

A single-player 3D shooter written in Pengu. Collect two power cores,
defeat the Warden and enter the relay hall. The bridge has two levels.
Use the launch pads to reach the roof. If you miss the second jump, the
rear pads on either flank send you back to the bridge.

There are 16 opponents. Three named rivals, Rook, Kite and Vex, move,
strafe, jump, fire and use launch pads. They run locally. This demo has
no network multiplayer.

[Play in your browser](https://randopengu.github.io/pengu/frostline/) · [Watch the portrait](https://randopengu.github.io/pengu/frostline/#intro) · [Watch on four screens](https://randopengu.github.io/pengu/four/)

## Build and play

From the root of a [built checkout](../../README.md) run the following.

```sh
bin/pengu make frostline
bin/pengu demo frostline --native
bin/pengu demo frostline --vm
bin/pengu demo frostline --node
bin/pengu demo frostline --browser
```

For a web-only build, use `bin/pengu make frostline --web`. Open
`dist/Frostline.html` in a browser with WebGL 2 and DecompressionStream.
The file is self-contained. Add `#intro` to its URL to start the portrait.
Use a landscape viewport on a phone.

Desktop modes need SDL2, OpenGL 3.3 core or newer, zlib and a graphical
session. macOS requests OpenGL 4.1 core. For an Apple Silicon local app run
`bin/pengu make mac-app`. It creates an ad-hoc signed
`dist/Frostline.app` linked to the local LLVM and SDL2 libraries.
This bundle is for the build machine.

| Action | Controls |
|---|---|
| Watch or skip the portrait on the title screen | C |
| Start or resume | Enter, E or click |
| Move, sprint, jump | WASD, Shift, Space |
| Aim | Mouse or arrow keys |
| Fire | Left mouse button or left Ctrl |
| Switch weapon | 1, 2, Q, right mouse button or wheel |
| Reload, restart from pause | R |
| Pause | P or Escape |
| Fullscreen, mute | F, M |
| Toggle traced lighting | T |
| Toggle the three visual layers together | V |
| Surface relief, shafts of light, particles | J, K, L |

Touch the left side to move and drag on the right to aim and fire.
Use the four buttons to jump, switch weapons, reload and pause.

## One game, two compiled files

| Mode | Input | Runtime |
|---|---|---|
| Native | client.pgi | LLVM JIT in the SDL2/OpenGL window process |
| VM | client.pgi | Pengu bytecode interpreter in the same window host |
| Node | client.wasm | V8 WebAssembly with the shared Node-API media device |
| Browser | client.wasm | WebAssembly with the SDK's WebGL 2, Web Audio and input bindings |

`--self` is a VM alias. `--native --frontend pengu` explicitly selects
the same compiler. All modes start at [Session](src/session.pg). Pengu
runs simulation at 60 Hz. [ControlsMap](src/controls.pg) maps physical
keys for both desktop and browser. The renderer submits commands through
the [media interface](../../docs/MEDIA.md). The [desktop host](../../platform/media/main.pg) is written in Pengu.
The [shader compiler](../../docs/SHADERS.md) builds the [GPU programs](shaders)
from Pengu and checks their stage interfaces. OpenGL and WebGL compile the
generated GLSL on the device. The [PGX template](index.pgx) supplies the root.
The [SDK](../../docs/APPS.md) includes the browser and Node adapters.

[The build](tools/build.pg) creates the module, bytecode, shaders and frame
layout. [The asset compiler](art/build.pg) builds geometry, materials,
light data, HUD and PCM audio. [P3D](../../language/packages/p3d) supplies
geometry, collision, shading, ray acceleration and strand motion.
The game build and its replay verifier run as Pengu programs on Node.
There is no application-specific JS launcher, C++ host or Python asset step.

The main pass rasterizes geometry. The fragment shader traces selected
reflections and visibility rays through a bounding volume hierarchy. It
also tests moving targets and doors. This is a hybrid renderer. The
[portrait](art/hero/README.md) uses CC0 head and eye geometry, with
procedural equipment and hair. Curved guide strands are rendered as
ribbons with eight independently driven groups of wind motion.

## Verification

Run the game tests from the repository root.

```sh
bin/pengu make test-frostline
bin/pengu node demos/frostline/tools/inspect-graphics.pg --root .
```

Install test dependencies with `cd language && npm ci --ignore-scripts`
and set `CHROME` if needed. Linux window checks use Xvfb, xdotool, Openbox,
wmctrl, xauth, ImageMagick and a software OpenGL driver.
[The mission](tests/mission.pg) checks every 4,675-word state across
2,184 ticks. The successful run ends with 16 kills, 95 health and 71 armor.
[Encounter tests](tests/encounters.pg) also verify both missed-jump recovery
paths and close contact with the Warden. The browser replays the same
inputs, checks the frame digest and renders 39 tagged views. Linux
compares those captures and seven intro frames across desktop modes
on the same GPU driver. Screenshots can differ between drivers.

Headless programs read one line of three signed integers per tick,
`buttons dx dy`. Use `--headless --json` for named fields or
`--headless --raw-json` for words. The binary stream prefixes each frame
with its little-endian word count. A [replay](tests/mission.trace) can
include a fourth field naming a PNG capture.

Both hosts use [Inspect](tools/inspect.pg) and the generated layout schema
to render named JSON. The VM and LLVM modes load `inspect.pgi` in a separate
session. Node loads `inspect.wasm`. After the desktop build, all native
output formats run without Node.
