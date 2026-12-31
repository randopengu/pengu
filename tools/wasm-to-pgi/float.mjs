// Registers always contain integer words. Only arithmetic decodes the IEEE value.
export function floatOps(b,e,ref,{expr,slot,reg,emit}) {
  const floating=t=>t===b.f32||t===b.f64;
  const literal=n=>(n|0)===-2147483648?'(-2147483647-1)':String(n|0);
  if(e.id===b.ConstId&&floating(e.type)){
    const d=reg(e.type), single=e.type===b.f32;
    const bits=new DataView(new ArrayBuffer(8));
    if(Number.isNaN(e.value)){
      // Both JS Number access and Binaryen text formatting can quiet an
      // sNaN. Serialize just the literal and take its immediate before end.
      const temp=new b.Module(), debug=b.getDebugInfo();
      try{
        b.setDebugInfo(false);
        temp.addFunction('literal',b.none,e.type,[],temp.copyExpression(ref));
        const raw=temp.emitBinary().slice(single?-6:-10);
        if(raw[0]!== (single?0x43:0x44)||raw.at(-1)!==0x0b)throw Error('unexpected constant encoding');
        new Uint8Array(bits.buffer).set(raw.subarray(1,-1));
      }finally{b.setDebugInfo(debug);temp.dispose();}
    }else if(single)bits.setFloat32(0,e.value,true);
    else bits.setFloat64(0,e.value,true);
    emit(slot(d)+'='+literal(bits.getInt32(0,true))+';',...(single?[]:[slot(d+1)+'='+literal(bits.getInt32(4,true))+';']));
    return d;
  }
  const unary=e.id===b.UnaryId;
  if(!unary&&e.id!==b.BinaryId)return null;
  const left=unary?e.value:e.left, t=b._BinaryenExpressionGetType(left);
  if(!floating(t)&&!floating(e.type))return null;
  const a=expr(left);
  if(unary&&[b.ReinterpretFloat32,b.ReinterpretFloat64,b.ReinterpretInt32,b.ReinterpretInt64].includes(e.op))return a;
  const c=unary?null:expr(e.right),d=reg(e.type);
  const single=t===b.f32, suffix=single?'Float32':'Float64';
  const number=r=>single?'bridgeF32Bits('+slot(r)+')':'bridgeF64Bits('+slot(r+1)+','+slot(r)+')';
  const x=number(a),y=unary?'':number(c);
  function store(code){
    if(e.type===b.f64)emit('putDouble(s,'+d+','+code+');');
    else emit(slot(d)+'=bridgeF32ToBits('+code+');');
    return d;
  }
  if(unary){
    if(e.op===b.PromoteFloat32||e.op===b.DemoteFloat64)return store(x);
    if(e.op===b['Sqrt'+suffix])return store((single?'bridgeF32Sqrt':'bridgeF64Sqrt')+'('+x+')');
    for(const [i,op] of ['Trunc','Floor','Ceil','Nearest'].entries()){
      if(e.op===b[op+suffix])return store('roundIntegral('+x+','+i+')');
    }
    for(const sign of ['S','U']){
      const signed=sign==='S',wide=t===b.i64;
      if(e.op===b['Convert'+sign+(wide?'Int64':'Int32')+'To'+(e.type===b.f32?'Float32':'Float64')]){
        const high=wide?slot(a+1):signed?slot(a)+'>>31':'0';
        return store('convertInt('+[slot(a),high,signed,e.type===b.f32].join(',')+')');
      }
      for(const sat of [true,false]){
        if(e.op!==b['Trunc'+(sat?'Sat':'')+sign+suffix+'To'+(e.type===b.i64?'Int64':'Int32')])continue;
        const code='truncFloat('+[x,signed,e.type===b.i64,sat].join(',')+')';
        if(e.type===b.i64)emit('putLong(s,'+d+','+code+');');
        else emit(slot(d)+'=bridgeNarrow('+code+');');
        return d;
      }
    }
  }else{
    for(const [name,op] of Object.entries({Add:'+',Sub:'-',Mul:'*',Div:'/'})){
      if(e.op===b[name+suffix])return store(single?'bridgeF32'+name+'('+x+','+y+')':x+op+y);
    }
    for(const [name,op] of Object.entries({Eq:'==',Ne:'!=',Lt:'<',Le:'<=',Gt:'>',Ge:'>='})){
      if(e.op===b[name+suffix]){emit(slot(d)+'=flag('+x+op+y+');');return d;}
    }
    for(const op of ['Min','Max']){
      if(e.op===b[op+suffix])return store('extreme('+[x,y,op==='Min'].join(',')+')');
    }
  }
  const hi=single?0:1, word=slot(a+hi);
  let bits;
  if(unary&&e.op===b['Neg'+suffix])bits=word+'^(-2147483647-1)';
  else if(unary&&e.op===b['Abs'+suffix])bits=word+'&2147483647';
  else if(!unary&&e.op===b['CopySign'+suffix])bits='('+word+'&2147483647)|('+slot(c+hi)+'&(-2147483647-1))';
  else throw Error('unsupported float operation '+e.op);
  emit(slot(d+hi)+'='+bits+';',...(single?[]:[slot(d)+'='+slot(a)+';']));
  return d;
}

