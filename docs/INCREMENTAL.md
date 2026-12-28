# Incremental checks and bytecode builds

    bin/pengu check tests/programs/incremental/app.pg --incremental
    bin/pengu check tests/programs/incremental/app.pg --incremental
    bin/pengu build tests/programs/incremental/app.pg --cache-dir ./cache -o ./app.pgi
    bin/pengu run tests/programs/incremental/app.pg --incremental --prove --jit

Use `--incremental` to select PENGU_CACHE_DIR or the checkout's .cache
directory. The `--cache-dir DIR` option enables the same mode at a particular
location. Use a private directory writable only by the developer or build
account. The local checksum detects partial writes or damaged entries.
Cache files are trusted local build artifacts.

[Pengu](../compiler/tokens.pg) tokenizes each changed source module and
returns import requests and reusable tokens. The cache namespace includes
the compiler image digest. The graph key covers the canonical root, module
paths, links and requested ownership mode. Content keys cover source text,
including whitespace. Changing a timestamp alone has no effect.

An exact hit reuses the linked program. The cache retains integer offsets
into the method directory and the instruction stream. The same
[encoder](../compiler/image-bytes.pg) writes the binary `.pgi` on a cache
hit and on a clean build. For projects consisting of ordinary
functions, [Memo](../compiler/memo.pg) first compares the source outside all
function bodies. When these declarations match, it compares the exact text
of each body and copies only unchanged instruction and local records. It
regenerates function headers, including source lines. An edit that changes
declarations invalidates body reuse.

The compiler takes the conservative path for strict ownership, layouts,
generic templates, closures, union types, instances, native kernels and
generated declarations. These projects can reuse tokens and full images.
On a changed graph it lowers the functions again. A cache hit still passes
through the program verifier and requested proof checks.

[The file adapter](../frontend/cache.pg) stores checksummed JSON using
atomic rename. The launcher reports parsed, reused and lowered counts
on standard error. Small one-off programs can be faster without caching.

Use `bin/pengu node tests/incremental.pg --root .` to check edits, concurrent writes, invalid
cache entries and root changes. The [timing harness](../tests/bench_incremental.pg)
compares seven runs each on a 21-module project with 401 functions. It uses
the installed compiler's frontend_ns. The measurements include source I/O,
compilation, verification and applicable cache I/O inside the command.
