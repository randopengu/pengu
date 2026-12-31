# Parallel work in Pengu

Use a pure function on an array of integers. The caller waits for the batch
and gets a new array in input order. The compiler checks the kernel and emits
the same worker instruction for an annotated pool or an explicit width.

```pengu
import {Parallel} from "packages/concurrent";

component Example {
    function square(x:int):int {return x*x;}
    function main():int {
        let xs=Parallel.range(1,5);
        let ys=xs.map(square,4);
        return Parallel.sum(ys,12);
    }
}
```

This returns 42. A single `parallelMapReduce(square,xs,12,4)` produces the
same total without exposing an intermediate array. Try the
[pixel example](../demos/workers/pixels.pg) for a map, a predicate and
a reduction, or the [pool example](../tests/programs/concurrent/map.pg) for
`@worker pool[4]` followed by `xs.map(square)`.

    bin/pengu run demos/workers/pixels.pg main --vm --stats
    bin/pengu run demos/workers/pixels.pg main --jit --stats
    bin/pengu run tests/cases/concurrent.pg batch --jit --stats --fuel 100000000

The first two calls return 404. The third processes 32,768 inputs twice
and returns 198347187. Compare `peakActiveThreads` with `threadsStarted`.
The former measures overlapping work, while the latter counts thread creation.
`joinedWorkerThreads` counts completed chunks across batches. `vmItems` and
`nativeItems` identify which engine ran each item. Tiny batches can finish
before another thread starts running. Creating threads and copying data
can cost more than a short calculation.

## What the compiler accepts

