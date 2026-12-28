# Portable packages

These modules use Pengu values and throw Pengu errors for malformed input.
They do no I/O. Supply strings or byte arrays from the host of your choice.
Each example linked below returns 42 on success. From the SDK root, run
the example and its tests with Node.

```sh
bin/pengu node tests/programs/packages/json.pg
bin/pengu test tests/json.test.pg
```

With native tools installed, the same example runs under the VM and LLVM JIT.

```sh
bin/pengu run tests/programs/packages/json.pg main --vm
bin/pengu run tests/programs/packages/json.pg main --jit
```

Run `bin/pengu node tests/portable-packages.pg --root .` with the native
runner and the browser test dependencies installed to exercise all twelve
examples together on the VM, LLVM, standalone Wasm in Node and an offline
Chrome page.

## JSON

[Example](../../tests/programs/packages/json.pg) · [tests](../../tests/json.test.pg)

```pengu
import {PortableJson} from "packages/json";
component ReadConfig {
    function main():string {
        let doc=PortableJson.parse("{\"users\":[{\"id\":9007199254740993}]}");
        let users=PortableJson.get(doc,doc.root,"users");
        let id=PortableJson.get(doc,doc.nodes[users].children[0],"id");
        return doc.nodes[id].text;
    }
}
```

* `parse(source)` reads exactly one value. A syntax error includes a zero-based
  UTF-16 offset. Escapes decode to text. Unpaired surrogates are rejected.
* A `JsonDocument` holds a `nodes` array and a `root` index. Each `JsonNode`
  has `kind` (string, number, bool, null, object or array), `text`, `keys`
  and `children`. Number text retains the complete signed decimal spelling,
  including trailing zeros and exponent. Booleans and null use literal text.
  Container children are node indices. Object keys parallel the children.
* `get(doc,parent,key)` returns the last matching index or −1. Duplicate
  keys stay in source order. `stringify(doc)` emits compact JSON from the
  current tree. `render(doc,id)` emits a subtree. `quote(text)` emits a string
  literal. The maximum node depth is 64, starting with the root at zero.
* The original `JsonMinimal` fragment API remains available. Use
  `PortableJson` for strict parsing, including alongside Node's `Json`.

## CSV

[Example](../../tests/programs/packages/csv.pg) · [tests](../../tests/csv.test.pg)

`Csv.parse(text)` returns a `string[][]`. For fragments, keep a single
`Csv.reader()`. Collect each `Csv.feed(reader,chunk)` result immediately,
then append `Csv.finish(reader)` once for any unterminated final row.
Fragments are strings. A split can occur between doubled quotes or between
CR and LF. Commas separate fields. A quoted field may contain newlines.
Quotes must enclose the entire field and double inside it. CRLF, LF and CR
end records outside quotes. Blank lines contain one empty field. Empty
input has no records. Rows may have different lengths. The reader skips a
single initial byte order mark (U+FEFF). The writer quotes fields that
start with this character to preserve literal data.

`Csv.record(row)` writes one row with a CRLF terminator. `Csv.stringify(rows)`
writes all rows. Fields remain strings with their original whitespace.

## Layered settings

[Example](../../tests/programs/packages/settings.pg) · [tests](../../tests/settings.test.pg)

Create `Settings()` and call `put(source,priority,key,value)`,
`layer(source,priority,keys,values)` or `json(source,priority,text)`. The
highest integer priority wins per key. At equal priority the latest write
wins. JSON objects provide top-level entries. String values are decoded
and other values become compact JSON. A nested object replaces the entire
value at its key.

Optionally call `requireType(key,kind)` once per key before loading it.
Choose `string`, `number`, `bool`, `null`, `object` or `array`. The JSON loader
checks the original kind. For plain text layers supply non-string values
as JSON, such as `"true"` for a boolean. A validation failure leaves the
whole layer unapplied. Keys without a declaration keep the text behavior.

`get(key,fallback)` returns a string, defaulting to empty text. Use `has(key)`
to distinguish absence. `keys()` follows first insertion order.
`explain(key)` returns a snapshot with key, value, source and priority,
or throws for an unknown key.

## JSON-RPC 2.0

[Example](../../tests/programs/packages/jsonrpc.pg) · [tests](../../tests/jsonrpc.test.pg)

