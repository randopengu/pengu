# Native proof checking

See [function boundaries](FUNCTIONS.md) for `input(...)`, `output(...)`,
service dependencies and checked returns from `try` bindings.

Run from the Pengu checkout, or use the installed pengu command.

    bin/pengu prove tests/programs/contracts/safe.pg
    bin/pengu prove tests/programs/contracts/overflow.pg main
    bin/pengu prove tests/programs/contracts/safe.pg pick --smt-out ./new-proof
    bin/pengu run tests/programs/contracts/safe.pg main --args '[9]' --prove --jit
    bin/pengu build tests/programs/contracts/safe.pg --prove -o ./checked.pgi

The standalone command checks all annotated functions in a source graph by
default. A function name selects one public entry. The build and check gates
require every annotated function to pass. The run gate checks the requested
entry and explores callees in their calling context. It runs only after proof.
The runtime rechecks contracts on concrete arguments. The image digest in the
report identifies exactly what was checked. The gate requires original source
because external images could deliberately omit the contract metadata.

## What is proved

The solver checks functional properties of verified native bytecode under its
input contracts, with arbitrary valid scalar arguments and symbolic scalar
state. It follows both feasible arms of conditionals. For every reachable return
it checks the compiled output assertions. Preconditions of callees must hold at
their calls. Division by zero, signed division overflow, remainder by zero,
invalid array indexing and reachable trap instructions are checked separately.
An input-only contract makes no assertion about the returned value.

Signed int and long are 32- and 64-bit bit vectors. Arithmetic wraps. Division
truncates towards zero, signed remainder uses SRem and shift distances are
masked. The checker handles bool, int-to-long widening, read-only arrays of
scalar values, branches, direct calls and bounded loops. For locally packed
unions it tracks each path's tag, checks unpack operations and preserves
scalar payloads, null and literal strings. It can compare literal strings
for equality. Symbolic union and string parameters at the proof entry
are unsupported. Valid array lengths
are constrained by the native arena. Aliasing writes, effects on state writes,
floating-point operations, other text operations, objects, tasks, closures and other
unsupported instructions fail closed when reached.

The proof trusts the source compiler, bytecode verifier, symbolic execution
model and Z3. It does not certify LLVM or the installed runtime, scheduling,
resource exhaustion, startup code, the source-to-bytecode translation, or
unannotated entries. A state counterexample may require a state other than
the initial state of a fresh process.

## Interpreting the result

- PROVED means all feasible paths completed and all obligations held.
- REFUTED includes an input witness. Large arrays use a compact model.
- VACUOUS means no execution satisfied the input conditions.
- INCONCLUSIVE includes a reason such as a feasible loop past the visit bound,
  a timeout, an unsupported operation or a reachable call depth limit.
- NO_CONTRACT means there was nothing to prove.

Only PROVED exits successfully. The default visit limit is 32 per instruction
and call frame. Change it with --unroll. The default time budget is 5000 ms
per function. Set --timeout-ms to change it. A function may consume at most
4096 solver queries and 100000 symbolic instructions.

--smt-out requires a new directory. Each numbered subdirectory contains
SMT-LIB queries and queries.json with their purpose and expected answers.
Run .tools/bin/z3 on any .smt2 file to recheck it. A satisfiable reachability
query is normal. A satisfiable negated obligation refutes the property.

Run bin/pengu node tests/contracts.pg --root . to exercise both native execution tiers and
replay the exported queries.
