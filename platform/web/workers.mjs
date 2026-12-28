// The generated loader includes this module for .pg programs. Each worker
// instantiates the same verified scalar kernel with private memory and globals.
// No guest instance, application import or JS mapper crosses this boundary.
function penguWorkerMain(port, threadId) {
  let api;
  function isolate(module) {
    const imports = Object.create(null);
    for (const {module: name, kind, name: key} of WebAssembly.Module.imports(module)) {
      if (kind !== 'function') throw Error('expected private worker memory');
      (imports[name] ??= Object.create(null))[key] = () => { throw Error('worker host access'); };
    }
    // Skip __pengu_start. Initializers are only run by the coordinator.
    return new WebAssembly.Instance(module, imports).exports;
  }
  function run({module, name, data, control, lane, start, end, stride}) {
    let i = start, status = 1;
    const at = 4 + lane * stride;
    try {
      api ??= isolate(module);
      const kernel = api[name];
      control[at + 1] = threadId;
      // Wait until every instance is ready. Count activity only after release.
      Atomics.add(control, 0, 1);
      Atomics.notify(control, 0);
      Atomics.wait(control, 1, 0);
      const active = Atomics.add(control, 2, 1) + 1;
      let peak = Atomics.load(control, 3);
      while (active > peak) {
        if (Atomics.compareExchange(control, 3, peak, active) === peak) break;
        peak = Atomics.load(control, 3);
      }
      try {
        for (; i < end; ++i) data[i] = kernel(data[i]);
      } finally {
        Atomics.sub(control, 2, 1);
      }
    } catch (error) {
      status = -1 - i;
      const message = String(error.message);
      for (let j = 0; j < message.length && j < stride - 3; ++j)
        control[at + 2 + j] = message.charCodeAt(j);
      if (!api) {
        Atomics.add(control, 0, 1);
        Atomics.notify(control, 0);
      }
    } finally {
      Atomics.store(control, at, status);
      Atomics.notify(control, at);
    }
  }
  if (threadId) port.on('message', run);
  else port.onmessage = event => run(event.data);
}

export async function createPenguWorkerPool(module, options = {}) {
  const node = typeof process !== 'undefined' && !!process.versions?.node;
  const maximum = options.workers ?? (node ? 16 : 4);
  if (!Number.isInteger(maximum) || maximum < 0 || maximum > 16)
    throw new RangeError('expected 0..16 workers');
  const dedicated = typeof DedicatedWorkerGlobalScope !== 'undefined' &&
    globalThis instanceof DedicatedWorkerGlobalScope && globalThis.crossOriginIsolated;
  if (!maximum || (!node && !dedicated)) return null;
  const Worker = node ? (await import('node:worker_threads')).Worker : globalThis.Worker;
  const program = node ?
    "import {parentPort, threadId} from 'node:worker_threads';(" + penguWorkerMain + ')(parentPort, threadId)' :
    'self.onmessage=e=>{(' + penguWorkerMain + ')(e.data, 0);postMessage(1)}';
  let script, disposed = false;
  const pool = [];
  const stats = {mode: node ? 'node' : 'web', batches: 0, items: 0, threadsStarted: 0,
    peakActiveThreads: 0, threadIds: []};

  function ensure(count) {
    script ??= node ? new URL('data:text/javascript,' + encodeURIComponent(program)) :
      URL.createObjectURL(new Blob([program], {type: 'text/javascript'}));
    while (pool.length < count) {
      const worker = new Worker(script, node ? {execArgv: []} : {});
      // A startup failure cannot deliver an event to a blocked coordinator.
      // Bound that wait; do not let a late error crash an unrelated call.
      if (node) {
        worker.on('error', error => { stats.error = error.message; });
        worker.unref();
      }
      if (!node) {
        // A direct MessagePort delivers work while the browser coordinator
        // is blocked in Atomics.wait. Worker.postMessage can stall there.
        const {port1, port2} = new MessageChannel();
        worker.channel = port1;
        worker.postMessage(port2, [port2]);
      }
      pool.push(worker);
      ++stats.threadsStarted;
    }
  }
  function close() {
    disposed = true;
    release();
  }
  function release() {
    for (const worker of pool) { worker.channel?.close(); worker.terminate(); }
    pool.length = 0;
    if (!node && script) URL.revokeObjectURL(script);
    script = undefined;
  }
  function dispatch(api, id, src, workers) {
    if (disposed) throw Error('Pengu workers disposed');
    const name = '__pengu_kernel_' + id;
    if (id < 0 || typeof api[name] !== 'function' || workers < 1 || workers > 16)
      throw new RangeError('invalid Pengu worker descriptor');
    const words = new Int32Array(api.memory.buffer);
    const at = src >>> 2;
    const length = words[at];
    if (src < 12 || src % 4 || at >= words.length || length < 0 || length > 65536 ||
        length > words.length - at - 1) throw new RangeError('invalid worker input (limit 65536)');
    if (!length) return 0;
    const count = Math.min(maximum, workers, length);
    ensure(count);
    const stride = 128;
    const control = new Int32Array(new SharedArrayBuffer((4 + count * stride) * 4));
    const data = new Int32Array(new SharedArrayBuffer(length * 4));
    data.set(words.subarray(at + 1, at + 1 + length));
    const deadline = performance.now() + 15000;
    function wait(index, value) {
      if (Atomics.wait(control, index, value, deadline - performance.now()) === 'timed-out') {
        close();
        throw Error('Pengu worker timed out');
      }
    }
    for (let lane = 0; lane < count; ++lane) {
      const start = Math.floor(length * lane / count), end = Math.floor(length * (lane + 1) / count);
      (pool[lane].channel ?? pool[lane]).postMessage({module, name, data, control, lane, start, end, stride});
    }
    let ready;
    while ((ready = Atomics.load(control, 0)) < count) wait(0, ready);
    Atomics.store(control, 1, 1);
    Atomics.notify(control, 1);
    let failure;
    const ids = [];
    for (let lane = 0; lane < count; ++lane) {
      const pos = 4 + lane * stride;
      while (!Atomics.load(control, pos)) wait(pos, 0);
      if (control[pos + 1]) ids.push(control[pos + 1]);
      if (control[pos] < 0 && !failure) {
        const text = String.fromCharCode(...control.subarray(pos + 2, pos + stride)).split('\0')[0];
        failure = Error('parallel input ' + (-1 - control[pos]) + ': ' + text);
      }
    }
    stats.threadIds = ids;
    stats.peakActiveThreads = Math.max(stats.peakActiveThreads, Atomics.load(control, 3));
    ++stats.batches;
    if (failure) throw failure;
    stats.items += length;
    const out = api.__pengu_array(length, 4);
    new Int32Array(api.memory.buffer, out + 4, length).set(data);
    return out;
  }
  if (!node) {
    // Browser worker creation needs the parent's event loop. Finish startup
    // before a synchronous export can park the coordinator in Atomics.wait.
    let timer;
    try {
      ensure(maximum);
      const ready = pool.map(worker => new Promise((resolve, reject) => {
        worker.onmessage = resolve;
        worker.onerror = event => reject(Error(event.message || 'Web Worker startup failed'));
      }));
      await Promise.race([Promise.all(ready), new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('Web Worker startup timed out')), 15000);
      })]);
    } catch (error) {
      close();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  return {dispatch, close, release: node ? release : () => {}, stats};
}
