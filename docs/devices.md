# Typed devices and vector operations

Pengu applications declare each device service using a type-checked method. The compiler emits an import by component and method for the web targets. The native image embeds a slot and one of a small set of signatures. The signature is verified when the image is loaded. See [the compiler](../compiler/ports.pg), [the runtime](../native/vm/ports.pg) and [the Qwen Chat declarations](../demos/qwen-chat/io.pg).

```pengu
component Input {
    host(256) function size():decimal;
    host(257) function read(offset:decimal,count:int,words:int[]):void;
}
```

The embedding application chooses the meaning of each slot. Slots 1–65,535 accept the existing integer ABI with 0–5 integer arguments and an integer result. Slots 256–65,535 additionally support the signatures below. Integers are 32-bit, longs 64-bit and decimals binary64.

| Parameters | Result | Native request |
|---|---|---|
| none | decimal | Number |
| decimal | decimal | Real |
| decimal | int | Integer |
| int[] | int | Words |
| decimal[] | int | Reals |
| bool, string | void | Check |
| decimal, int, int[] | void | Read |
| decimal, int, long[] | void | Packed |
| decimal, int, int, decimal[], decimal[] | void | Map |
| int, int, decimal[], decimal[] | void | Dispatch |

Pass a service callback and context to `Runtime.open` or `Executable.run`. The [dispatcher](../native/vm/device.pg) checks each request before it reaches the service. Calls fail if a required service is absent. Views resolve growable array handles and last only for the duration of the call. Map and Dispatch expose read-only input and writable output, and reject overlapping regions. Read and Packed bound the view by the requested byte count, rounded up to whole elements. A service is trusted code and must still validate offsets, sizes and the contents it provides.

## SQLite

The optional [SQLite service](../native/sqlite/service.pg) occupies slot 500
with the Words signature. Each instance owns its handles and disposes of
statements and connections on exit. The runner installs it with `--sqlite`.
Node uses its own scoped [SQLite imports](../platform/node/sqlite/index.mjs).
The application interface is the same [Pengu package](SQLITE.md) on both.

## Clock and file streams

The CLI reserves slots 501 and 502 for the [clock](../language/packages/clock)
and [file streams](../language/packages/streams). Embedders retain control
of the slots in their own callback.

* `Clock.now()` is a monotonic reading in nanoseconds. VM and LLVM read the
  operating system clock. Node uses `process.hrtime.bigint()`, and a browser
  uses `performance.now()`. Clock origins and precision can differ. Compare
  readings taken on the same host and in the same session.
* The native runner enables file streams for trusted programs with
  `--files`. This grants read and write access with the process's permissions.
  The Node host has file access already. An offline browser gets the clock
  only. Adding `--sqlite` grants a separate database capability.
* `Streams.open(path,mode,capacity)` accepts `r`, `r+`, `w`, `w+`, `wx` and
  `wx+`. Use an exclusive mode for a new output path. The default buffer is
  8192 bytes. Choose 1 through 1048576. Offsets are byte positions from
  zero through 9007199254740991. The native runner allows 256 open files
  per session and closes outstanding handles at exit. Use `finally` so
  pending application writes are flushed by `close()`.

```pengu
import {Streams} from "packages/streams";

component Example {
    function count(path:string):long {
        let file=Streams.open(path);
        let block=arrayFill(8192,0);
        let bytes:long=0;
        try{
            let n=file.readInto(block);
            while(n!=0){
                bytes+=n;
                n=file.readInto(block);
            }
            return bytes;
        }finally{file.close();}
    }
}
export {Example}
```

`readInto` returns the number of bytes written into the beginning of the
supplied array. After a short read the rest is unchanged. Reuse this array
when processing many chunks. `read(count)` returns a fresh array. Both
accept sizes up to 1 MiB per request. Execution fuel still applies to
buffer processing. See the [fixed-memory test](../tests/local-services.pg)
and [transfer program](../tests/programs/services/transfer.pg).

```sh
bin/pengu run tests/programs/services/clock.pg --vm
bin/pengu run tests/programs/services/stream-file.pg exercise --files --jit --args '["new-file.bin"]'
```

Clock samples use two low-word-first 32-bit integers. A file request uses
`[operation, handle, offsetLow, offsetHigh, ...data]`. Open carries a mode
index and UTF-16 path. Reads and writes use one unsigned byte per element.
The service validates sizes and returns the actual count. Read zero signals
EOF for a nonempty buffer. A negative result signals an error available
through operation zero.

## Compression and standard I/O

Slot 503 handles [compression](../language/packages/services.md#compression).
Node uses its built-in zlib. The VM and LLVM runner use the system zlib.
Both validate byte arrays and impose a 16 MiB limit on input and output.
For [ZIP files](../language/packages/services.md#zip-directory-and-selective-reads),
Pengu parses the directory, validates names, checks entry sizes and
verifies CRCs. Only DEFLATE needs the compression slot.

For trusted programs, `--stdio` connects [Stdio](../language/packages/stdio)
to the terminal or pipes. Slot 504 reads into an existing byte array of
length 1 through 65536. A short read is valid. Zero means EOF. Slot 505
writes UTF-8 text to stdout or stderr. A call to `Stdio.print` does not
add a newline. The Node host already provides these operations. A browser
does not expose a terminal.

The [MCP example](../tests/programs/services/mcp.pg) uses the same code
on all three runners. The native runner has a fixed memory and instruction
budget per invocation. Choose bounds appropriate for the conversation.
`--stdio` cannot be combined with `--args-stdin` or interactive debugging.

```sh
bin/pengu run tests/programs/services/compression.pg --vm
bin/pengu run tests/programs/services/zip.pg --jit --fuel 50000000
bin/pengu run tests/programs/services/mcp.pg --vm --stdio --fuel 100000000 --arena-mib 32
```

## Dot product

```pengu
component Simd {
    host function dotI8F32x32(data:long[],offset:int,x:long[],start:int):decimal;
}
```

This built-in needs no device. The compiler accepts matching `int[]` or `long[]` inputs. The first offset counts bytes and the second counts packed binary32 values. Both arrays store little-endian words. One call multiplies 32 signed bytes by 32 floats using four lanes, adds lanes 0 and 1 and lanes 2 and 3, then adds both pairs. Each operation rounds to binary32 and the returned result widens to binary64.

The [VM](../native/vm/device.pg) implements the scalar operation. [LLVM](../native/jit/vector.pg) and [WebAssembly](../compiler/wasm/simd.pg) use vectors with the same accumulation order. All three reject out-of-bounds windows and handle unaligned starts. Run `bin/pengu make test-chat` to exercise them.

## One-shot applications

[Executable.prepare](../native/vm/executable.pg) accepts a public zero-argument entry returning `int`. It verifies and compiles the reachable code once. Each `Executable.run` gets an independent bounded heap and the original initialized state. Close the entry after all workers have joined. Programs needing persistent transactional state can use [Runtime.open](../native/vm/runtime.pg), `begin`, `invoke` and `commit`.
