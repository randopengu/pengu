import { loadPenguSession } from './session.js'

async function fetchFile(path, format) {
  const response = await fetch(path)
  if (!response.ok) throw Error(path + ' returned ' + response.status)
  return response[format]()
}

async function load(module, _, { imports }) {
  const { exports } = await WebAssembly.instantiate(module, { env: imports })
  return { exports, memory: exports.memory }
}

async function run(module, inputs, records) {
  const session = await loadPenguSession(load, module)
  session.reset()
  for (const [index, input] of inputs.entries()) {
    session.step(...input)
    records.set(session.words(), index * session.frameSize())
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', records))
  return {
    // Frame begins with eight fields, followed by Player.x, Player.y, Player.z.
    z: session.words()[10],
    mode: session.currentMode(),
    sha256: Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
  }
}

async function compare() {
  const [bytes, text, expected] = await Promise.all([
    fetchFile('client.wasm', 'arrayBuffer'),
    fetchFile('mission.trace', 'text'),
    fetchFile('expected.json', 'json')
  ])
  const inputs = text.trim().split(/\r?\n/).map(line => line.split(/\s+/).slice(0, 3).map(Number))
  if (inputs.length !== 2184 || inputs[2147][0] !== 65) throw Error('Unrecognized input recording')
  const module = await WebAssembly.compile(bytes)
  const frameSize = (await loadPenguSession(load, module)).frameSize()
  const records = new Int32Array(inputs.length * frameSize)
  const original = await run(module, inputs, records)
  inputs[2147][0] = 64
  const late = await run(module, inputs, records)
  const runs = [original, late]
  postMessage({ runs, frames: inputs.length, expected, match: runs.every((r, i) => r.sha256 === expected[i]) })
}

compare().catch(error => postMessage({ error: error.message }))