* `xs.map(kernel, width)` accepts an integer literal from 1 through 16.
  When the width is omitted, a declared pool supplies it. Without
  either, [ordinary map](SYNTAX.md#strings-and-arrays) iterates in order
  on the caller and permits captures. An explicit width overrides a pool. `parallelMapReduce(kernel, xs,
  seed, width)` takes a literal from 2 through 16. The seed is added once
  using signed 32-bit wrapping arithmetic.
* A kernel is a named function, a qualified function such as
  `Parallel.identity`, or a lambda such as `(x)=>x*x`. It takes one
  `int` and returns one `int`. Local integer and boolean calculations and
  forward branches are allowed. The compiler rejects calls, captures,
  object and component state, I/O, loops and nested workers. Station's
  separate Wasm verifier admits a narrower set of scalar operations.
* The caller owns its data. Jobs receive scalar copies and cannot mutate
  the caller's arrays. At most one active worker per element is needed.
  Empty maps yield an empty array and empty reductions yield the seed.
  VM, LLVM and the JS loader accept up to 65,536 elements per batch.
  Station accepts up to 4,096. Memory and instruction budgets still apply.
* VM and LLVM divide remaining fuel deterministically among the inputs.
  In a threaded batch the lowest failing input index wins, regardless of
  completion order. A failed batch returns no partial result. Wasm running
  locally reports its regular trap.

The separate [async example](../tests/programs/concurrent/async.pg) submits two
scalar jobs and awaits them in reverse order. Native VM and LLVM enforce
single ownership of up to 16 futures per coordinator and join outstanding
jobs on exit. Station also supplies task imports. Node and browser Wasm
execute these async calls locally. The threaded JS runtime path applies
to `map` and `parallelMapReduce`.

## Awaiting I/O on Node

`pengu node` supports suspending functions. An `async wasm function` is a
Promise-returning host import. An `async function` in Pengu uses the resolved
type as its result. A call starts immediately and produces a `Promise<T>`.
The Wasm stack suspends at `await` while the Node event loop makes progress.

```pengu
import {NodeAsync} from "packages/node/async.pg";
import {NodeProcess} from "packages/node/runtime.pg";
component Example {
    async function read(path:string):string {
        return await NodeAsync.readText(path);
    }
    async function main():void {
        const args=NodeProcess.argv().slice(2);
        if(args.length!=1){NodeProcess.setExitCode(2.0);return;}
        const pending:Promise<string> = this.read(args[0]);
        try{log(await pending);}
        catch(message){NodeProcess.write(true,message);NodeProcess.setExitCode(1.0);}
    }
}
export {Example}
```

Save as `example.pg` and run `bin/pengu node example.pg -- file.txt`.
Relative paths in `readText` and `writeText` use the program root.
`NodeProcess.resolvePath` resolves a path against the working directory.
`NodeAsync.turn()` yields a microtask. `NodeAsync.immediate()` waits for
Node's check phase and `NodeAsync.sleep(ms)` waits on a timer with a
decimal delay. A rejected host operation throws a string through Pengu's normal
`catch` and `finally` flow. The launcher waits for completion before cleanup.

The integer kernel ABI stays available. A zero- or one-int function returning
int with no await remains a worker kernel and must obey the kernel rules.
An integer coordinator that directly awaits a suspending function gains a
Promise-returning entry. The worker future rules still apply to submitted
kernels. Use a concrete signature and the Node Wasm host for suspending calls.

### Saving work for later

Store a promise in a local variable, a typed array or component state. An
ordinary function can start an operation, return the promise or pass it to
another function. Only an async function can await it. Awaiting it again
returns the original result or throws the same rejection. The example below
starts both reads before waiting for either one.

```pengu
import {NodeAsync} from "packages/node/async.pg";
component Reads {
    state {first:Promise<string> | null=null;}
    function start(path:string):void {this.first=NodeAsync.readText(path);}
    async function main():void {
        this.start("a.txt");
        const second=NodeAsync.readText("b.txt");
        const pending=this.first as Promise<string>;
        log(await second);
        log(await pending);
        log(await pending);
    }
}
export {Reads}
```

Each promise owns one result cell in the originating Wasm instance. The host
keeps only pending jobs. Await outstanding work before closing an instance.
Promises do not cross module memories or the public scalar calling interface.
A bare expression that discards a promise is a compile error.

The launcher enables WebAssembly JSPI on Node 24. For direct imports of
`platform/node/host.mjs` use `node --experimental-wasm-jspi` on that version.
`nodeProgram` exposes a typed `invoke` function and `close`. Await an async
`invoke` before closing or using another public entry of that instance.
The custom sections `pengu.async.v1` and `pengu.suspending.v1` list the
promising exports and suspending imports. `pengu.suspending.i64.v1` marks
imports whose error return slot requires a BigInt. Synchronous programs
need no JSPI support. Run the regression tests with
`bin/node --experimental-wasm-jspi --test tests/node-{async,promises,events}.mjs`.

## Hosts and lifecycle

| Target | Execution |
| --- | --- |
| Native PGI | A bounded pool of OS threads per invocation. Each worker uses an isolated VM or LLVM context. |
| Node | Generated loader, `node:worker_threads`, one private Wasm instance per worker. The pool grows on demand and is released when the exported call returns. |
| Browser in an isolated dedicated worker | Nested Web Workers use private Wasm instances. The loader starts the pool before returning. Release it with `dispose()`. |
| Browser window or non-isolated context | Ordered loop in the generated Wasm. The window never waits on an atomic operation. |
| PGX and C host | Ordered Wasm loop. |
| Station | [Pengu host](../platform/wasm/README.md), WAMR, verified pure kernels and native threads. |

The Node and browser targets produce identical Wasm bytes for a .pg source.
Use the generated loader for modules containing worker operations. The
compiler adds the reserved `env.__pengu_dispatch` import only when those
operations occur, including in imported code. Modules without these operations
need no scheduler. The compiler itself remains import-free.

    bin/pengu build demos/workers/pixels.pg --target node -o pixels.wasm

```js
import {readFileSync} from 'node:fs';
import {loadPenguModule} from './pixels.mjs';

const app = await loadPenguModule(readFileSync('pixels.wasm'), undefined, {workers: 4});
try {
    console.log(app.exports.Pixels_main(), app.workerStats);
} finally {
    app.dispose();
}
```

Use the same loader API with the generated .js file for the browser.
A dedicated worker needs a secure, cross-origin isolated context, typically
served with `Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp`. Its content security policy
must allow worker blob URLs. A direct MessagePort lets each nested worker
receive jobs while the dedicated coordinator waits. A startup or batch
timeout of 15 seconds causes an error. A timed-out pool is discarded.

The optional `workers` cap is 1–16, defaulting to 16 in Node and 4 in the
browser. Zero requests local execution. `workerStats.mode` is `node`, `web`,
`local` or `none`. On Node, `threadIds` contains the IDs from the last
nonempty batch. The scheduler exchanges integer chunks and completion
records via SharedArrayBuffer and Atomics. The mapper runs in compiled
Pengu code. The generated Wasm performs the final reduction on the caller.
Workers skip application startup and reject guest calls to host services.

For custom hosts using the source `platform/web/loader.mjs` directly, pass
`createWorkers: createPenguWorkerPool` from `platform/web/workers.mjs` in
the loader options to enable scheduling. Without this hook the source
loader selects local Wasm. The legacy Node helper `runtime.parallelMapReduce`
is a separate JavaScript API. It invokes JS callbacks on the caller to
preserve captures and uses workers for partial sums.

## The concurrent package

`Parallel.range(start,end)` creates consecutive integers up to an exclusive
end. `Parallel.compact(values,mask)` retains values with nonzero mask entries
in original order. `Parallel.sum(values,seed)` and `Parallel.countNonzero(values)`
use four-way worker reductions. The default seed is zero.

The following objects manage callbacks on a single coordinator. They have
independent state per instance. No object, lock or queue is shared between
OS threads. Use a detached integer snapshot as input to a worker batch.

| Component | Coordinator behavior |
| --- | --- |
| `Mutex()` | `lock(callback)` and `unlock()` hand off in FIFO order. `tryLock()` returns a boolean. |
| `Semaphore(n)` | `acquire(callback)` queues when permits run out. `release()` transfers one permit. `tryAcquire()` never queues. |
| `Barrier(n)` | `await(callback)` releases a generation once n parties arrive. `reset()` discards pending callbacks. |
| `Channel<T>()` | FIFO rendezvous. With positive capacity, sends are acknowledged until the buffer fills. |
| `BlockingQueue<T>(capacity)` | A positive-capacity channel. The acknowledgement of a pending send waits for room. The coordinator remains free to consume. |
| `ConcurrentHashMap<K,V>()` | Callback-based stdlib HashMap with detached `keys()` and `values()`. |
| `CopyOnWriteArrayList<T>()` | Updates replace the backing array. `snapshot()` and `toArray(callback)` return shallow copies. |
| `ConcurrentLinkedQueue<T>()` | FIFO callbacks backed by the stdlib Queue. |

Pass initial values to constructors. Pengu reserves `init()` for lifecycle
initialization. Without a callback, `lock()` and `acquire()` throw if the
resource is busy. A successful acquisition needs an explicit release.
Callbacks run synchronously and can reenter their coordinator. A full queue
retains submitted values and acknowledgements in memory, so producers
should wait for acknowledgement before submitting more work. `close()`
rejects new sends and permits draining submitted values. Use
`receiveOrClosed(callback)` to observe a null end marker. A plain
`receive(callback)` only delivers values. See [the tests](../tests/cases/concurrent.pg).

## Verification

    bin/pengu node tests/concurrency.pg --root .
    bin/pengu node tests/concurrency.pg --root . -- --browser --station
    bin/pengu node tests/parity.pg --root .

The optional checks require Playwright and Chrome, and the built Station
host respectively. The tests check actual overlap and Node thread IDs,
result order, signed overflow, empty and single-element batches, worker
limits, impure kernels, deterministic failure indices, callback queues,
and reuse after failure. The browser test serves an isolated document
from memory and exercises the window and a dedicated worker separately.

### Deferred callbacks on Node

Import `NodeDeferred` from `packages/node/deferred.pg`. The executor passed to
`NodeDeferred.create((resolve,reject)=>{ ... })` runs eagerly. Both callbacks can
escape into timers or event listeners. The first resolution, string rejection
or synchronous throw wins. For typed values use a fresh `open()` handle and
store the value in guest memory only if `resolve(id)` returns true. Call
`wait(id)` once per handle and share the resulting Promise for repeated awaits.
The Node host drains scheduled callbacks across linked modules before disposal.
Use `NodeDeferred.timer(callback,ms)` for a cancellable one-shot timeout.
Its integer token is local to the host instance. `NodeDeferred.cancel(token)`
clears the timer and releases its event reference exactly once. Cancelling
again or after dispatch has no effect.

A platform-specific component imports `NodePlatform` from
`packages/node/platform.pg` and calls `requireOS(1)` for Darwin or
`requireOS(2)` for Windows at the start of init. The host checks the numeric
tag before the guest memory is available.

### Child processes on Node

Import `NodeChild` and `ExecError` from `packages/node/child.pg`.
`NodeChild.execFile(file,args,timeout,done)` passes strings directly as argv
without a shell. A zero timeout disables the deadline. The callback receives
a nullable error and UTF-8 stdout and stderr. A numeric exit status, spawn
error string or absent code is preserved in `error.code`. The Node graph
keeps the guest alive until completion. Closing the program explicitly
requests termination of its direct children and detaches the callbacks.
Run only trusted programs. Test with `tests/node-child.mjs`.

### Runtime account information

Import `NodeUser` and `NodeProcess` from `packages/node/runtime.pg`.
`NodeProcess.userInfo()` reads the current account once per call at runtime.
The host passes username, home directory, nullable shell and numeric IDs to
a guest constructor in one callback. Compiling the module does not read
the account. The API supports UTF-8 strings only.

### Chained work

The TS frontend lowers each Promise link to an async Pengu method that awaits
the preceding Promise. Bound arguments are evaluated at link creation.
A recovery link catches the preceding failure and propagates any new failure
to the following link. No additional JavaScript source is loaded at runtime.
For keyed memoization use the standard HashMap with a record around the
cached value so that a null result remains distinguishable from a miss.
NodeProcess.home(), joinPath(parts) and normalize(text, form) use Node host
semantics at runtime.
