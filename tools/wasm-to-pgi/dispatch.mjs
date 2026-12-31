// Keep original operation indices as resume addresses. Only a branch, event or
// method boundary needs to store a PC. No operation inside a run reads it.
const MAX_OPS = 48, MAX_BYTES = 2400, FANOUT = 16;

function blocks(ops) {
  const entries = new Set([0]);
  const instructions = ops.map(lines => {
    const code = lines.join('');
    const targets = [...code.matchAll(/s\[0\]=(\d+);/g)];
    for (const [, pc] of targets) entries.add(Number(pc));
    const exit = lines.includes('return;') || lines.some(line => line.startsWith('throw '));
    return {code, jump: targets.length > 0, exit};
  });
  const result = [];
  let start = 0, body = '';
  for (const [pc, {code, jump, exit}] of instructions.entries()) {
    // Finish and explicit traps leave the last executed PC visible to the caller.
    if (exit && !jump && start !== pc) body += 's[0]=' + pc + ';';
    body += code;
    const next = pc + 1;
    if (!exit && !jump) {
      if (next === ops.length) throw Error('unterminated Wasm function');
      if (!entries.has(next) && next - start < MAX_OPS &&
          body.length + instructions[next].code.length < MAX_BYTES) continue;
      body += 's[0]=' + next + ';';
    }
    if (!exit) body += 'return;';
    result.push({start, count: next - start, body: 'if(s[0]==' + start + '){' + body + '}'});
    start = next;
    body = '';
  }
  return result;
}

// Inline the comparisons in each routing method. Emit callees before callers
// so writeWhole can resolve cross-page imports in one pass.
function route(nodes) {
  if (nodes.length === 1) return nodes[0].name + '(s);';
  const mid = nodes.length >> 1;
  return 'if(s[0]<' + nodes[mid].start + '){' + route(nodes.slice(0, mid)) +
    '}else{' + route(nodes.slice(mid)) + '}';
}

export function dispatch(prefix, ops) {
  const groups = [], runs = blocks(ops);
  let nodes = [];
  for (let i = 0; i < runs.length;) {
    const start = runs[i].start, name = prefix + 'b' + start;
    let body = '', count = 0;
    while (i < runs.length) {
      const run = runs[i];
      if (body && (count + run.count > MAX_OPS || body.length + run.body.length > MAX_BYTES)) break;
      body += run.body + '\n';
      count += run.count;
      i++;
    }
    groups.push('function ' + name + '(s:int[]):void {\n' + body + 'throw "invalid Wasm PC";\n}');
    nodes.push({start, name});
  }
  while (nodes.length > FANOUT) {
    const parents = [];
    for (let i = 0; i < nodes.length; i += FANOUT) {
      const children = nodes.slice(i, i + FANOUT);
      if (children.length === 1) { parents.push(children[0]); continue; }
      const start = children[0].start, name = prefix + 'd' + start + 'x' + children.at(-1).start;
      groups.push('function ' + name + '(s:int[]):void {' + route(children) + '}');
      parents.push({start, name});
    }
    nodes = parents;
  }
  groups.push('function ' + prefix + '(s:int[]):int[]{s[1]=0;while(s[1]==0){' + route(nodes) + '}return s;}');
  return groups;
}
