// Browser bridge for splice.mjs + "pengu wasm spliced.pg pengu.wasm".
// Only register frames live in Pengu's arena. Pointers, globals and indirect
// calls always refer to the original linked Wasm instance.
import {memory} from '../../platform/abi.mjs';
import {loadPenguModule} from '../../platform/web/loader.mjs';

function read(s, p, wide) {
  return wide ? (BigInt(s[p + 1]) << 32n) | BigInt(s[p] >>> 0) : s[p];
}
function write(s, p, value, wide) {
  if (wide) {
    s[p] = Number(BigInt.asIntN(32, value));
    s[p + 1] = Number(value >> 32n);
  } else s[p] = value;
}

function handle(event, s, ex, mem, cache) {
  const a = event.args;
  switch (event.kind) {
    // The generated Wasm thunks reinterpret floats before crossing the JS
    // boundary and perform the original typed call_indirect (including traps).
    case 'call': case 'indirect': {
      const fn = ex[event.export], wide = event.wideArgs;
      if (!a.length) return fn();
      if (a.length === 1) return fn(read(s, a[0], wide?.[0]));
      if (a.length === 2) return fn(read(s, a[0], wide?.[0]), read(s, a[1], wide?.[1]));
      return fn(...a.map((p, i) => read(s, p, wide?.[i])));
    }
    case 'global-get': return ex[event.export].value;
    case 'global-set': ex[event.export].value = read(s, a[0], event.wideArgs?.[0]); return;
    case 'load': case 'store': {
      const buffer = mem.buffer;
      if (cache.view?.buffer !== buffer) cache.view = new DataView(buffer);
      const view = cache.view;
      const addr = (s[a[0]] >>> 0) + event.offset, size = event.bytes;
      if (addr + size > view.byteLength) throw new WebAssembly.RuntimeError('out of bounds memory access');
      if (event.kind === 'store') {
        if (size === 8) view.setBigInt64(addr, read(s, a[1], true), true);
        else if (size === 4) view.setUint32(addr, s[a[1]], true);
        else if (size === 2) view.setUint16(addr, s[a[1]], true);
        else if (size === 1) view.setUint8(addr, s[a[1]]);
        else throw Error('Invalid store width ' + size);
        return;
      }
      if (size === 8) return view.getBigInt64(addr, true);
      let value;
      if (size === 4) value = event.signed ? view.getInt32(addr, true) : view.getUint32(addr, true);
      else if (size === 2) value = event.signed ? view.getInt16(addr, true) : view.getUint16(addr, true);
      else if (size === 1) value = event.signed ? view.getInt8(addr) : view.getUint8(addr);
      else throw Error('Invalid load width ' + size);
      return event.wideValue ? BigInt(value) : value;
    }
    case 'memory-size': return mem.buffer.byteLength / 65536;
    case 'memory-grow':
      try { return mem.grow(s[a[0]] >>> 0); }
      catch (error) { if (error instanceof RangeError) return -1; throw error; }
    case 'memory-copy': case 'memory-fill': {
      const bytes = new Uint8Array(mem.buffer);
      const dst = s[a[0]] >>> 0, src = s[a[1]] >>> 0, size = s[a[2]] >>> 0;
      const copy = event.kind === 'memory-copy';
      if (dst + size > bytes.length || (copy && src + size > bytes.length))
        throw new WebAssembly.RuntimeError('out of bounds memory access');
      if (copy) bytes.copyWithin(dst, src, src + size);
      else bytes.fill(src & 255, dst, dst + size);
      return;
    }
    default: throw Error('Unknown Wasm event ' + event.kind);
  }
}

