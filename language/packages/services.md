# Services, configuration and archives

The SDK includes working Pengu examples and tests. The following commands
run from the SDK root with Node. The TCP and HTTP examples bind a loopback
address on an ephemeral port. They do not contact an external service.

```sh
bin/pengu node tests/programs/services/http.pg
bin/pengu test tests/tcp.test.pg tests/http.test.pg
bin/pengu test tests/streams.test.pg tests/clock.test.pg tests/watch.test.pg
bin/pengu test tests/mcp.test.pg tests/toml.test.pg tests/regex.test.pg
bin/pengu test tests/compression.test.pg tests/zip.test.pg
```

Import modules from `packages/<name>`. Operations throw Pengu errors unless
a different outcome is specified. Byte arrays use one unsigned byte per
`int`. Text indices are zero-based UTF-16 code units.

## TCP and DNS

[Example](../../tests/programs/services/tcp.pg) · [Tests](../../tests/tcp.test.pg)

```pengu
import {Tcp} from "packages/tcp";
component Loopback {
    function main():int {
        let net=Tcp();
        try{
            let listener=net.listen();
            let client=net.connect("127.0.0.1",listener.port);
            let peer=net.accept(listener);
            net.write(client,[42]);
            return net.read(peer,1,1000)[0];
        }finally{net.dispose();}
    }
}
```

`Tcp()` owns a Node worker and its handles. Only use a handle with its
owning instance. Timeouts are positive milliseconds, default 5000.
The worker also enforces deadlines while the Pengu thread waits.

* `lookup(host,family,ms)` returns system resolver addresses. Family 0
  selects both IPv4 and IPv6. Use 4 or 6 to narrow the lookup.
* `listen(host,port,ms)` defaults to 127.0.0.1 and port 0. The returned
  `TcpListener.port` is the assigned port. Up to 64 peers can await acceptance.
* `connect(host,port,ms)` and `accept(listener,ms)` return socket handles.
  `write(id,bytes,ms)` sends up to 1 MiB per call. A write timeout destroys
  the socket because delivery is uncertain.
* `read(id,count,ms)` requests 1 to 1048576 bytes and can return fewer.
  An empty array means EOF. A read timeout raises ETIMEDOUT and leaves
  the socket open. Loop to assemble application messages.
* `close(id)` destroys a socket. `stop(listener)` closes the listener and
  pending peers. `dispose()` releases all remaining resources.

## HTTP client and server

[Example](../../tests/programs/services/http.pg) · [Tests](../../tests/http.test.pg)

