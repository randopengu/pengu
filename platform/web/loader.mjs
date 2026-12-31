// No compiler, VM or game loop runs here. Expose typed WebAssembly exports.
export async function loadPenguModule(bytes, unused, options = {}) {
  const imports = options.imports || {};
  if (Object.keys(imports).some(name => name.startsWith('__pengu_'))) {
    throw new TypeError('reserved Pengu runtime import');
  }
  const module = bytes instanceof WebAssembly.Module ? bytes : await WebAssembly.compile(bytes);
  const dom = typeof createPenguDOM === 'function' ? createPenguDOM() : null;
  const log = options.log ?? (value => console.log(value));
  function stringAt(p) {
    if (p === 0) return '';
    const words = new Uint32Array(raw.memory.buffer);
    const at = p >>> 2, n = words[at];
    if (p < 0 || p % 4 || at >= words.length || n > words.length - at - 1)
      throw new RangeError('invalid Pengu string');
    let text = '';
    for (let i = 0; i < n; i += 2048) {
      text += String.fromCharCode(...words.subarray(at + 1 + i, at + 1 + Math.min(n, i + 2048)));
    }
    return text;
  }
  const io = {
    ClockPort_sample(handle) {
      const p=raw.__pengu_view(handle),data=new DataView(raw.memory.buffer);
      if(data.getInt32(p,true)!==2)throw new RangeError('Expected two clock words');
      const now=globalThis.process?.hrtime?.bigint?.() ?? BigInt(Math.floor(performance.now()*1e6));
      data.setBigInt64(p+4,now,true);
      return 0;
    },
    __pengu_dispatch(id, src, width) {
      if (pool) return pool.dispatch(raw, id, src, width);
      if (new DataView(raw.memory.buffer).getUint32(src, true) > 65536)
        throw new RangeError('parallel input exceeds limit 65536');
      ++workerStats.batches;
      return 0;
    },
    __console_log_int: log,
    __console_log_bool: x => log(Boolean(x)),
    __console_log_float: log,
    __console_log_i64: x => log(String(x)),
    __console_log_units: p => log(stringAt(p)),
    __pengu_f32_sin: x => Math.fround(Math.sin(Math.fround(x))),
    __pengu_f32_cos: x => Math.fround(Math.cos(Math.fround(x))),
    __pengu_f32_atan2: (y, x) => Math.fround(Math.atan2(Math.fround(y), Math.fround(x))),
    __pengu_f32_hypot: (x, y) => Math.fround(Math.hypot(Math.fround(x), Math.fround(y))),
    __pengu_f32_powf: (x, y) => {
      const a = Math.fround(x), b = Math.fround(y);
      if (b === 0 || (a === 1 && !Number.isFinite(b))) return 1;
      return Math.fround(Math.pow(a, b));
    },
    __pengu_f32_asin: x => Math.fround(Math.asin(Math.fround(x))),
    __pengu_f32_exp: x => Math.fround(Math.exp(Math.fround(x))),
    __pengu_f64_sin: Math.sin,
    __pengu_f64_cos: Math.cos,
    __pengu_f64_asin: Math.asin,
    __pengu_f64_acos: Math.acos,
    __pengu_f64_atan2: Math.atan2,
    __pengu_f64_powf: (a, b) => (b === 0 || (a === 1 && !Number.isFinite(b))) ? 1 : Math.pow(a, b)
  };
  const instance = await WebAssembly.instantiate(module, {env: {...imports, ...io, ...dom?.imports}});
  const raw = instance.exports;
  options.bind?.(raw);
  const dispatch = WebAssembly.Module.imports(module).some(item => item.name === '__pengu_dispatch');
  const factory = options.createWorkers ?? (typeof createPenguWorkerPool === 'function' && createPenguWorkerPool);
  const pool = dispatch && factory ? await factory(module, options) : null;
  const workerStats = pool?.stats ?? {mode: dispatch ? 'local' : 'none', batches: 0, threadsStarted: 0};
  try { raw.__pengu_start?.(); }
  catch (cause) { pool?.close(); throw cause; }
  finally { pool?.release(); }
  const api = Object.create(null);
  let busy = false;
  function failure(cause) {
    if (cause instanceof WebAssembly.RuntimeError) {
      if (raw.__pengu_fault?.value === 1) throw new RangeError('array index out of bounds', {cause});
      const message = raw.__pengu_exception?.value;
      if (message) throw new Error(stringAt(message), {cause});
    }
    throw cause;
  }
  for (const [name, value] of Object.entries(raw)) {
    if (typeof value !== 'function') {
      api[name] = value;
      continue;
    }
    const promised = options.asyncEntries?.has(name) ? WebAssembly.promising(value) : null;
    api[name] = (...args) => {
      if (busy) throw Error('Cannot reenter a suspended Pengu instance');
      if (promised) {
        busy = true;
        return promised(...args).catch(failure).finally(() => {busy = false; pool?.release();});
      }
      try { return value(...args); }
      catch (cause) { failure(cause); }
      finally { pool?.release(); }
    };
  }
  const runtime = {module, instance, workerStats, exports: api, memory: raw.memory};
  function names(section) {
    const [data] = WebAssembly.Module.customSections(module, section);
    return new Set(data ? new TextDecoder().decode(data).split('\n') : []);
  }
  const strings = names('pengu.strings.v1'), booleans = names('pengu.booleans.v1');
  // The raw ABI exposes all three values as i32. Only declarations tell
  // an integer from a bool or an address. Leave exports available to hosts.
  runtime.invoke = (name, ...args) => {
    if (typeof raw[name] !== 'function' || raw[name].length !== args.length)
      throw new TypeError('Invalid Pengu entry or argument count: ' + name);
    const value = api[name](...args);
    const decode = result => strings.has(name) ? stringAt(result) : booleans.has(name) ? Boolean(result) : result;
    return options.asyncEntries?.has(name) ? value.then(decode) : decode(value);
  };
  runtime.dispose = () => pool?.close();
  if (dom) runtime.reactive = dom.connect(api);
  if (typeof parallelMapReduce === 'function') runtime.parallelMapReduce = parallelMapReduce;
  return runtime;
}
