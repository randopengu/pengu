import {bindPengu} from "./abi.mjs";

// The only expression run on the inspected page. No user or page text enters
// its source. Return plain data and recheck it in the extension's own realm.
function probe() {
  const roots = document.querySelectorAll("pengu-root");
  const samples = [];
  for (let i = 0; i < Math.min(16, roots.length); i++) {
    const root = roots[i];
    if (typeof root.__penguSnapshotV1 === "function") {
      samples.push(root.__penguSnapshotV1());
    } else {
      const canvas = root.querySelector("canvas");
      const fields = [["ready", root.dataset.ready || "unknown"]];
      if (canvas) {
        fields.push(["surface", canvas.width + " × " + canvas.height]);
        if (canvas.dataset.mode) fields.push(["mode", canvas.dataset.mode]);
      } else fields.push(["text", root.textContent.trim().slice(0, 256)]);
      samples.push(["DOM", (root.getAttribute("component") || "pengu-root").slice(0, 256), fields, []]);
    }
  }
  const text = JSON.stringify([String(Math.floor(performance.now())), roots.length, samples]);
  return typeof text === "string" && text.length <= 1048576 ? text : "";
}

function decode(raw) {
  if (typeof raw !== "string" || raw.length > 1048576) throw Error();
  const data = JSON.parse(raw);
  const valid = s => typeof s === "string" && s.length <= 256;
  const rows = (a, width, limit) => Array.isArray(a) && a.length <= limit &&
    a.every(r => Array.isArray(r) && r.length === width && r.every(valid));
  if (!Array.isArray(data) || data.length !== 3) throw Error();
  const [time, count, samples] = data;
  if (!valid(time) || !/^\d+$/.test(time) || !Number.isSafeInteger(count) || count < 0 ||
      !Array.isArray(samples) || samples.length !== Math.min(16, count)) throw Error();
  for (const row of samples) {
    if (!Array.isArray(row) || row.length !== 4 || !["DOM","PGX","Media"].includes(row[0]) ||
        !valid(row[1]) || !rows(row[2], 2, 96) || !rows(row[3], 4, 32)) throw Error();
  }
  return data;
}

const el = id => document.getElementById(id);
const root = el("root"), pause = el("pause"), query = el("query");
let module, paused = false, version = 0, pending = false, sample;
let history = [], previous = [], last = "", identity = "";

function reset() {
  history = [];
  previous = [];
  last = identity = "";
}

function status(label) {
  el("status").textContent = label;
  el("status").dataset.status = label;
}

function empty(reason, hint) {
  reset();
  sample = undefined;
  root.replaceChildren();
  root.disabled = el("inspection").hidden = el("notice").hidden = true;
  el("empty").hidden = false;
  el("reason").textContent = reason;
  el("hint").textContent = hint;
  status(paused ? "Paused" : "Idle");
}

function table(id, values, width) {
  const nodes = document.createDocumentFragment();
  for (let i = 0; i < values.length; i += width) {
    const row = document.createElement("tr");
    const activity = width === 4;
    if (activity) row.dataset.source = values[i+1];
    for (const j of activity ? [0,2,3] : [0,1]) {
      row.insertCell().textContent = values[i+j];
    }
    if (!activity && values[i+2]) row.title = "Previous value: " + values[i+2];
    nodes.append(row);
  }
  el(id).replaceChildren(nodes);
}

function render() {
  if (!sample) return;
  const [time, count, roots] = sample;
  const {call, mem, text} = bindPengu(module);
  const list = a => mem.array(a.map(mem.encode));
  const labels = roots.map(([type,name],i) => text("Panel_title", i, type, name));
  const index = Math.max(0, Math.min(root.selectedIndex, labels.length-1));
  if (root.length !== labels.length || labels.some((s,i) => s !== root.options[i].textContent)) {
    root.replaceChildren(...labels.map(s => new Option(s)));
    root.selectedIndex = index;
  }
  root.disabled = false;
  if (identity !== labels[index]) reset();
  identity = labels[index];
  const [kind,,fields,events] = roots[index];
  const current = fields.flat(), now = list(current), prev = list(previous);
  const entries = call("Panel_activity",now,prev,list(events.flat()),last,list(history),time);
  history = mem.strings(entries);
  previous = current;
  last = events[0]?.[0] || "";
  const state = mem.strings(call("Panel_fields",now,prev,query.value));
  const activity = mem.strings(call("Panel_visible",entries,query.value));
  table("fields",state,3);
  table("activity",activity,4);
  el("heading").textContent = kind === "PGX" ? "State · Wasm values" : "State";
  el("count").textContent = state.length/3 + " / " + fields.length;
  el("size").textContent = activity.length/4 + " / 64";
  el("noFields").hidden = state.length !== 0;
  el("noFields").textContent = fields.length ? "No matching fields" : "No state fields exported";
  el("noActivity").hidden = activity.length !== 0;
  el("noActivity").textContent = query.value ? "No matching activity" : "Waiting for events and changes…";
  const notes = [];
  if (kind === "DOM") notes.push("DOM only. Rebuild with PENGU_DEVTOOLS=1 to inspect runtime state and events.");
  if (count > 16) notes.push("Showing the first 16 roots.");
  el("notice").textContent = notes.join(" ");
  el("notice").hidden = !notes.length;
  el("inspection").hidden = false;
  el("empty").hidden = true;
  status(paused ? "Paused" : "Live");
}

function refresh() {
  if (pending || !module) return;
  pending = true;
  const request = version;
  chrome.devtools.inspectedWindow.eval("(" + probe.toString() + ")()", (raw, error) => {
    pending = false;
    if (request !== version) return;
    if (error) return empty("Page unavailable", "Open a Pengu page and refresh the panel.");
    try {
      sample = decode(raw);
      if (!sample[1]) return empty("No Pengu roots found", "Open a page built with pengu web. The panel reconnects automatically.");
      render();
    } catch {
      empty("Invalid snapshot", "Check the app’s Pengu runtime and rebuild with the current SDK.");
    }
  });
}

pause.onclick = () => {
  version++;
  paused = !paused;
  pause.textContent = paused ? "Resume" : "Pause";
  if (paused) status("Paused"); else refresh();
};
el("refresh").onclick = refresh;
el("clear").onclick = () => { history = []; render(); };
root.onchange = query.oninput = render;
chrome.devtools.network.onNavigated.addListener(() => {
  version++;
  empty("Page changed", paused ? "Resume to inspect this page." : "Connecting…");
});
try {
  module = await WebAssembly.compileStreaming(fetch("panel.wasm"));
  window.penguRefresh = () => { if (!paused && window.penguVisible !== false) refresh(); };
  window.penguRefresh();
  setInterval(window.penguRefresh, 500);
} catch {
  empty("Could not load the inspector", "Rebuild and reload Pengu Dev Tools.");
}
