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

## Bytecode interpreter

The verifier marks short groups of loads, arithmetic, array operations and
assignments inside a single basic block. An indexed layout field can combine
its record check, offset calculation and array access. The VM still checks
the record count and the physical buffer separately. A failed record check
is charged only through that instruction.

Grouping uses the decoded program in memory. It changes neither the bytecode
format nor branch targets. If a group might exhaust the remaining fuel, the
VM steps through it one instruction at a time. Debugging and statement
profiling use the same single-instruction path. See the
[differential tests](../native/tests/pairs.pg) for checks at each possible
fuel boundary, including failed arithmetic and partial updates.

## Native LLVM

The JIT resolves a grown array through its shared descriptor and validates the
backing capacity. Short append and pop paths reuse that validation. Allocation,
growth, invalid descriptors, empty pops and insufficient fuel take the original
helper path. An append without growth still costs one extra fuel unit.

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

## Measuring a change

Build once, then separate compilation from repeated execution. For example,
run these commands from the SDK directory with native tools installed.

```sh
bin/pengu test tests/array-loops.test.pg tests/array-stack.test.pg tests/array-lanes.test.pg
bin/pengu node tests/array-stack-wasm.pg --root .
bin/pengu bytecode tests/programs/array-loops.pg .scratch/loops.pgi
bin/pengu run .scratch/loops.pgi drain --args '[40,10,3]' --jit --repeat 9 --stats
bin/pengu run .scratch/loops.pgi drain --args '[40,10,3]' --vm --repeat 9 --stats
```

Both invocations return `83`. This short example checks semantics. For timing,
choose representative program inputs and collect multiple independent
samples. With `--stats`, `exec_ns` measures the last invocation, and
`runtime.compile_ms` reports accumulated compilation time for that session.
The first invocation can be dominated by JIT compilation. A larger optimized
loop can increase both generated code size and compile time.

For WebAssembly, time module compilation, instantiation and the first call
separately from calls on a warmed instance. Use the same inputs, data
initialization and numeric semantics for all implementations. Verify outputs
and report the median and spread, including slower cases. Performance depends
on the host engine, input sizes, branch patterns and memory layout.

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