`JsonRpc` handles [messages](https://www.jsonrpc.org/specification) only.
Build a string with `request(id,method,params)`, `notification(method,params)`,
`result(id,value)` or `error(id,code,message,data)`. Method and error
message are plain text. Code is an integer. All other fields are JSON
fragments. Use `PortableJson.quote(name)` for a string ID. Omit optional
params and data or pass empty text. Params must encode an object or array.

`parse(text)` returns a `RpcMessage` with kind request, notification, result
or error. `id` retains JSON spelling for numbers and uses empty text for an
absent ID. `payload` is the JSON for params, result or error data. Error
codes are read as integer text. The parser rejects duplicate envelope
fields, invalid ID types and mixed request/response fields. It throws on
invalid single messages. `batch(messages)` combines validated messages.
`parseBatch(text)` preserves order and returns kind invalid with code −32600
for each bad member. Empty batches and malformed JSON throw. Callers handle
dispatch, method permissions and responses, including suppressing replies
to notifications.

## Ordered keys and priority queues

[Example](../../tests/programs/packages/ordered.pg) · [tests](../../tests/ordered.test.pg)

`OrderedMap<K,V>()` accepts integer or string keys. Strings compare by UTF-16
units. `put(key,value)` replaces an existing value. `get(key)` returns null
if absent. `remove(key)` reports success. `keys()` and `range(low,high)`
return sorted snapshots. The range includes low and excludes high.
`lowerBound(key)` returns the first index whose key is at least the query.
Sorted arrays give logarithmic lookup and linear insertion or removal.

`PriorityHeap<T>()` is a binary min-heap. `push(priority,item)` takes an
integer priority. `pop()` removes the earliest item of lowest priority.
`peek()` and `priority()` leave the heap intact. All three return null
when empty. Both collections expose `size()`.

## File search

[Example](../../tests/programs/packages/fuzzy.pg) · [tests](../../tests/fuzzy.test.pg)

`Fuzzy.rank(query,paths)` returns matching `FileMatch` records by descending
score with stable input ties. Each record contains path, original index,
score and zero-based UTF-16 positions. `Fuzzy.match(query,path)` tests a
single path and returns index −1 on a miss. An empty query matches every
path. Dynamic programming selects an ordered subsequence. ASCII case is
folded for matching. Exact case, adjacent units and component starts receive
bonuses. Skipped units lower the score.

## Line differences

[Example](../../tests/programs/packages/diff.pg) · [tests](../../tests/diff.test.pg)

`Diff.compare(before,after)` returns `LineEdit` records with an operation
(space, minus or plus) and the line including any terminator. The longest
common subsequence table is limited to one million cells of differing
input after trimming equal prefixes and suffixes.

`Diff.unified(before,after,left,right)` emits a single-file unified patch
with three lines of context, or empty text for equal files. File labels
default to a/file and b/file. `Diff.apply(before,patch)` checks hunk
positions, counts, context and removed lines. It supports omitted counts,
section headings and missing-final-newline markers. Use LF-delimited
patch text with file headers, without Git metadata or binary patches.
Application is exact with no fuzzy relocation. Use `Diff.revert(after,patch)`
to undo the same patch with context and count checks.

## Package versions

[Example](../../tests/programs/packages/semver.pg) · [tests](../../tests/semver.test.pg)

`SemVer.parse(text)` checks a complete [SemVer 2.0.0](https://semver.org/)
version and returns core, pre and build identifier arrays. Numeric identifiers
are compared by length and digits. `compare(a,b)` returns −1, 0 or 1 and
ignores build metadata. `satisfies(version,range)` checks the range.
`highest(versions,range)` returns the original spelling of the first maximum
or empty text if none match.

| Syntax | Meaning |
| --- | --- |
| `*` | Any stable version |
| `1.2.3`, `=1.2.3`, `<`, `<=`, `>`, `>=` | Compare with a full version immediately after the operator |
| `~1.2.3` | At least 1.2.3 in the same major and minor |
| `^1.2.3` | At least 1.2.3 in the same major |
| `^0.2.3`, `^0.0.3` | Preserve the first nonzero component and everything before it |
| `>=1.0.0 <2.0.0 || =3.0.0` | Spaces join conditions, double bars separate alternatives |

A prerelease candidate requires a prerelease comparator with the same
major, minor and patch in that alternative. Partial versions, hyphen
intervals and component wildcards are outside this range grammar.

## MessagePack

[Example](../../tests/programs/packages/msgpack.pg) · [tests](../../tests/msgpack.test.pg)

`MessagePack.decode(bytes)` reads one [MessagePack](https://github.com/msgpack/msgpack/blob/master/spec.md)
value from an `int[]` of octets. A `PackDocument` holds `nodes` and a `root`
index. Construct a node with `MessagePack.value(kind)`, populate its fields
and call `MessagePack.encode(doc)`. The encoder chooses compact integer,
string and container headers. Equivalent values can use different wire sizes.

| Kind | Payload |
| --- | --- |
| `nil`, `true`, `false` | Kind alone |
| `int` | Signed `long` in `integer` |
| `uint64` | Unsigned 64-bit bit pattern in `integer`. Decoded values above the signed range use this kind. |
| `float32`, `float64` | `real` as decimal. Use finite values. |
| `string` | `text` encoded as UTF-8 |
| `binary` | Raw `bytes` |
| `ext` | Signed one-byte type in `integer` and uninterpreted `bytes` |
| `array` | Ordered node indices in `children` |
| `map` | Alternating key and value indices in `children` |

The maximum depth is 64. Invalid octets, reserved tag 0xc1, malformed
UTF-8, truncation and trailing bytes throw. Use `ByteText.encode(text)`
and `ByteText.decode(bytes)` from `packages/binary` for standalone UTF-8.

## USTAR

[Example](../../tests/programs/packages/tar.pg) · [tests](../../tests/tar.test.pg)

`Ustar.read(bytes)` returns complete entries. For fragments, create
`Ustar.reader()`, process each `Ustar.feed(reader,bytes)` array in order,
then call `Ustar.finish(reader)`. Entries are emitted after their padding.
Calling finish checks for a complete archive with two or more zero blocks.

* `Ustar.reader(false)` counts file bytes and skips their content directly.
  It returns empty `data` arrays while retaining each declared `size`.
* `Ustar.reader(true,limit)` captures contents with a per-entry byte limit.
  The default is 2147483647. Choose a limit that fits your program's memory.
* `TarEntry` also exposes path, kind (type flag 0 through 7 as text), link,
  mode, uid, gid and mtime. Names and link targets must be UTF-8. Paths
  are archive data. Validate them separately before any filesystem use.

This reader checks USTAR magic, version, checksum and octal fields. It
accepts sizes up to 2147483647. It does not decompress archives or handle
PAX records, GNU long names, sparse files or base-256 numeric fields.
Discard a reader after a failed feed.

### Writing an archive

Use `Ustar.write([Ustar.file("src/main.pg",bytes)])` to assemble an archive.
For a large file, write the fragments from a single writer in order.

```pengu
let writer=Ustar.writer();
let header=writer.begin(Ustar.entry("src/main.pg",513));
let body=writer.chunk(arrayFill(512,65));
let tail=writer.chunk([10]);
let end=writer.finish();
```

`begin` emits a header using the declared size. Send exactly that many
bytes before the next entry. The final chunk includes block padding. Skip
`chunk` for empty files. Call `finish` once to emit two zero blocks.

New files default to mode 0644 and zero owner, group and timestamp. Change
the entry metadata before calling `begin`. The writer supports regular and
contiguous files, directories, links and FIFOs. It rejects device entries,
embedded zeros in paths and values that exceed their header fields. File
names use at most 100 UTF-8 bytes plus a directory prefix of at most 155
bytes split at a slash. Link targets use at most 100 bytes. Each body must
fit a nonnegative Pengu `int`.

## Metrics

[Example](../../tests/programs/packages/metrics.pg) · [tests](../../tests/metrics.test.pg)

`Counter().add(delta)` accepts nonnegative increments and defaults to one.
Read `value()` for a signed 64-bit snapshot. `rate(previous,seconds)` gives
the increase per second over a positive interval supplied by the caller.
`merge(other)` adds the other counter. Overflow throws.

`Histogram(bounds)` copies strictly increasing finite decimal bounds.
`observe(x)` updates one bin, the total `count()` and `sum()`. The first
bin includes its upper bound. Each subsequent bin excludes the previous
bound and includes the next. The final bin holds values above all bounds.
`counts()` and `bounds()` return independent snapshots. `merge(other)`
requires identical bounds and checks them before changing the receiver.

To publish a text snapshot, register live counters and histograms by name.

```pengu
let registry=Registry();
let jobs=Counter();
let latency=Histogram([0.01,0.05,0.25]);
registry.counter("jobs_total",jobs);
registry.histogram("latency_seconds",latency);
jobs.add();
latency.observe(0.042);
let body=registry.exportPrometheus();
```

`exportPrometheus()` emits the [Prometheus text format](https://prometheus.io/docs/instrumenting/exposition_formats/)
version 0.0.4 with cumulative buckets, a final `+Inf` bucket, sum and
count. Choose unique ASCII names. The registry reserves generated series
names and throws on collisions. This version uses no custom labels.
Supply the transport and the `text/plain; version=0.0.4` content type at
the host boundary.

The [decimal formatter](format/decimal.pg) writes the shortest round-trip
spelling of a finite binary64 value, using `0` for either signed zero.
It also works on its own as `DecimalText.format(x)` from
`packages/format/decimal.pg`.

## Linear algebra

[Example](../../tests/programs/packages/linalg.pg) · [tests](../../tests/linalg.test.pg)

Use `decimal[]` vectors and row-major `decimal[][]` matrices. Inputs must be
finite, nonempty and rectangular. Arithmetic returns fresh arrays.

* `Vector.add(a,b)`, `subtract(a,b)`, `scale(a,factor)`, `dot(a,b)` and
  `norm(a)` work in any positive dimension. The Euclidean norm scales
  inputs before squaring.
* `Matrix.columns(a)`, `identity(size)`, `transpose(a)`, `add(a,b)`,
  `scale(a,factor)`, `apply(a,x)` and `multiply(a,b)` check dimensions.
  For an m by n matrix and an n by p matrix, the product is m by p.
* `Matrix.solve(a,b)` solves a square linear system by Gaussian elimination
  with partial pivoting. An exactly zero pivot throws. For ill-conditioned
  matrices, check the residual and use appropriate numerical tolerances.
