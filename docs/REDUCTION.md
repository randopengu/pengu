# Reducing a failing program

    bin/pengu minimize tests/programs/minimize/failing.pg --args '[[55,11,44,9],1024]' -o case
    bin/pengu replay case
    bin/pengu minimize tests/programs/contracts/overflow.pg main --from-proof -o proof-case
    bin/pengu minimize tests/programs/ownership/moved.pg --compile-error -o compile-case
    bin/pengu fuzz tests/programs/minimize/property.pg consistent --property --seed 37 -o prop-case
    bin/pengu fuzz tests/programs/minimize/property.pg candidate --against identity -o diff-case
    bin/pengu fuzz tests/programs/minimize/property.pg identity --differential --trials 30

The tools operate on native .pg source. Every candidate runs in an isolated
process. Originals are left in place. Use a new output path. A directory holds
case.json with the predicate, final arguments, budgets, sizes and source hashes,
plus src with the retained program and imports. Replay verifies source hashes,
recompiles and checks the predicate in a fresh directory.

Default mode requires a repeatable runtime error. It matches the reason,
innermost function, operation and occurrence, or the contract direction and
condition number. A precondition failure cannot stand in for a postcondition
failure. --jit confirms the failure in the VM before using the VM location.
--from-proof starts from a solver witness and checks that the concrete failure
matches the proved counterexample. A state-dependent witness may need a
different initial state and will then be rejected.

Other predicates

- --property requires a bool entry that returns false.
- --against compares successful output with a second function on the same input.
- --differential compares VM and JIT output or failure status.
- --compile-error preserves the compiler diagnostic after normalizing paths,
  line numbers and instruction positions. If source parsing itself fails only
  the main file is available, so the error must reproduce there.

Fuzzing samples boundary values and seeded small inputs for primitives and
arrays. A found failure goes directly into the reducer. No failure in a finite
sample proves no general property. The reducer tries smaller integers, shorter
arrays and strings, nested values, and deletions of statement or declaration
groups. It verifies the final example twice and keeps the best verified result
on a budget limit. This is a local search. A different reduction order can find
a smaller example. Use --input-only to preserve the program, --budget for the
number of reduction attempts (default 256), --seconds for reduction time
(default 60), --fuel for each Pengu run, and --root for the import root.
