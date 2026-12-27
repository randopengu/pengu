const element = id => document.getElementById(id)
const video = document.querySelector('video')
const watch = element('watch')
const run = element('run')
const result = element('result')
const digests = element('digests')

watch.hidden = false
video.controls = false
watch.onclick = () => {
  watch.hidden = true
  video.controls = true
  video.focus()
  video.play().catch(() => {
    if (video.error) video.replaceWith(Object.assign(document.createElement('a'), {
      href: 'pengu.mp4', textContent: 'Download the MP4'
    }))
  })
}

function onResult({ error, match, frames, runs, expected }) {
  run.disabled = false
  run.textContent = 'Run again'
  result.dataset.pass = String(Boolean(match))
  if (error) {
    result.textContent = 'Replay failed. ' + error
    return
  }
  runs.forEach(({ z, mode }, index) => {
    element('z' + index).textContent = z
    element('mode' + index).textContent = ({ 2: 'Playing', 5: 'Sector clear' })[mode] ?? mode
  })
  result.textContent = match
    ? 'Both runs match the desktop results across all ' + frames.toLocaleString('en-US') + ' ticks.'
    : 'The browser and desktop digests differ. See the hashes below.'
  digests.querySelector('pre').textContent = runs.map(({ sha256 }, index) =>
    (index ? 'One tick late' : 'Original') + '\nBrowser   ' + sha256 + '\nDesktop   ' + expected[index]
  ).join('\n\n')
  digests.hidden = false
}

run.hidden = false
run.onclick = () => {
  run.disabled = true
  run.textContent = 'Running…'
  digests.hidden = true
  delete result.dataset.pass
  result.textContent = 'Replaying both recordings in WebAssembly…'
  for (const id of ['z0', 'z1', 'mode0', 'mode1']) element(id).textContent = '—'
  try {
    const worker = new Worker('replay.js', { type: 'module' })
    const timer = setTimeout(() => finish({ error: 'Timed out. Please retry.' }), 60000)
    function finish(message) {
      clearTimeout(timer)
      worker.terminate()
      onResult(message)
    }
    worker.onmessage = event => finish(event.data)
    worker.onerror = () => finish({ error: 'Could not start the browser worker.' })
  } catch (error) {
    onResult({ error: error.message })
  }
}