export const helpers=`
function putDouble(s:int[],d:int,x:decimal):void {
    s[d]=bridgeF64Lo(x);
    s[d+1]=bridgeF64Hi(x);
}
function putLong(s:int[],d:int,x:long):void {
    s[d]=bridgeNarrow(x);
    s[d+1]=bridgeNarrow(x>>32);
}
function extreme(x:decimal,y:decimal,minimum:bool):decimal {
    if(x!=x || y!=y){return x+y;}
    if(x==y){
        if((bridgeF64Hi(x)<0)==minimum){return x;}
        return y;
    }
    if((x<y)==minimum){return x;}
    return y;
}
function roundIntegral(x:decimal,mode:int):decimal {
    let hi=bridgeF64Hi(x);
    let exponent=((hi>>20)&2047)-1023;
    if(exponent>=52){if(x!=x){return x+x;}return x;}
    let sign=hi&(-2147483647-1);
    let zero=bridgeF64Bits(sign,0);
    if(x==0.0){return zero;}
    let step:decimal=1.0;
    if(hi<0){step=-1.0;}
    let result=zero;
    let odd=false;
    if(exponent>=0){
        let bits=bridgeI64Bits(hi,bridgeF64Lo(x));
        let unit=bridgeI64Bits(0,1)<<(52-exponent);
        let integral=bits&(-unit);
        result=bridgeF64Bits(bridgeNarrow(integral>>32),bridgeNarrow(integral));
        odd=(integral&unit)!=0;
    }
    if(x==result){return result;}
    if((mode==1 && hi<0) || (mode==2 && hi>=0)){return result+step;}
    if(mode==3){
        let delta=bridgeF64Abs(x-result);
        if(delta>0.5 || (delta==0.5 && odd)){return result+step;}
    }
    return result;
}
export {putDouble,putLong,extreme,roundIntegral};
`;

// JS cannot carry a signaling NaN reliably. Keep reinterpret operations in
// Wasm at both ends of every host crossing, including indirect calls.
export function bitABI(b,m){
  const isFloat=t=>t===b.f32||t===b.f64;
  const bits=t=>t===b.f32?b.i32:t===b.f64?b.i64:t;
  const pack=(t,v)=>t===b.f32?m.i32.reinterpret(v):t===b.f64?m.i64.reinterpret(v):v;
  const unpack=(t,v)=>t===b.f32?m.f32.reinterpret(v):t===b.f64?m.f64.reinterpret(v):v;
  const type=ts=>b.createType(ts.map(bits));
  function expose(e){
    let params=e.params, results=e.results, body;
    if(e.kind.startsWith('global')){
      const t=e.valueType;
      if(!isFloat(t)){m.addGlobalExport(e.name,e.export);return;}
      const read=e.kind==='global-get';
      params=read?[]:[t];results=read?[t]:[];
      body=read?m.global.get(e.name,t):m.global.set(e.name,unpack(t,m.local.get(0,bits(t))));
      e.kind='call';
    }else if(e.kind==='call'||e.kind==='indirect'){
      if(e.kind==='call'&&![...params,...results].some(isFloat)){
        m.addFunctionExport(e.name,e.export);
        return;
      }
      const args=params.map((t,i)=>unpack(t,m.local.get(i,bits(t))));
      if(e.kind==='indirect'){
        body=m.call_indirect(e.table,m.local.get(params.length,b.i32),args,b.createType(params),b.createType(results));
        params=[...params,b.i32];
      }else body=m.call(e.name,args,b.createType(results));
    }else return;
    m.addFunction(e.export,type(params),type(results),[],pack(results[0],body));
    m.addFunctionExport(e.export,e.export);
  }
  function replace(f,symbol){
    const params=b.expandType(f.params),results=b.expandType(f.results);
    m.removeFunction(f.name);
    if(![...params,...results].some(isFloat)){
      m.addFunctionImport(f.name,'pengu',symbol,f.params,f.results);
      return;
    }
    let key='bits_'+symbol;
    while(m.getFunction(key))key+='_';
    m.addFunctionImport(key,'pengu',symbol,type(params),type(results));
    const call=m.call(key,params.map((t,i)=>pack(t,m.local.get(i,t))),type(results));
    m.addFunction(f.name,f.params,f.results,[],unpack(results[0],call));
  }
  return {expose,replace};
}
