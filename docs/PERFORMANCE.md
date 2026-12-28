# Array and loop performance

Use [the profiler](PROFILING.md) to find a costly function. Measure elapsed time
again without instrumentation after changing it. The compiler selects the paths
below from the operations in the loop. They require no source annotations.

## WebAssembly

Node and browser builds share the same scalar optimizations.

- Inside loops, an append that fits the current allocation updates the logical
  length and stores the value directly. Growth goes through the runtime. A pop
  checks for an empty array before reading the final element. The receiver is
  resolved after argument evaluation, so an argument can resize an alias.
- A small innermost loop can keep up to four array addresses and lengths in
  locals. The pass requires stable receiver locals and excludes calls, resizing
  and other operations that could invalidate the views. A speculative lookup
  checks every address against linear memory. If a lookup fails, the original
  access still determines whether and where a fault occurs.
- For a counted loop, the compiler can check a window of neighboring indices
  before entering the body. The recognized form uses one increasing index, an
  optional invariant offset and fixed shifts. The guard accounts for the
  smallest and largest shift on each array. A negative invariant offset
  keeps the checked path even when the last subscript would fit.
  The optimized loop executes four iterations in source order, including
  each original increment. The scalar loop handles up to three remaining
  iterations and the entire range on a guard miss. Unrolling can increase
  module size. The generated code uses ordinary scalar WebAssembly.
- A counted loop with one push or pop can check the required space or
  element count before the first iteration. Each push or pop still updates
  the shared length at its original point, preserving changes before a trap.
  Reads from another array before a push can reuse a view only if they fit
  its initial length and the push cannot grow the backing store. A pop
  leaves other array accesses checked. A loop that removes elements can
  keep the length for the same receiver in a local.
- Short, pure choices in loops can use WebAssembly `select`. A conditional
  store to one integer or boolean local can select between the computed value
  and the previous local. Calls, indexing, division and other potentially
  observable operations keep their conditional evaluation.

### Optional SIMD128 output

A WebAssembly build keeps the portable scalar path by default for ordinary
integer loops. Use `--simd` when the target engine supports WebAssembly SIMD128.

```sh
bin/pengu wasm tests/programs/wasm-lanes.pg .scratch/lanes.wasm --simd
bin/pengu test tests/wasm-lanes.test.pg
```

For example, these three neighboring reads can run four lanes at a time.

```pg
for (i in 1..end) {
    out[i] = (input[i-1] + input[i]*2 + input[i+1]) >> 2;
}
```

The pass recognizes a single integer array store or a reduction, integer
loads with a shared index and fixed shifts, invariant integer operands,
the index itself, constants, wrapping addition, subtraction,
multiplication, bitwise operations and constant shifts. A product with a
positive power of two on the right becomes a lane shift. Both operations
keep the same low 32 bits, even on overflow. The pass can process two
vectors per iteration, then a group of four and up to three scalar elements.
Every referenced span must be in bounds. Distinct array locals must resolve
to disjoint storage. An in-place map is eligible when it reads the same
element it overwrites. Neighbor dependencies, unsupported operations and
guard failures keep the original ordering, including writes before a fault.

For a reduction, the previous value must occur only as the left operand
of the final addition, subtraction, multiplication, bitwise AND, OR or XOR.
For example, `total += left[i] * right[i]` can keep four independent partial
sums. The initial value is applied once. Integer operations wrap at 32 bits.
Floating-point reductions keep their original order.

The flag applies to a `.pg` entry. It leaves ordinary builds and the bytecode
format unchanged. An in-memory compilation can also use the `wasm-simd`
target. If the program includes vector instructions, the engine must support
them at module validation time, even on inputs that take a scalar path.

## Repeated integer passes

Two counted loops sometimes traverse the same array many times. For example,
this loop applies a new offset to every element on every pass.

```pg
for (pass in 0..rounds) {
    for (i in 0..length) {
        data[i] = (data[i] * scale + pass) & 255;
    }
}
```

The WebAssembly compiler, native JIT and systems compiler recognize a limited set of these
loops. They check the operations and dependencies before rewriting them.

