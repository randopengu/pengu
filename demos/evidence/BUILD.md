# Rebuilding Pengu

The [recordings](README.md#four-recordings) use an earlier runtime. This
build uses Pengu for the compiler, VM, LLVM code generator and native hosts.

## Language only

A checkout without the `demos/` directory supports these commands on
Apple Silicon and Linux x86-64 with the [build dependencies](../../README.md#native-tools).

```sh
bin/pengu self-test
bin/pengu make
bin/pengu make test
```

The portable check starts from [WebAssembly](../../bin/pengu-compiler.wasm).
For the [native build](../../docs/BOOTSTRAP.md), an existing
[bytecode image](../../bootstrap/seed.pgi) compiles the current sources.
Stages 1, 2 and 3 produce identical bytecode. The last stage uses LLVM.
The new WebAssembly compiler has zero imports, reproduces both formats
and returns 42 from the test program.

| Artifact | SHA-256 |
| --- | --- |
| `bin/pengu-compiler.pgi` | `4c0030b692df8c8b8c761904cfd992fdb3c0f2533268d4c4a564600a59b83734` |
| `bin/pengu-compiler.wasm` | `ac1ddc35107ba468d9202e0a6eb613a8e0a217acd00b9f718bdc826abd109e94` |

## Demos

```sh
bin/pengu make demos
bin/pengu make test-demos
```

These hashes refer to the current macOS and Linux build. The Windows
[portable commands](../../docs/APPS.md#windows) were tested with an earlier
build on Windows 11, in Node, Chrome and Edge.

| File under `demos/frostline/dist/` | SHA-256 |
| --- | --- |
| `client.pgi` | `ce798367ace7784e87236099a000f2988d0a7c188c24ba2ca7e4f7aefe0af3e7` |
| `client.wasm` | `5b57a744dfeac05042943fe0d7033acd62937cd5a3c2788c90dfa2a19736b944` |
| `sector.fst` | `08125f29bf219f8b0941b94e500ba2d2150d9d66b860eba22fcec526184f821c` |
| `Frostline.html` | `c9d82e24ccaeda626a3eb96a9329a5b93adca4030dc5d690efa669247960fca7` |

The two [replay digests](README.md#regression-checks) are unchanged. Each
test covers 2,184 ticks. Graphics depend on the driver.

## Qwen Chat

The current [Node CLI](../qwen-chat/chat.pg) and native CLI returned the
same 2,234,880 binary32 values for nine input tokens on Qwen3.5-4B Q8_0.
The complete score file matched the earlier JavaScript host. Its SHA-256
was `7ad636274fe8b5198b3b5b45ef676562dfc07a6d09af17e1aa566a6c3ced0d6e`.
The [reference test](../qwen-chat/tests/reference.pg) records the input IDs
and checks a fresh first step after resetting the model.

In a separate earlier run with the [capitals prompt](README.md#a-short-inference-check) on an Apple M4 Pro,
the previous native host and the new one used the same 37 input IDs,
four workers and the [Q8_0 file](../qwen-chat/README.md#node-cpu).
We compared 248,320 output scores at each input position. All 9,187,840
binary32 values matched byte for byte across the two files. The SHA-256
of the 36,751,360 bytes was
`34a876cbad05a483bb377ad4e7c658fca23fdca2a82583bcd56ca98241d16757`.
This checks one prompt and one set of weights. See the
[comparison command](../qwen-chat/README.md#reproduce).
