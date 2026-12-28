# Pengu packages and test dependencies

The compiler lives under [compiler](../compiler). The files in this directory
supply package sources, historical fixtures and optional JavaScript tools
used by the test suite. npm installs Playwright for browser tests and
Binaryen for inspection of existing WebAssembly binaries.

## Standard collections

```pengu
import {ArrayList,HashMap} from "packages/stdlib";
component Example {
    function run():int {
        let queue=ArrayList<int>();
        queue.add(42);
        let scores=HashMap<string,int>();
        scores.put("pilot",queue.first()??0);
        return scores.getOrDefault("pilot",0);
    }
}
```

The compiler specializes the component for its type arguments. Each
instance owns independently initialized Pengu arrays. The factory handles
initialization. Historical calls to `init()` are accepted. `clear()` and
`free()` reset the collection. The runtime manages backing storage.

| Component | Operations |
|---|---|
| ArrayList<T> | add, insert, get, set, remove, first, last, indexOf, contains, removeItem, removeAll, toArray |
| Queue<T> | enqueue, dequeue, peek, front, size |
| Stack<T> | push, pop, peek, size |
| Set<T> | add, remove, contains, indexOf, toArray |
| HashMap<K,V> | put, get, remove, getOrDefault, putIfAbsent, containsKey, containsValue, keys, values |

HashMap accepts int, long, decimal, bool and string keys. Its index uses
open addressing. Empty slots are separate from keys, including zero and
empty text. Collections that compare elements require an equality operation.
Missing values and out-of-range reads return null. Exported arrays are
shallow copies. StringUtils includes primitive UTF-16 operations, trimming,
padding and ASCII case conversion.

Imports can use `packages/stdlib` or a specific file such as
`packages/stdlib/queue.pg`. A historical .cg package path resolves to its
.pg counterpart. Package paths are confined to language/packages. Other
historical package sources are preserved for reference. Their legacy host
APIs have no general compatibility guarantee.

    bin/pengu run tests/cases/collections.pg lists --jit
    bin/pengu run tests/cases/collections.pg grow --vm
    bin/pengu check language/tests/fixtures/stdlib-generics-smoke.pg
    bin/pengu node tests/parity.pg --root .