- For an affine update such as the one above, compose the multipliers and
  offsets across passes, then visit the array with the composed update.
- For a sum or other supported affine reduction that starts from zero each
  pass, derive the result as a function of the pass number. Run the outer
  result update in its original order.
- For a histogram such as `bins[(data[i] + pass) & 255] += weight`, an
  element visits consecutive buckets with wraparound. Count complete turns
  and record where each remainder starts and ends. A prefix sum recovers
  the total change to each bucket. This requires disjoint input and output
  storage and a weight independent of the pass.

Arithmetic wraps at 32 bits. The generated code checks the lengths and storage
before processing a batch. The native JIT also checks the remaining instruction
budget. A failed check runs the original loop, including any stores before the
first failing access. A final pass in source order preserves loop locals.
Small arrays and short runs can stay on the ordinary path.

## Bytecode interpreter

The `runtime` object from `--stats` reports `vm_plan_bytes`, `vm_plan_methods`
and `vm_total_methods`. The HTML profiler shows these as verification costs.
The loader reads the [image directory](IMAGES.md) and the code sections
required by the selected entry. The verifier builds tables for decoded
methods within its memory budget. `vm_total_methods` counts the full
directory. `image_methods_decoded` counts the bodies examined by the verifier.
Profiling, debugging and
on-stack replacement need the original instruction boundaries and bypass
the tables. Use `--vm --stats` without tracing to measure normal VM execution.

After verification, the native VM builds a read-only table for each decoded method
that fits in the remaining space. Each record holds a source instruction
count and frame offsets or immediate operands. The interpreter can read
these operands directly for common integer and decimal expressions, array
operations, assignments and branches. No machine code is generated by
this step. The serialized bytecode stays unchanged.

An increment followed by a jump, a signed loop test and a copy of the
counter can run as one group. The VM still reads the current limit on
every iteration and skips the copy on loop exit. Array operations use
the same descriptor and bounds checks. An indexed layout field checks
the logical record index and the physical buffer separately. If the first
check fails, the VM charges only the instructions through that check.

When fuel cannot cover a whole group, the previous interpreter handles
the next instruction or shorter group. Faults retain their original
instruction locations. Debugging, profiling and sessions with active
on-stack replacement use the previous interpreter path.

The tables take 16 bytes per bytecode instruction, including fallback
locations, up to 4 MiB per verified program before allocator overhead.
Each method also stores a native pointer. Worker threads share the tables.
Loading an image pays for this preparation even if it later runs in LLVM.
Methods beyond the limit keep the previous interpreter path.

See the [register interpreter tests](../native/tests/registers.pg) and
[short group tests](../native/tests/pairs.pg) for comparisons at individual
fuel boundaries, including traps, output and partial updates.

## Native LLVM

The JIT resolves a grown array through its shared descriptor and validates the
backing capacity. Short append and pop paths reuse that validation. Allocation,
growth, invalid descriptors, empty pops and insufficient fuel take the original
helper path. An append without growth still costs one extra fuel unit.

A sequence of at least three adjacent fields of the same indexed record can
share one bounds check and one fuel check. The fields must all be reads or
all be writes. They must have a common array, index, record size and
logical limit, with consecutive offsets and no intervening branch targets.
The JIT checks the largest possible address for integer overflow at compile
time. At run time it checks the actual index, the backing array and the
remaining budget. An indirect array descriptor or a failed check takes
the original path from the first field. If a later field is out of bounds,
earlier writes still take effect. The [field tests](../native/tests/fields.pg)
compare the result, heap, fuel and fault location at every instruction boundary.
The extra branch and direct access code can increase LLVM IR size.

Simple counted loops can reserve an upper bound on fuel before entry. The JIT
checks the initial index, limit and each relevant array span. The optimized body
uses a wide induction variable and stable base pointers. An index with a
constant nonnegative bit mask keeps its dynamic value and is checked against
the mask's upper bound before entry. An affine index can use an invariant
offset and a fixed shift. Unproved subscripts, changing references, unsupported
control flow and insufficient fuel retain checked execution.

