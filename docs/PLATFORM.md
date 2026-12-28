# Native calls and graphics

The term native occurs at three boundaries. The direction of the call matters.

## A Pengu guest calls a registered function

    bin/pengu build tests/programs/abi/native-probe.pg --target wasm-host -o probe.wasm
    env -i PATH= "$PWD/bin/pengu-wasm" probe.wasm --invoke NativeProbe_main

The result is 42. See [the probe](../tests/programs/abi/native-probe.pg) and
[the original declaration](../language/packages/math/native.pg). For instance,
`wasm function gcd(a:int,b:int):int;` inside NativeMath is compiled to an
import named pengu.math.v1.gcd. The Pengu compiler checks four signatures in
[Bindings](../compiler/bindings.pg). The [Pengu host](../platform/wasm/README.md)
[provides these functions](../platform/wasm/native_math.pg) to WAMR.
The integer entry point in the probe checks both decimal results internally,
as the command-line --invoke interface accepts i32 arguments.
This is a versioned interface. An arbitrary library symbol is rejected.

## A native application calls Pengu

The [native runtime](../native/vm/runtime.pg) loads a verified image
and calls its entries. For example, [pengu-stream](../native/app/stream.pg)
loads the selected image, calls slots once and executes frame on each tick.
The native compiler has a set of built-in operations such as
[bridgeF32Sqrt](../native/vm/numbers.pg). A bare SDL_Init call and an
extern declaration are outside the current source profile. A JIT entry with
the C calling convention is an internal execution mechanism.

## Media bindings

[Media](MEDIA.md) connects Pengu calls to SDL2 and OpenGL on desktop and
to WebGL 2 and Web Audio in a browser. VM and LLVM execute inside the
window process. The Node process loads a [Node-API library written in Pengu](../platform/media/node.pg). The
separate `pengu-stream` process is used by headless tests.

In the [recorded build](../demos/evidence/README.md), the Frostline WebAssembly
module contains 166 direct calls to 46 distinct Media imports. These
are counts in the binary. A particular frame can execute each call
zero or many times.

After building the native tools and game, run these checks from the root.

```sh
bin/pengu node demos/frostline/tools/inspect-graphics.pg --root .
bin/pengu node tools/check-native-calls.pg --root .
```

The second command builds the WAMR probe and checks the
[intrinsic example](../tests/programs/native-intrinsic.pg). The VM calls
`bridgeF32Sqrt`. [LLVM](../native/llvm/intrinsics.pg) emits
`llvm.sqrt.f32`. Both produce 42 for the input 1764. The check also
tries a bare `SDL_Init` call and an extern declaration to ensure that
the compiler rejects both.
