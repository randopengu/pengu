// A bounded expression tree can use Pengu's scalar ABI. Leave all effects,
// traps, mutable locals and control flow on the ordinary frame path.
const arithmetic = {AddInt32:'+', SubInt32:'-', MulInt32:'*', AndInt32:'&',
  OrInt32:'|', XorInt32:'^', ShlInt32:'<<', ShrSInt32:'>>'};

export function i32Arithmetic(b, op, left, right) {
  for (const [name, token] of Object.entries(arithmetic)) {
    if (op === b[name]) return left + token + right;
  }
  if (op === b.ShrUInt32) return 'bridgeU32Shr(' + left + ',' + right + ')';
  return null;
}

export function directLeaf(b, f, params, result, name) {
  if (f.vars.length || params.length > 8 || [...params, ...result].some(t => t !== b.i32)) return null;
  let remaining = 24;
  function read(ref) {
    if (!ref || --remaining < 0) return null;
    const id = b._BinaryenExpressionGetId(ref);
    if (id === b.NopId) return '';
    if (![b.BlockId,b.ReturnId,b.LocalGetId,b.ConstId,b.BinaryId].includes(id)) return null;
    const e = b.getExpressionInfo(ref);
    switch (id) {
      case b.BlockId:
        if (e.children.length === 0) return '';
        return e.children.length === 1 ? read(e.children[0]) : null;
      case b.ReturnId: return e.value ? read(e.value) : '';
      case b.LocalGetId: return 'a' + e.index;
      case b.ConstId:
        if (e.type !== b.i32) return null;
        if (e.value === -2147483648) return '(-2147483647-1)';
        return e.value < 0 ? '(' + e.value + ')' : String(e.value);
      case b.BinaryId: {
        if (e.type !== b.i32) return null;
        const x = read(e.left), y = read(e.right);
        if (!x || !y) return null;
        const value = i32Arithmetic(b, e.op, x, y);
        return value && '(' + value + ')';
      }
      default: return null;
    }
  }
  const value = read(f.body);
  if (value === null || Boolean(result.length) !== Boolean(value)) return null;
  const args = params.map((_, i) => 'a' + i + ':int').join(',');
  const body = value ? 'int {return ' + value + ';}' : 'void {return;}';
  return 'function ' + name + '(' + args + '):' + body;
}