For a fully guarded body, the JIT debits the loop and the last condition test
once and refunds instructions skipped on forward branches. This path excludes
early exits and operations that could call out or fail. A counted loop with a
single unconditional append or pop may commit its final length once when the
whole range fits. A loop draining an array with one pop per iteration can use
its length as the induction variable. The original path remains available when
the compiler cannot establish these properties. Statement-level profiling
keeps the instrumented path.

A read-only loop with several element reads can also keep array addresses
and lengths across iterations when some indices depend on earlier loads.
In `total += values[indices[i]]`, the JIT checks each indirect index
at its original instruction. If a check fails, it returns the unused
budget for all remaining iterations, the current suffix and any skipped
branches. A conditional read can still be skipped. Resizing or writing
through an alias prevents this optimization. [Tests](../native/tests/gather.pg)
cover invalid and nested indices and interruptions at each fuel boundary.

Some searches and parsers advance by a value from the input, so the
iteration count is unknown. In a read-only function, the JIT can resolve
an array parameter's backing store and length once and reuse that view
inside the loop. For example, this loop ends at the first zero.

```pengu
function prefix(data:int[]):int {
    let i=0;
    while(i<data.length && data[i]!=0){i++;}
    return i;
}
```

The function must have a private frame and leave its parameters unchanged.
Calls, writes to shared storage, array growth and ambiguous receivers
prevent reuse. Existing counted-loop plans take precedence. Each read
still checks its own index and spends the original instruction budget.
An untaken branch cannot raise a bounds error. Profiling and entry
through on-stack replacement retain the ordinary checks. See the
[loop view tests](../native/tests/views.pg).

A loop that writes through a dynamic index such as `bins[x]++` can reuse
the length validated by `arrayFill`. Each store must target an array allocated
in the straight-line prefix or a known copy of that reference. Calls, resizing,
reassignment of the reference and uncertain store targets prevent reuse.
The JIT tells LLVM that guest cells and the fuel counter occupy separate
allocations. Array references may still alias each other. Dynamic accesses
keep their bounds checks and fuel charges. Profiling and on-stack replacement
use the original path. The [fill tests](../native/tests/fills.pg) compare
partial writes and fault positions against the interpreter.

A conditional index or value such as `bins[i] = (ok ? x : y) + z` can
keep this optimization. Both arms must leave the same array reference
untouched on the operand stack. The JIT checks for a single forward split
and merge with no extra jumps into either arm or the merge. A choice that
selects the array itself keeps the ordinary checks. See the
[conditional store tests](../native/tests/joins.pg).

For straight-line integer loops that write contiguous array cells, LLVM can
process four adjacent indices per iteration. This path requires all of the
following conditions.

- The body uses only supported integer operations and affine subscripts.
- No scalar read depends on a value written by a previous iteration.
- Each writable array uses one subscript throughout the body. Read-only
  arrays may supply several neighboring values.
- The data ranges of distinct array locals are disjoint at run time.

Shared storage keeps the original iteration order. The vector path leaves
one to four scalar iterations to produce all final local values. Each
integer still occupies a 64-bit VM cell. This change affects only native JIT
code generation.

To limit compilation cost for large programs, the JIT keeps calls between
guest functions when the entry point reaches at least 64 functions. LLVM
can still inline runtime helpers. This can trade warm execution speed for
lower startup time. Measure both on the intended workload.

In large graphs, a method with several fuel charges and no backward
jumps can share two exits. One handles exhausted fuel. The other reports
errors. Both retain the original instruction position and carry LLVM's
`cold` hint. Methods with loops keep local exits so that sharing an
error path does not change the layout of a repeated branch.

The helper that checks an array index and resolves its backing store
stays out of line at call sites outside the loop region. LLVM can still
inline it from the first loop target through the last backward jump
in each function.

A method rejected at the stack limit never enters the profiler. The
fault points to the call that exceeded the limit.
[Exit tests](../native/tests/exits.pg) compare the interpreter with
the JIT on either side of the 64-function boundary, including partial
writes and caught exceptions.

## Ahead-of-time systems compiler

The SDK builds its own native tools with the systems compiler in
[`native/aot`](../native/aot). It emits LLVM IR for Clang. This path uses
the host heap layout and has no bytecode fuel counter.

