# Pengu program images

A `.pgi` file contains a compiled program, including the methods imported
from other source files. The VM interprets its bytecode. The JIT uses the
same verified instructions to generate machine code.

```sh
bin/pengu build tests/programs/hello.pg -o hello.pgi
bin/pengu run hello.pgi main --vm --stats
bin/pengu run hello.pgi main --jit
bin/pengu check hello.pgi
```

## What a run reads

The loader reads the directory first. It resolves the entry point, lifecycle
methods and effects, then follows calls found in the bytecode. A call through
a function value includes the closures with a matching signature. A conditional
call can bring in a method even if this run skips the branch.

Each required section is read once. Several methods can share a section.
Only the selected bodies are decoded into instructions. The verifier checks
the program schema, validates these bodies and checks that the call graph
has no edge into a deferred method. This all happens before the entry runs.
The runtime can then release the temporary word buffers.

`pengu check FILE.pgi` verifies the entire file. Use it to detect errors in
unused bodies. The native inspection commands also decode every method.
A successful run of a single entry only covers its selected code.

Use the `runtime` object in the JSON printed to standard error by `--stats`
to see what the loader fetched.

| Field | Meaning |
| --- | --- |
| `image_bytes` | Whole file size |
| `image_index_bytes` | Fixed header and encoded directory |
| `image_bytes_read` | Header, directory and code ranges read by this loader |
| `image_sections_loaded` / `image_sections` | Fetched sections and total sections |
| `image_methods_decoded` / `vm_total_methods` | Decoded bodies and total methods |

These counts measure the loader's byte ranges. The operating system may
cache pages or read ahead. Hashing a file for a build or profile is separate.

## Binary layout

The file starts with a 12-byte header. Integers in the header are little-endian.

| Offset | Bytes | Contents |
| --- | --- | --- |
| 0 | 3 | ASCII `PGI` |
| 3 | 1 | Version `05` |
| 4 | 4 | Encoded directory size in bytes |
| 8 | 4 | Decoded directory length in 32-bit words |
| 12 | variable | Directory followed immediately by the code sections in order |

Each directory and code word uses the shortest unsigned LEB128 encoding of
its 32-bit bit pattern. The high bit of a byte signals another byte.
For example, 128 is `80 01` in hexadecimal and signed −1 is `ff ff ff ff 0f`.
A string has a count followed by that many UTF-16 code units, each encoded
as a word. A long or double constant carried as two words has the low word
first. Encoded ranges must end exactly at the declared boundaries.

The directory begins with the ownership flag, initial record declarations,
globals and total method count. Each section gives its method count, code
size in words and bytes, and the shared prefix of its method names. Methods
have consecutive IDs across sections. A method entry contains its name
suffix, signature, source and contract information, body length in words,
layout length, instruction count, local types, defaults and any ownership
metadata. The directory ends with additional type declarations, closure
signatures and targets, function flags, lifecycle and effect registrations.

The [linker](../compiler/sections.pg) opens a new section when a module or
owner changes, after 128 methods, or before adding a method that would
exceed 32,768 code words. A larger method gets a section of its own. The
linker never splits a method. [ImageLimit](../compiler/image-limit.pg)
defines the budgets. They include a 524,288-word section limit, a
2,097,152-word directory limit and a
16 MiB encoded file limit. The verifier also bounds methods, instructions
and verification work.

The [writer](../compiler/image-bytes.pg), [range reader](../native/image/range.pg)
and [directory parser](../native/image/directory.pg) implement the format.
A [fixed byte fixture](../native/tests/binary.pg) describes one complete
program independently of the compiler. The browser's `compileProject` with
`target: 'bytecode'` returns the same bytes as a `Uint8Array`.

## Global state

A program can declare up to 4096 component state fields across all its
modules. The frontend diagnoses an excess with `PGB404`. Native image
readers and the verifier apply the same limit before execution. The
WASM backend counts its own runtime globals separately. This limit does
not change the binary PGI format or the per-method local variable limit.
