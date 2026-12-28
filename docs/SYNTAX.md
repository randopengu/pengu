# Strings, arrays, updates and binary32

[The complete example](../tests/programs/syntax/main.pg) returns 42. After rebuilding
the runtime and [bootstrapping the compiler](BOOTSTRAP.md), run it from the
checkout.

    bin/pengu run tests/programs/syntax/main.pg main --vm
    bin/pengu run tests/programs/syntax/main.pg main --jit
    bin/pengu build tests/programs/syntax/main.pg --target node -o samples.wasm

## Strings and arrays

```pengu
const guests = "  Ada,  ,Kai, Lin  ".split(",");
const names = guests.map(s => s.trim()).filter(s => s.length > 0);
const message = `Hello ${names.join(", ")}`;
```

See [a runnable version](../tests/programs/names.pg). A backtick string accepts
nested expressions, including another template. Escaping the dollar sign
keeps `\${x}` as text. A template can format strings, booleans, integers
and longs. `===` and `!==` are aliases for Pengu's typed comparisons.
Comparing a string and an integer is a type error.

| Expression | Meaning |
| --- | --- |
| `s.trim()` | Remove whitespace and line terminators at both ends. |
| `s.split(",")` | Split on a literal delimiter. With no argument, return an array containing the whole string. |
| `s.includes(t)`, `s.startsWith(t)`, `s.endsWith(t)` | Test for a literal substring, prefix or suffix. |
| `s.indexOf(t)` | Find the first match or return −1. |
| `s.replace(a,b)`, `s.replaceAll(a,b)` | Replace the first literal match or all matches. |
| `s.slice(start,end)` | Count negative offsets from the end. Omit the end to take the suffix. |
| `s.substring(a,b)` | Clamp offsets and exchange reversed endpoints. |
| `s.charAt(i)`, `s.charCodeAt(i)` | Get text or a checked UTF-16 code unit. Invalid character positions give empty text with `charAt` and a bounds error with `charCodeAt`. |
| `xs.concat(ys, value)` | Make a shallow copy and append elements or arrays of the same element type, in order. `xs.concat()` just copies the array. |
| `xs.join(sep)` | Join text, bool, int or long values. The default separator is a comma. |
| `xs.includes(value, start)`, `xs.indexOf(value, start)` | Search from an optional index. Negative positions count from the end. |
| `xs.shift()` | Remove and return the first element. An empty array raises a bounds error. |
| `new Array(n).fill(value)` | Construct a typed array. The size and initializer each run once. The earlier `arrayFill(n,value)` spelling still works. |

String lengths and indices count UTF-16 code units. String operations,
including `replaceAll`, `split` and `join`, use the available heap. The VM
and LLVM JIT charge for the work and allocate in the program's arena.
For a larger computation, pass `--arena-mib 64 --fuel 100000000` to
`pengu run`. RPC messages and logs have their own transfer budgets.
See [the cross-runtime tests](../tests/large-text.pg).

An ordinary `map` or `filter` evaluates in order and creates a fresh array.
A callback can take the value, its index and the source array. It may close
over local variables. A predicate must return `bool`. A map expression can
change the element type. New elements appended during a callback do not
extend the traversal. A worker annotation or an explicit width selects
[parallel map](CONCURRENCY.md), which has a stricter kernel signature.

The [function guide](FUNCTIONS.md) covers `try` bindings, `effects(...)`
and checked `input(...)` and `output(...)` clauses.

## Updates

```pengu
let count=3;
count+=2;
let before=count++;       // before = 5, count = 6
count--;
let values=[10,20];
let index=0;
values[index++]-=3;       // values = [7,20], index = 1
for(let i=0;i<4;i++){count+=i;}
```

* `+=` and `-=` are assignments. They use the usual arithmetic conversions.
  String `+=` uses the same concatenation rules as `+`.
* Postfix `++` and `--` work on numeric targets. The expression returns the
  previous value. A standalone update or a `for` step discards that value.
  Prefix `++i` and `--i` return the updated value. Separate the signs in
  `- -i` to apply two unary operators. The expression `x--y` keeps its earlier
  meaning of `x - -y`.
* A writable local, component state, array element or record field can be a
  target. Binding a reference with `const` prevents reassignment of the
  variable. The usual ownership checks still apply to its contents.
* In `a()[i()]+=rhs()`, the receiver and index are evaluated once, left to
  right. The element is read before `rhs()` runs. The write uses the same
  receiver and index, with a fresh bounds check if the array was resized.
  A failed read prevents evaluation of the right side.

## Loops