export async function instantiateBrowser(module, pengu, specs, imports = {}, importedMemory, clientModule) {
  const runtime = await loadPenguModule(pengu);
  const api = runtime.exports, arena = memory(() => api);
  // A register handle can move even without memory.grow. Resolve it on
  // every return and reuse the typed array only for the same live span.
  let header;
  function registers(frame) {
    const ptr = api.__pengu_view(frame.ptr);
    const buffer = api.memory.buffer;
    const s = frame.words;
    if (s && s.buffer === buffer && s.byteOffset === ptr + 4 &&
        s.length === header.getInt32(ptr, true)) return s;
    frame.words = arena.raw(ptr);
    if (header?.buffer !== buffer) header = new DataView(buffer);
    return frame.words;
  }
  const counts = Object.create(null), implementations = Object.create(null);
  // For a large binary the entry points stay at their original indices. A
  // dedicated table connects them to a small module of typed Wasm thunks.
  const client = clientModule && await WebAssembly.instantiate(clientModule, imports);
  const cache = {};
  let instance;
  for (const f of Object.values(specs)) {
    const target = f.direct ?? f.symbol;
    const run = api[target];
    if (typeof run !== 'function') throw Error('Missing Pengu export ' + target);
    counts[f.symbol] = 0;
    if (f.direct != null) {
      implementations[f.symbol] = (...args) => {
        if (!instance) throw Error('Pengu entry invoked before Wasm instance initialization');
        counts[f.symbol]++;
        return run(...args);
      };
      continue;
    }
    // Reuse allocations across calls, but keep suspended recursive frames alive.
    const free = [];
    implementations[f.symbol] = (...args) => {
      if (!instance) throw Error('Pengu entry invoked before Wasm instance initialization');
      counts[f.symbol]++;
      const frame = free.pop() ?? {ptr: arena.allocate(f.registers)};
      try {
        let s = registers(frame);
        s.fill(0);
        for (let i = 0; i < args.length; i++) write(s, f.paramSlots[i], args[i], f.wideParams[i]);
        for (;;) {
          frame.ptr = run(frame.ptr);
          s = registers(frame);
          if (s[1] === -1) return f.result ? read(s, 2, f.wideResult) : undefined;
          const event = f.events[s[1] - 1];
          if (!event) throw Error('Invalid event in ' + f.symbol);
          const ex = instance.exports;
          const value = handle(event, s, ex, client?.exports.memory ?? ex.memory ?? importedMemory, cache);
          // A nested call can grow the arena and detach the previous buffer.
          if (event.dest >= 0) {
            if (event.kind === 'call' || event.kind === 'indirect') s = registers(frame);
            write(s, event.dest, value, event.wideResult);
          }
        }
      } finally { free.push(frame); }
    };
  }
  if (!(module instanceof WebAssembly.Module)) module = await WebAssembly.compile(module);
  const env = {...imports, pengu: {...imports.pengu, ...implementations}};
  if (client) env.client = client.exports;
  instance = await WebAssembly.instantiate(module, env);
  if (client) {
    const table = client.exports.__pengu_dispatch;
    if (!(table instanceof WebAssembly.Table) || table.length !== Object.keys(implementations).length)
      throw Error('Pengu dispatch table does not match translated functions');
    for (let i = 0; i < table.length; i++) {
      const body = instance.exports['__pengu_body_' + i];
      if (typeof body !== 'function') throw Error('Missing Pengu body ' + i);
      table.set(i, body);
    }
    client.exports.__pengu_start?.();
    return {instance: client, module: clientModule, counts, sidecar: instance};
  }
  return {instance, module, counts};
}

// Append "export {__wbg_get_imports, __wbg_finalize_init};" to the generated
// wasm-bindgen JS copy. Its own initializer still owns state and start hooks.
export async function loadBindgen(glue, base, {client = false, onLinked} = {}) {
  async function fetchFile(name) {
    const response = await fetch(new URL(name, base));
    if (!response.ok) throw Error(name + ': HTTP ' + response.status);
    return response;
  }
  async function compile(name) {
    const response = await fetchFile(name);
    if (response.headers.get('content-type') === 'application/wasm')
      return WebAssembly.compileStreaming(response);
    return WebAssembly.compile(await response.arrayBuffer());
  }
  // The bindgen module may still be mounting its filesystem. Compile concurrently.
  const [module, pengu, specs, clientModule, bindings] = await Promise.all([
    compile('spliced.wasm'),
    compile('pengu.wasm'),
    fetchFile('spliced.json').then(r => r.json()),
    client ? compile('client.wasm') : undefined,
    glue
  ]);
  const result = await instantiateBrowser(module, pengu, specs, bindings.__wbg_get_imports(), undefined, clientModule);
  onLinked?.(result);
  bindings.__wbg_finalize_init(result.instance, result.module);
  return result;
}
