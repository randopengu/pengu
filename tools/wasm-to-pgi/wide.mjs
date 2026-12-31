// Lower Wasm integer arithmetic into the Pengu word-pair library.
// Operand evaluation and register allocation are provided by the enclosing CFG emitter.
export function wideInteger(b, e, emitters) {
  const {expr,slot,reg,emit}=emitters;
  const dst=()=>reg(e.type);
  const put=(d,code)=>emit(slot(d)+'='+code+';');
  const putPair=(d,l,h)=>emit('i64Write(s,'+d+','+l+','+h+');');
  const literal=n=>n===-2147483648?'(-2147483647-1)':String(n|0);
  if(e.id===b.ConstId&&e.type===b.i64){
    const d=dst();
    putPair(d,literal(e.value.low),literal(e.value.high));return d;
  }
  if(e.id===b.UnaryId){
    const isWide=b._BinaryenExpressionGetType(e.value)===b.i64;
    if(!isWide&&e.type!==b.i64)return null;
    const a=expr(e.value), l=slot(a), h=slot(a+1), d=dst();
    if(e.op===b.WrapInt64)put(d,l);
    else if(e.op===b.EqZInt64)put(d,'flag(('+l+'|'+h+')==0)');
    else if(e.op===b.ExtendSInt32||e.op===b.ExtendUInt32)putPair(d,l,e.op===b.ExtendSInt32?l+'>>31':'0');
    else if([b.ExtendS8Int64,b.ExtendS16Int64,b.ExtendS32Int64].includes(e.op)){
      const sh=e.op===b.ExtendS8Int64?24:e.op===b.ExtendS16Int64?16:0;
      const x='(('+l+'<<'+sh+')>>'+sh+')';
      putPair(d,x,x+'>>31');
    }else {
      const fn=new Map([[b.ClzInt64,'i64Clz'],[b.CtzInt64,'i64Ctz'],[b.PopcntInt64,'i64Pop']]).get(e.op);
      if(!fn)throw Error('unsupported conversion or unary i64 op '+e.op);
      putPair(d,fn+'('+l+','+h+')','0');
    }
    return d;
  }
  if(e.id!==b.BinaryId||b._BinaryenExpressionGetType(e.left)!==b.i64)return null;
  const a=expr(e.left), c=expr(e.right);
  const al=slot(a),ah=slot(a+1),bl=slot(c),bh=slot(c+1),d=dst();
  const op=e.op;
  for(const [n,token] of [['And','&'],['Or','|'],['Xor','^']]){
    if(op===b[n+'Int64']){putPair(d,al+token+bl,ah+token+bh);return d;}
  }
  for(const fn of ['Add','Sub','Mul','DivU','DivS','RemU','RemS']){
    if(op!==b[fn+'Int64'])continue;
    const div=fn.startsWith('Div')||fn.startsWith('Rem');
    const name=fn.replace('Rem','Div');
    emit('i64'+name+'(s,'+[d,al,ah,bl,bh,...(div?[String(fn.startsWith('Rem'))]:[])].join(',')+');');return d;
  }
  for(const [n,fn] of [['Shl','Shl'],['ShrU','Shr'],['ShrS','Shr'],['RotL','Rotl'],['RotR','Rotl']]){
    if(op!==b[n+'Int64'])continue;
    emit('i64'+fn+'(s,'+[d,al,ah,n==='RotR'?'-'+bl:bl,...(fn==='Shr'?[String(n==='ShrS')]:[])].join(',')+');');return d;
  }
  if(op===b.EqInt64||op===b.NeInt64){
    const eq='('+al+'=='+bl+' && '+ah+'=='+bh+')';
    put(d,'flag('+(op===b.NeInt64?'!':'')+eq+')');return d;
  }
  for(const [n,condition] of [['Lt','<'],['Le','<='],['Gt','>'],['Ge','>=']]){
    for(const sign of ['U','S']){
      if(op!==b[n+sign+'Int64'])continue;
      const bias=sign==='S'?'^(-2147483647-1)':'';
      put(d,'flag(i64Cmp('+[al,ah+bias,bl,bh+bias].join(',')+')'+condition+'0)');return d;
    }
  }
  throw Error('unsupported i64 op '+op);
}