For simple counted loops, the compiler can check the range of every
subscript before entering the loop. A push or pop can update the length
once when the allocation already fits, the number of operations is known
and no other access can observe an intermediate length. If any condition
fails, the ordinary operations still check each access. Repeated passes
share the expression checks used by WebAssembly.

The [AOT loop tests](../native/tests/aot-loops.pg) run as part of the
native test suite and compare optimized loops with scalar implementations.

## Measuring a change

Build once, then separate compilation from repeated execution. For example,
run these commands from the SDK directory with native tools installed.

```sh
bin/pengu test tests/array-loops.test.pg tests/array-stack.test.pg tests/array-lanes.test.pg
bin/pengu node tests/array-stack-wasm.pg --root .
bin/pengu test tests/array-nests.test.pg tests/array-cyclic.test.pg
bin/pengu node tests/array-nests-native.pg --root .
bin/pengu node tests/repeated-arrays-wasm.pg --root .
bin/pengu bytecode tests/programs/array-loops.pg .scratch/loops.pgi
bin/pengu run .scratch/loops.pgi drain --args '[40,10,3]' --jit --repeat 9 --stats
bin/pengu run .scratch/loops.pgi drain --args '[40,10,3]' --vm --repeat 9 --stats
```

Both invocations return `83`. This short example checks semantics. For timing,
choose representative program inputs and collect multiple independent
samples. With `--stats`, `exec_ns` measures the last invocation, and
`runtime.compile_ms` reports accumulated compilation time for that session.
The `runtime` object also breaks down compilation of the main entry point
into `jit_prepare_ns`, `jit_optimize_ns` and `jit_codegen_ns`. See
[the profiler fields](PROFILING.md#json-fields) for their scope.
The first invocation can be dominated by JIT compilation. A larger optimized
loop can increase both generated code size and compile time.

For WebAssembly, time module compilation, instantiation and the first call
separately from calls on a warmed instance. Use the same inputs, data
initialization and numeric semantics for all implementations. Verify outputs
and report the median and spread, including slower cases. Performance depends
on the host engine, input sizes, branch patterns and memory layout.

### Node command startup

Measure `bin/pengu node path.wasm Entry` in fresh processes to include the
launcher, Node startup, hash validation of the cached dispatcher, module
loading and output. The POSIX script finds its directory using shell
parameter expansion. A symbolic link still requires a `readlink` call per
hop. A missing or stale dispatcher causes the SDK to compile its Pengu
source, which adds work even when the application is already a Wasm file.
Keep the working directory, Node version, arguments and output identical
when comparing commands.

### Compiling a large module graph

Name resolution uses a table of interned identifiers. Symbol lookup uses
the module and name, and method lookup also includes the receiver. On a
collision the compiler checks the complete key. Declarations stay in
source order, including generated methods. Source locations reuse a line
cursor until the compiler changes modules or moves backwards.

To compare two compilers, build the same source graph with both and
compare the output bytes. Measure a fresh `pengu bytecode` command
separately from a call to `Compiler.compile` inside a running VM.
The former includes process startup and loading the portable compiler.
The latter can report the instruction count separately from wall time.
The [source size test](../tests/program-size.pg) exercises both paths
with a generated library and checks the image limit.

### Interpreting the samples

`--stats` writes JSON to standard error. `timings` separates VM, LLVM and
on-stack replacement (OSR) calls so a promotion cannot silently mix them.
For example, adding `--threshold 3 --osr-threshold 0 --repeat 9 --stats`
to a run without `--vm` or `--jit` records two calls under `timings.vm`
and seven under `timings.llvm`.

Each tier reports `calls`, `first_ns`, `last_ns`, `min_ns`, `median_ns`,
`p95_ns` and `max_ns`. These include the first observation. Even medians
use the midpoint rounded down to a whole nanosecond. The 95th percentile
uses the nearest rank. The clock is monotonic and its resolution depends
on the host. The interval excludes image loading, ordinary pre-call JIT
compilation and result encoding. OSR can compile **during** a call. Check
`runtime.osr_compile_ms` when an OSR sample looks expensive.
