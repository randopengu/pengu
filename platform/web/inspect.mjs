// Included only in local builds with PENGU_DEVTOOLS=1. Expose snapshots, never
// the instance, mutable memory, input events, arguments or live references.
function inspectPenguRoot(root, kind, title, fields) {
  let serial = 0;
  const recent = [];
  Object.defineProperty(root, '__penguSnapshotV1', {
    value: () => [kind, title, fields(), recent.map(row => row.slice())]
  });
  return (event, entry) => {
    recent.unshift([String(++serial), String(Math.round(performance.now())), event, entry]);
    if (recent.length > 32) recent.pop();
  };
}

function inspectPenguView(root, component, app) {
  const prefix = 'get_' + component + '_';
  const getters = Object.keys(app.exports).filter(k => k.startsWith(prefix)
    && typeof app.instance.exports[k] === 'function' && app.instance.exports[k].length === 0).slice(0, 96);
  return inspectPenguRoot(root, 'PGX', component, () =>
    getters.map(k => [k.slice(prefix.length), String(app.invoke(k)).slice(0, 256)]));
}

function inspectPenguMedia(root, app, canvas, title, schema) {
  const log = inspectPenguRoot(root, 'Media', title, () => {
    const rows = [['currentMode', String(app.currentMode())], ['active', String(!!app.active())],
      ['surface', canvas.width + ' × ' + canvas.height]];
    if (schema.length) {
      const words = app.words();
      if (words.length === schema[0]) {
        for (const [name, pos] of schema.slice(1, 94)) rows.push([name, String(words[pos])]);
      }
    }
    return rows;
  });
  let mode = String(app.currentMode());
  new MutationObserver(() => {
    const next = canvas.dataset.mode;
    if (next !== mode) {
      log('mode', mode + ' → ' + next);
      mode = next;
    }
  }).observe(canvas, {attributes: true, attributeFilter: ['data-mode']});
}
