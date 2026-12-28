# Affine ownership and borrowing

    bin/pengu ownership tests/programs/ownership/valid.pg
    bin/pengu run tests/programs/ownership/valid.pg --jit
    bin/pengu check tests/programs/ownership/moved.pg
    bin/pengu check app.pg --ownership --incremental

    bin/pengu check tests/programs/ownership/valid.pg --target browser --ownership

--ownership applies the static rules to the source graph for either emitter. The
presence of an ownership annotation anywhere in that graph enables the same
checks automatically. Unannotated legacy programs retain their original alias
semantics unless the flag is supplied. Use original source for a fresh check.
The ownership field in an external image is informational.

## Rules

- Scalars and immutable text copy. Arrays and records move by default.
  An assignment, constructor, return, or ordinary function argument transfers
  ownership. A moved variable can be used after reinitialization.
- @own makes this policy explicit. It also enables checking for the project.
- @borrow allows multiple readers. @borrowMut grants one exclusive writer.
  Either parameter mode borrows for the duration of a call. The compiler
  rejects simultaneous aliases where at least one parameter needs ownership
  or exclusive access.
- A local loan borrows from a named owner. The reference cannot be rebound.
  The compiler tracks its last possible use across control flow. Its owner
  becomes available when the loan is no longer needed.
- References cannot be returned as owned values or stored into aggregates.
  Reading a field or array element keeps its provenance. Borrow a nested
  aggregate explicitly or remove it from an array with pop or remove.
- Array fill and resize cannot duplicate a mutable nested aggregate.

Example

    function add(@borrowMut values:int[], n:int):void {
        values[0]=values[0]+n;
    }

    component Demo {
        function main():int {
            let @own numbers:int[]=[21];
            let @borrow reader=numbers;
            let amount=reader[0];
            add(numbers,amount);
            let finalValues=numbers;
            return finalValues[0];
        }
    }

## Scope

The compiler checks each emitted function and concrete generic specialization
during lowering. The pass computes local liveness backwards and available
owners forwards to a fixed point, including loops and early returns.
Ownership is a static property. The native arena and transaction rollback
remain in use. This pass does not reclaim memory earlier or change the object
representation.

Ambiguous branch origins, borrowing from an unnamed temporary, nested local
reborrows, partial moves, mutable aggregate module state, instance objects,
sum types, callable values, tasks, exception handlers and extended string operations
are outside the current strict profile. The compiler rejects unsupported
operations on reachable paths. Scalar state and immutable text are supported.
The [Pengu pass](../compiler/ownership/check.pg) runs before publication of
both [PGI](IMAGES.md) and WebAssembly. For a strict image the native runtime
rechecks ownership on decoded methods before execution. The strict flag is
included in the image cache key.

Run bin/pengu node tests/ownership.pg --root . for acceptance, rejection and cache checks.
