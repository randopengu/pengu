// Preserve captured JavaScript variables in the callback. Only plain numbers
// cross the worker boundary, in deterministic consecutive batches.
async function parallelMapReduce(values, map, parallelism = 2) {
  if (!Number.isInteger(parallelism) || parallelism < 1 || parallelism > 64)
    throw new RangeError('expected 1..64 workers');
  const mapped = Array.from(values, x => {
    const n = map(x);
    if (typeof n !== 'number' || !Number.isFinite(n)) throw new TypeError('expected finite numbers');
    return n;
  });
  if (!mapped.length) return 0;
  const {Worker} = await import('node:worker_threads');
  const script = new URL('data:text/javascript,' + encodeURIComponent(
    "import {parentPort, workerData} from 'node:worker_threads';" +
    'parentPort.postMessage(workerData.reduce((a,b)=>a+b,0));'
  ));
  const stride = Math.ceil(mapped.length / parallelism);
  const tasks = [];
  for (let i = 0; i < mapped.length; i += stride) {
    tasks.push(new Promise((resolve, reject) => {
      const worker = new Worker(script, {workerData: mapped.slice(i, i + stride)});
      worker.once('error', reject);
      worker.once('message', resolve);
      worker.once('exit', code => { if (code) reject(new Error('worker exit ' + code)); });
    }));
  }
  return (await Promise.all(tasks)).reduce((a, b) => a + b, 0);
}
