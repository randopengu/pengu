# Function boundaries

The [meter](../tests/programs/functions/main.pg) reads a sample once, passes errors
back to its caller and checks a numeric conversion.

```pengu
function measure(sample:int):int|string effects(Gauge) {
    const raw:int=try Gauge.read(sample);
    return this.percent(raw);
}
function percent(raw:int):int effects()
    input(raw>=0) input(raw<=99)
    output(result==raw+1) output(result<=100) {
    return raw+1;
}
```

## Keep one variant with `try`

In a `let` or `const` initializer, `try` evaluates the expression once.
The annotated type selects the union variant to keep. Every other variant
returns immediately, preserving its value through `finally` and output checks.
Each must fit the enclosing return type. This works with records, strings
and `null`. It leaves `try { ... } catch`, `x?y:z` and `x??y` unchanged.

Omit the annotation when exactly one variant cannot be returned. For example,
inside a function returning `bool|string|null`, `let n=try read();` keeps
`int` from `int|string|null`. If the choice is ambiguous, name the variant.
One binding counts as one decision. The [ownership mode](OWNERSHIP.md)
still excludes unions.

## Declare dependencies with `effects`

An explicit list sets an upper bound. `effects()` permits none of the
dependencies below. A function without a list remains valid. The compiler
follows its calls, including recursion and cached bodies, until it reaches
a checked signature or a direct effect.

| Entry | Covers |
| --- | --- |
| `Gauge` | A visible component, identified by its defining module. Its host and Wasm imports require it automatically. Ordinary functions can advertise it explicitly, as in [Gauge](../tests/programs/functions/gauge.pg). |
| `log` | Logging |
| `state` | Shared component state reads and writes |
| `change` | Array or record mutation, including local aggregate writes |
| `host` | Raw `hostInvoke` |
| `async` | Task submission and parallel map or reduction |

Callers inherit the full declared list. For an indirect call the compiler
checks all closure targets with the matching signature in the source graph.
This conservative check can require an extra dependency. An effect list
does not grant runtime access or install a service.

## Check conditions

Write boolean `input(...)` clauses before `output(...)`. Each runs in order.
`result` names the returned value. The existing
`where input:raw>=0, output:result>raw` form uses the same assertions.
The [proof checker](CONTRACTS.md) follows both the success and error paths.
It can track a locally packed `int`, `long`, `bool`, `null` or literal string
and compare two literal strings. A symbolic union or string parameter at
the proof entry still yields `INCONCLUSIVE`.

```sh
bin/pengu run tests/programs/functions/main.pg main --vm
bin/pengu run tests/programs/functions/main.pg main --jit
bin/pengu node tests/programs/functions/main.pg
bin/pengu prove tests/programs/functions/main.pg
bin/pengu node tests/features.pg --root .
```

The first three commands return 42. The fourth proves all three functions,
including the two error paths through `measure`. For a counterexample, run
`bin/pengu prove tests/features/contracts.pg add`, then replay its arguments
with `bin/pengu run tests/features/contracts.pg add --args '[2]' --failure-site`.
Both report the second output condition. Native diagnostics and proof reports
identify the function, instruction, side and one-based condition number.
WebAssembly reports a trap on a failed assertion.