```pengu
let total=0;
for(i in -2..3){total+=i;}
let xs=[1,2,3];
for(let x of xs){if(x==2){continue;}total+=x;}
```

An integer range in a loop header is ascending and half-open. Both bounds are
`int` expressions evaluated once from left to right. The lower bound is
included. The upper bound is excluded. A start greater than or equal to the
end produces zero iterations. The loop uses a private cursor with a step of
one. For another step, use a conventional loop such as
`for(let i=6;i>0;i-=2){...}`.

`of` evaluates its source once. It reads each element in increasing index
order and checks the current length before each iteration. Appends can
extend the loop. Shrinking the source can end it early. Reassigning the
source variable leaves the loop on the original array. A string yields
integer UTF-16 code units, one per iteration. Packed layouts are excluded.

Both forms create a fresh, loop-local binding each iteration. A bare name
and `const` give a read-only binding. `let` allows reassignment of the
binding without changing the cursor or the original element. Heap values
retain the usual reference semantics. `continue` runs the step once.
`break` skips the step. In ownership mode, iteration borrows the source
and the ordinary restrictions on moving projected aggregate values apply.

## Array slices

```pengu
let a=[1,2,3,4];
let b=a.slice();          // [1,2,3,4]
let c=a.slice(-2);        // [3,4]
let d=a.slice(1,3);       // [2,3]
let e=a.slice(3,1);       // []
```

`T[].slice(start?, end?)` returns a new `T[]`. Bounds must be `int` values.
The receiver and supplied bounds are evaluated once, left to right, before
the length is read. Missing bounds default to zero and the current length.
Negative bounds count from the end. Both bounds clamp to the interval from
zero to the length. The end is exclusive. A reversed or empty interval
returns an empty array.

The copy is shallow. Changing the length or replacing elements of the
result leaves the source intact. Nested arrays and objects remain shared.
Ownership mode rejects slicing an array of owned aggregates because this
would duplicate ownership.

## f32

```pengu
let x:f32=16777216.0;
let lost=x+1.0-x;                  // 0
let kept=16777216.0+1.0-16777216.0; // 1, ordinary decimal
let a:f32[]=arrayFill(3,0.1);
a[0]+=0.25;
let exact:decimal=a[0] as decimal;
let rounded=exact as f32;
```

`f32` is an IEEE 754 binary32 scalar. Numeric literals in an `f32` context
are rounded to nearest, ties to even. Untyped fractional literals retain
their usual `decimal` type. `int` and `decimal` values can be converted to
`f32`, and an `f32` value widens exactly to `decimal`. In a mixed arithmetic
operation or comparison with `f32`, the other `int` or `decimal` operand
is converted to `f32` first. Cast the `f32` operand to `decimal` before the
operation for binary64 arithmetic. There is no implicit `long` conversion.

The operations `+`, `-`, `*` and `/` round separately at binary32 precision.
Comparisons follow floating-point rules, including signed zeros and NaN.
Integer bitwise operators, shifts and remainder reject `f32`.
`bridgeF32ToBits(x)` exposes the bits of a finite value as an `int`.

Arrays retain their element type, including through `slice`, `push`,
`resize` and `arrayFill`. An `f32[]` and a `decimal[]` are distinct.
Native VM and LLVM use the low 32 bits of each ordinary 64-bit value slot.
WebAssembly uses `f32` locals and signatures, and four-byte elements in
linear memory. For an external array, allocate with `__pengu_array(n,4)`
and access the payload with a `Float32Array` at byte offset `pointer + 4`.
Resolve the current view after resizing. Native CLI arguments use JSON
numbers. Non-finite results use the same strings as `decimal`.

## Compatibility and checks

The compiler remains written in Pengu and builds from the pinned seed.
PGW4 keeps its existing number assignments. New images can use type 8
(`f32`), array method 6 (`slice`), instruction 45 (floating-point conversion)
and instruction 46 (read while retaining a checked update address).
Rebuild the native engines before running images that use these extensions.
The native proof checker still covers its [documented subset](CONTRACTS.md).

    bin/pengu node tests/parity.pg --root .
    bin/pengu node tests/diagnostics.pg --root .
    bin/pengu node tests/ownership.pg --root .
    bin/pengu node tests/targets.pg --root .
    bin/pengu bootstrap --jit-check --wasm-check -o /tmp/pengu-new-bootstrap

The [offline Chrome check](../demos/frostline/tests/compiler.pg) also runs the
example and binary32 midpoint tests through a compiler rebuilt in Chrome.
It requires the current Frostline outputs and Playwright.
