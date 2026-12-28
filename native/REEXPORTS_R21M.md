# Explicit source re-exports

A module can forward a declaration by importing and exporting the same name.

```pengu
import {score} from "./entry.pg";
export {score}
```

The [source loader](../frontend/units.pg) follows each module path and checks
the project root. The [compiler](../compiler/symbols.pg) resolves a forwarded
name to its original owner. An import alone does not expose an entry point.
The defining module must export the declaration, and every forwarding module
must export it again. The compiler rejects cycles, conflicting exports and
imports of private names.

Local declarations precede aliases in the entry table. A forwarded component
exposes its public methods with wire-compatible types. Hidden methods,
lifecycle hooks and instance methods stay internal. An unqualified method
name must match a unique public suffix. A failed reload leaves the previous
entry table intact. See [the module tests](tests/modules.pg).

Constructors run once in dependency order, followed by `init` methods in the
same order. In [this example](../tests/features/startup/app.pg) two import
paths reach the same [component](../tests/features/startup/rules.pg).
Its constructor sets the counter to 10. Its initializer increments the counter.
The application sees 10 during construction and 11 during initialization.

```sh
bin/pengu run tests/features/startup/app.pg main --vm
bin/pengu run tests/features/startup/app.pg main --jit
bin/pengu node tests/features/startup/app.pg
```

All three print `42`. The [frontend tests](../tests/frontend.pg) also check a
chain of 64 modules, the import limit and invalidation after an edit.