Create `Http()` from `packages/http`. Each instance owns a Node worker.
All fields arrays alternate names and values, for example
`["Content-Type","application/json"]`. `header(fields,name)` returns the first
case-insensitive match or empty text. `json(bytes)` decodes UTF-8 into a
[portable JSON document](portable.md#json).

* `request(method,url,fields,body,ms,limit)` returns an `HttpResponse`
  containing status, fields and body. HTTP errors such as 404 are responses.
  Network errors throw. Use an http:// or https:// URL. HTTPS uses Node's
  standard TLS validation. Redirects are returned to the caller.
* `start(...)` takes the same arguments and returns an in-flight handle.
  Call `receive(id,ms)` once or `cancel(id)`. Start a request before
  accepting it to run both sides in a single Pengu application.
* `listen(host,port,timeout,limit)` starts a plain HTTP server. The default
  address is 127.0.0.1 with an ephemeral port. The connection timeout
  defaults to 30000 ms. `accept(server,ms)` returns a complete
  `HttpRequest` with method, path including query string, fields and body.
  Call `respond(request,status,fields,body,ms)` once with a final status
  from 200 through 599. `stop(server)` closes its connections.
* Operation timeouts default to 5000 ms. Incoming bodies default to a
  1 MiB limit. Choose 0 to 8 MiB. Outgoing bodies are capped at 8 MiB.
  An oversized request or expired server deadline closes the connection.
  The server accepts up to 64 connections and 32 active requests.
  Use `dispose()` in a finally block.

These worker APIs transfer whole arrays over the Node service channel.
Use bounded requests. The host retains JSON handles for the program's lifetime.

## Buffered file streams

[Example](../../tests/programs/services/streams.pg) · [Tests](../../tests/streams.test.pg)
· [Device configuration](../../docs/devices.md#clock-and-file-streams)

`Streams.open(path,mode,capacity)` returns a `FileStream`. The default
mode is r and the default buffer is 8192 bytes. Capacity is 1 byte to
1 MiB. Modes r and r+ open existing files. Modes w and w+ create or
truncate. Modes wx and wx+ require a new path. A plus sign enables both
reading and writing.

`readInto(bytes)` reuses a caller-owned array and returns the number of
bytes read. `read(count)` returns a new array of up to 1 MiB. A short read at EOF returns available
bytes. A positive count at EOF returns an empty array. `write(bytes)`
buffers data. `flush()` transfers it to the operating system without
requesting durable storage. `seek(offset)` flushes pending output and
discards read-ahead. Offsets are absolute byte positions through 2^53−1.
`tell()`, `size()` and `eof()` report position, byte length and end state.
Close the stream in a finally block. Use Node, or the native file device
with `--files`. The [file exercise](../../tests/programs/services/stream-file.pg)
takes a fresh path and requires no Node imports.

## Monotonic time

[Example](../../tests/programs/services/clock.pg) · [Tests](../../tests/clock.test.pg)

`Clock.now()` returns a monotonic instant in signed 64-bit nanoseconds.
Compare instants only within the same process and clock domain.
`millis(n)` and `seconds(n)` construct nonnegative nanosecond durations
with overflow checks. `elapsed(start)` returns elapsed nanoseconds.
`deadline(duration)` creates an end instant. `remaining(end)` clamps
at zero. `expired(end)` tests the deadline. `timeoutMs(end)` rounds
positive fractions up and caps at 2147478647. If it returns zero, stop
before calling an operation that requires a positive timeout.

## File events

[Example](../../tests/programs/services/watch.pg) · [Tests](../../tests/watch.test.pg)

Use `FileWatch()` from `packages/watch` on Node. `open(path)` watches
a file or one directory level and returns a handle. `next(id,ms)` waits
up to 5000 ms by default. The resulting `FileEvent` has kind change,
rename, timeout or overflow. The name can be empty when the OS supplies
no filename. A 256-event queue reports overflow and discards pending
events. On overflow rescan the watched directory. Events can be merged
or repeated. Watch the parent directory to detect atomic replacements.
Use `close(id)` and `dispose()` to release handles and the worker.

## MCP over standard I/O

[Server](../../tests/programs/services/mcp.pg) · [Independent client tests](../../tests/mcp.test.pg)

```sh
bin/pengu node tests/programs/services/mcp.pg
bin/pengu run tests/programs/services/mcp.pg --jit --stdio --fuel 100000000 --arena-mib 32
```

This example is a server. It waits for an MCP client on stdin and writes
only newline-delimited JSON-RPC messages on stdout. Configure clients
with the absolute path to `bin/pengu` and arguments `node` and the absolute
path to the example. Readiness requires the
[2025-11-25 handshake](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle).

1. Create `McpServer(name,version)` from `packages/mcp`. Before initialization
   register each `tool(name,description,schema)` with a JSON object schema.
2. Import `McpStdio` from `packages/mcp/stdio.pg` and call
   `McpStdio.serve(server,handler)` on Node, VM or LLVM. For native targets
   enable [standard I/O](../../docs/devices.md#compression-and-standard-io)
   and budget memory and fuel for the full session. The handler receives a tool name
   and JSON arguments as text. Validate tool-specific arguments inside the
   handler. Return text or throw a user-safe error for an isError result.
3. For another transport call `server.process(line,handler)`. An empty
   result means that no reply should be sent.

The server advertises tools, supports ping, initialize,
notifications/initialized, tools/list and tools/call, and processes
one request at a time. The stdio reader accepts up to 1 MiB per UTF-8
line. It waits for input until EOF. The server does not implement general
JSON Schema validation, cancellation, streaming responses or pagination.

## TOML configuration

[Example](../../tests/programs/services/toml.pg) · [Tests](../../tests/toml.test.pg)

`Toml.parse(text)` reads a [TOML 1.0](https://toml.io/en/v1.0.0) configuration
into a `TomlDocument`. `Toml.get(doc,path)` takes a dotted path with optional
quoted key components and returns a `TomlNode`. A missing key throws. A
string node holds decoded text. Other scalars retain their source spelling.
Array and table nodes contain child indices into `doc.nodes`. Table keys
are parallel to the children. The root is node zero.

`Toml.set(doc,path,fragment)` parses one TOML value before replacing the
document contents. `Toml.setString(doc,path,text)` quotes raw text.
Reacquire nodes after an update. `Toml.stringify(doc)` writes top-level
assignments with nested inline tables and arrays. Comments, original key
quoting and layout are discarded.

This configuration subset supports dotted and quoted keys, basic and
literal strings including multiline forms, booleans, signed 64-bit integers,
floats, dates, times, local and offset timestamps, arrays, tables and arrays
of tables. The nesting limit is 16. Seconds range from 00 to 59. Do not
use it as a TOML conformance validator.

## Regular expressions

[Example](../../tests/programs/services/regex.pg) · [Tests](../../tests/regex.test.pg)

`Regex.compile(text)` builds a reusable finite-state pattern.
`Regex.find(pattern,text,offset,budget)` returns the leftmost longest
match with start, exclusive end and matched text. A miss sets both indices
to −1. Offset defaults to zero. Anchors refer to the entire string.
`Regex.test(pattern,text)` returns a boolean.

* Supported syntax includes literals, grouping, alternatives, anchors,
  dot excluding CR and LF, positive and negative character classes, ranges,
  `*`, `+`, `?`, `{m}`, `{m,}` and `{m,n}`.
* Escapes include literal operators, `\n`, `\r`, `\t` and ASCII `\d`,
  `\w` and `\s`. Matching is case-sensitive over UTF-16 units. There
  are no capture results, backreferences, lookaround or lazy quantifiers.
* Limits are 512 pattern units, 12 group levels, explicit counts through
  128 and 2048 compiled states. A search defaults to one million state
  visits and range comparisons combined. Exceeding the budget throws.

## Compression

[Example](../../tests/programs/services/compression.pg) · [Tests](../../tests/compression.test.pg)

`Compression` takes and returns byte arrays. Use `gzip` with `gunzip`,
`deflate` with `inflate` for a zlib wrapper, and `deflateRaw` with
`inflateRaw` for raw DEFLATE. All methods accept an optional second
argument setting the output limit in bytes. It defaults to 8 MiB.
The input cap is 16 MiB and the output limit must be 1 byte to 16 MiB.
The encoders take an optional third argument for compression level −1
(default) or 0 through 9. Operations process whole buffers. For portability,
use a single stream per call. The Node host uses the built-in zlib module. The VM and
LLVM runner link to the system zlib. Browser hosts do not provide this port.

## ZIP directory and selective reads

[Example](../../tests/programs/services/zip.pg) · [Tests](../../tests/zip.test.pg)

`Zip.list(bytes)` reads the central directory and checks local headers
without inflating payloads. `ZipEntry` includes path, directory flag,
method, original and compressed sizes, signed 32-bit CRC bits and byte
offsets. For portable metadata only, import `ZipDirectory` from
`packages/zip/reader.pg` and call `ZipDirectory.list(bytes)`.

`Zip.read(bytes,name,limit)` selects one exact path, checks the declared
size before decompression, then checks the extracted size and CRC-32.
The output limit defaults to 8 MiB and can be set from zero to 16 MiB.
Only the selected payload is checked. The complete archive must fit in
memory. This API returns bytes and never creates filesystem paths.

The reader accepts single-disk ZIP32 archives with up to 4096 entries,
stored or DEFLATE data, ASCII names or names flagged as UTF-8, and
ordinary 32-bit data descriptors. It rejects encrypted entries, duplicate
paths, overlapping records, Unix symlink entries, backslashes, colons,
absolute paths and dot or empty components. It does not support ZIP64,
multipart archives or legacy code pages. CRC-32 detects accidental
corruption and supplies no authenticity guarantee.
