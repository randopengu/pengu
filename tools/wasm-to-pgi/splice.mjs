// Compile selected scalar Wasm bodies to Pengu. Remaining calls target the same Wasm instance.
import fs from 'node:fs';
import {directLeaf,i32Arithmetic} from './direct.mjs';
import {dispatch} from './dispatch.mjs';
import b from '../../language/node_modules/binaryen/index.js';
import {wideInteger} from './wide.mjs';
import {floatOps,helpers,bitABI} from './float.mjs';
const scalars=[b.i32,b.i64,b.f32,b.f64];
const isWide=t=>t===b.i64||t===b.f64;

b.setDebugInfo(true);
const [file, ...keys]=process.argv.slice(2);
const m=b.readBinary(fs.readFileSync(file)); m.setFeatures(b.Features.All);
const map=Object.create(null);
const funcs=Array.from({length:m.getNumFunctions()},(_,i)=>b.getFunctionInfo(m.getFunctionByIndex(i)));
function lift(f,num) {
  const params=b.expandType(f.params), result=b.expandType(f.results);
  const supported=[...scalars,b.none,b.unreachable];
  if ([...params,...result,...f.vars].some(t=>!scalars.includes(t))||result.length>1) throw Error('unsupported signature/locals');
  const ops=[],events=[],labels=new Map();
  const base=4;
  let next=base;
  const reg=type=>{const at=next;next+=isWide(type)?2:1;return at;};
  const locals=[...params,...f.vars].map(t=>reg(t));
  const resultRegType=t=>b.expandType(t)[0];
  const resultReg=t=>scalars.includes(t)?reg(t):-1;
  const slot=r=>'s['+r+']';
  const emit=(...lines)=>{ops.push(lines);return ops.length-1;};
  function copy(d,v,t){emit(slot(d)+'='+slot(v)+';',...(isWide(t)?[slot(d+1)+'='+slot(v+1)+';']:[]));}
  function finish(v){if(v>=0)copy(2,v,result[0]);emit('s[1]=-1;','return;');}
  const jump=()=>emit();
  const patch=(i,pc)=>ops[i]=['s[0]='+pc+';'];
  const addr=(pc)=>'s[0]='+pc+';';
  function event(e,args,returns){
    const dest=returns?reg(returns):-1, id=events.length;
    events.push({...e,args,dest,wideResult:isWide(returns)});
    emit(addr(ops.length+1),'s[1]='+String(id+1)+';','return;');
    return dest;
  }
  function expr(ref){
    if (!ref) return -1;
    const id=b._BinaryenExpressionGetId(ref);
    if(![b.BlockId,b.LoopId,b.BreakId,b.IfId,b.ConstId,b.LocalGetId,b.LocalSetId,b.GlobalGetId,b.GlobalSetId,b.ReturnId,b.UnreachableId,b.NopId,b.SelectId,b.DropId,b.BinaryId,b.UnaryId,b.CallIndirectId,b.CallId,b.LoadId,b.StoreId,b.SwitchId,b.MemoryCopyId,b.MemoryFillId,b.MemorySizeId,b.MemoryGrowId].includes(id))throw Error('instruction '+(exprNames.get(id)||id));
    const e=(id===b.UnreachableId||id===b.NopId) ? {id,type:b._BinaryenExpressionGetType(ref)} : b.getExpressionInfo(ref);
    if(!supported.includes(e.type))throw Error('unsupported expression type '+e.type);
    const val=(code)=>{const dest=reg();emit(slot(dest)+'='+code+';');return dest;};
    const sub=r=>slot(expr(r));
    const fp=floatOps(b,e,ref,{expr,slot,reg,emit});if(fp!==null)return fp;
    const wide=wideInteger(b,e,{expr,slot,reg,emit});if(wide!==null)return wide;
    switch(e.id) {
    case b.ConstId:return val(e.value===-2147483648?'(-2147483647-1)':String(e.value));
    case b.LocalGetId:{const d=reg(e.type);copy(d,locals[e.index],e.type);return d;}
    case b.LocalSetId:{const v=expr(e.value);copy(locals[e.index],v,b._BinaryenExpressionGetType(e.value));return e.isTee?v:-1;}
    case b.BlockId: {
      const old=labels.get(e.name), label={jumps:[],out:resultReg(e.type),type:e.type}; if(e.name)labels.set(e.name,label);
      let v=-1;for(const child of e.children)v=expr(child);
      if(v>=0&&label.out>=0)copy(label.out,v,e.type);
      for(const j of label.jumps)patch(j,ops.length);
      if(e.name){if(old)labels.set(e.name,old);else labels.delete(e.name);}
      return label.out;
    }
    case b.IfId:{
      const c=expr(e.condition), branch=jump(), out=resultReg(e.type);
      const v=expr(e.ifTrue);if(v>=0&&out>=0)copy(out,v,e.type);
      const end=jump(),otherwise=ops.length;
      const w=expr(e.ifFalse);if(w>=0&&out>=0)copy(out,w,e.type);
      ops[branch]=['if ('+slot(c)+'==0) {'+addr(otherwise)+'} else {'+addr(branch+1)+'}'];patch(end,ops.length);
      return out;
    }
    case b.LoopId:{

      const start=ops.length,label={jumps:[],out:-1};labels.set(e.name,label);
      const end=expr(e.body);for(const j of label.jumps)patch(j,start);labels.delete(e.name);return end;
    }
    case b.BreakId:{
      const l=labels.get(e.name);if(!l)throw Error('missing label');
      const v=expr(e.value), c=expr(e.condition);
      if(v>=0&&l.out>=0)copy(l.out,v,l.type);
      if(c>=0){const j=ops.length;emit('if ('+slot(c)+'!=0) {'+addr(j+1)+'} else {'+addr(j+2)+'}');}
      l.jumps.push(jump());return v;
    }
    case b.GlobalGetId: return event({kind:'global-get',name:e.name,valueType:e.type},[],e.type);
    case b.GlobalSetId: return event({kind:'global-set',name:e.name,valueType:b._BinaryenExpressionGetType(e.value),wideArgs:[isWide(b._BinaryenExpressionGetType(e.value))]},[expr(e.value)],false);
    case b.LoadId: case b.StoreId:{
      if(e.isAtomic||![1,2,4,8].includes(e.bytes))throw Error('unsupported memory access');
      const read=e.id===b.LoadId, ptr=expr(e.ptr), args=read?[ptr]:[ptr,expr(e.value)];
      const t=read?e.type:b._BinaryenExpressionGetType(e.value);
      return event({kind:read?'load':'store',offset:e.offset,bytes:e.bytes,signed:!!e.isSigned,wideValue:isWide(t)},args,read?e.type:false);
    }
    case b.MemoryCopyId:return event({kind:'memory-copy'},[expr(e.dest),expr(e.source),expr(e.size)],false);
    case b.MemoryFillId:return event({kind:'memory-fill'},[expr(e.dest),expr(e.value),expr(e.size)],false);
    case b.MemorySizeId:return event({kind:'memory-size'},[],b.i32);
    case b.MemoryGrowId:return event({kind:'memory-grow'},[expr(e.delta)],b.i32);
    case b.SwitchId:{
      const v=expr(e.value), c=expr(e.condition);
      for(const [i,name] of [...e.names,e.defaultName].entries()){
        const l=labels.get(name);if(!l)throw Error('missing switch target');
        const start=ops.length, conditional=i<e.names.length;
        if(conditional)emit();
        if(v>=0&&l.out>=0)copy(l.out,v,l.type);
        l.jumps.push(jump());
        if(conditional)ops[start]=['if('+slot(c)+'=='+i+'){'+addr(start+1)+'}else{'+addr(ops.length)+'}'];
      }
      return -1;
    }
    case b.SelectId:{
      const yes=expr(e.ifTrue),no=expr(e.ifFalse),cond=expr(e.condition);
      if(isWide(e.type)){const d=reg(e.type);emit('i64Write(s,'+d+',pick('+[slot(yes),slot(no),slot(cond)].join(',')+'),pick('+[slot(yes+1),slot(no+1),slot(cond)].join(',')+'));');return d;}
      return val('pick('+slot(yes)+','+slot(no)+','+slot(cond)+')');
    }
    case b.CallIndirectId:{
      const params=b.expandType(e.params),results=b.expandType(e.results);
      if(e.isReturn || [...params,...results].some(t=>!scalars.includes(t))||results.length>1)throw Error('indirect call ABI');
      const args=e.operands.map(expr);args.push(expr(e.target));
      return event({kind:'indirect',table:e.table,params,results,wideArgs:params.map(isWide)},args,results[0]);
    }
    case b.CallId:{
      const target=b.getFunctionInfo(m.getFunction(e.target));
      if([...b.expandType(target.params),...b.expandType(target.results)].some(t=>!scalars.includes(t))||b.expandType(target.results).length>1)throw Error('call ABI');
      if(e.isReturn)throw Error('return_call');
      return event({kind:'call',name:e.target,params:b.expandType(target.params),results:b.expandType(target.results),wideArgs:b.expandType(target.params).map(isWide)},e.operands.map(expr),resultRegType(target.results));
    }
    case b.BinaryId:{
      const a=sub(e.left),c=sub(e.right);
      const arithmetic=i32Arithmetic(b,e.op,a,c);
      if(arithmetic!==null)return val(arithmetic);
      for(const [n,op] of Object.entries({EqInt32:'==',NeInt32:'!=',LtSInt32:'<',GtSInt32:'>',LeSInt32:'<=',GeSInt32:'>='}))
        if(e.op===b[n])return val('flag('+a+op+c+')');
      for(const [n,op] of Object.entries({LtUInt32:'Lt',GtUInt32:'Gt',LeUInt32:'Le',GeUInt32:'Ge'}))
        if(e.op===b[n])return val('flag(bridgeU32'+op+'('+a+', '+c+'))');
      for(const [n,fn] of [['DivS','divS'],['DivU','bridgeU32Div'],['RemS','remS'],['RemU','bridgeU32Rem'],['RotL','rotL'],['RotR','rotR']])
        if(e.op===b[n+'Int32'])return val(fn+'('+a+','+c+')');
      throw Error('binary op '+e.op);
    }
    case b.UnaryId:{const v=sub(e.value);if(e.op===b.EqZInt32)return val('flag('+v+'==0)');if(e.op===b.ClzInt32)return val('i64Clz32('+v+')');if(e.op===b.CtzInt32)return val('i64Ctz('+v+',1)');if(e.op===b.PopcntInt32)return val('i64Pop('+v+',0)');if(e.op===b.ExtendS8Int32)return val('('+v+'<<24)>>24');if(e.op===b.ExtendS16Int32)return val('('+v+'<<16)>>16');throw Error('unary op '+e.op);}
    case b.DropId:expr(e.value);return -1;
    case b.NopId:return -1;
    case b.ReturnId:{const v=expr(e.value);finish(v);return -1;}
    case b.UnreachableId:emit('throw "Wasm unreachable";');return -1;
    default:throw Error('unsupported expression id '+e.id);
    }
  }
  const v=expr(f.body);
  finish(v);
  const prefix='f'+num;
  const groups=dispatch(prefix,ops);
  return {pg:groups.join('\n'),meta:{index:num,symbol:prefix,registers:next,params:params.length,paramSlots:locals.slice(0,params.length),wideParams:params.map(isWide),wideResult:isWide(result[0]),events,result:result.length}};
}
const audit=keys.length===1 && keys[0]==='--audit';
const all=keys.length===1 && keys[0]==='--all';
const exprNames=new Map(Object.entries(b).filter(([k,v])=>k.endsWith('Id')&&typeof v==='number').map(([k,v])=>[v,k]));
const opNames=new Map(Object.entries(b).filter(([k,v])=>k.endsWith('Int32')&&typeof v==='number').map(([k,v])=>[v,k]));
const rows=[];
const out=[];
for(let i=0;i<funcs.length;i++){
 const f=funcs[i];if(!f.body)continue;
 if(!audit && !all && keys.length && !keys.includes(String(i)))continue;
 try{const {pg,meta}=lift(f,i);map[f.name]=meta;if(audit)rows.push({index:i,ok:true});else if(keys.length)out.push(pg);}
 catch(e){if(audit)rows.push({index:i,ok:false,first:e.message});else if(keys.length){console.error(f.name);throw e;};}
}
if(audit){
  const reasons={};for(const r of rows)if(!r.ok)reasons[r.first]=(reasons[r.first]||0)+1;
  const ranked=Object.entries(reasons).sort((a,b)=>b[1]-a[1]);
  const report={totalFunctions:funcs.length,imports:funcs.length-rows.length,bodies:rows.length,generated:rows.filter(r=>r.ok).length,firstRefusals:ranked,rows};
  fs.writeFileSync('module-audit.json',JSON.stringify(report,null,1)+'\n');
  console.log(JSON.stringify({...report,rows:undefined}));process.exit();
}
fs.writeFileSync('liftable.json',JSON.stringify(Object.fromEntries(Object.entries(map).map(([k,v])=>[v.index,{name:k,events:v.events.length}]))));
if(keys.length){
 const abi=bitABI(b,m);
 const names=Object.keys(map);
 if(!all && names.length!==keys.length)throw Error('missing selection');
 for(const name of names){
  const meta=map[name];
  for(const [i,e] of meta.events.entries()){
    e.export='host_'+meta.index+'_'+i;
    abi.expose(e);
  }
  abi.replace(funcs[meta.index],meta.symbol);
 }
 if(!m.validate())throw Error('invalid instrumented module');
 fs.writeFileSync('spliced.wasm',m.emitBinary());
 fs.copyFileSync(new URL('../../language/packages/math/int64.pg',import.meta.url),'generated-int64.pg');
 const wideImports='import {i64Write,i64Cmp,i64Add,i64Sub,i64Mul,i64Shl,i64Shr,i64Rotl,i64Clz32,i64Clz,i64Ctz,i64Pop,i64DivU,i64DivS} from "./generated-int64.pg";\n';
 const syms=Object.values(map).map(f=>f.symbol);
 for(const meta of Object.values(map)){
   if(meta.events.length)continue;
   const f=funcs[meta.index], name='direct_'+meta.symbol;
   const source=directLeaf(b,f,b.expandType(f.params),b.expandType(f.results),name);
   if(source){meta.direct=name;syms.push(name);out.push(source);}
 }
 const basics='function pick(a:int,b:int,c:int):int {if(c!=0){return a;}return b;}\nfunction flag(value:bool):int {if(value){return 1;}return 0;}\n';
 fs.writeFileSync('ops.pg',basics+
 'function divS(a:int,b:int):int {if(b==0){throw "integer divide by zero";}if(a==(-2147483647-1)&&b==-1){throw "integer overflow";}return a/b;}\n'+
 'function remS(a:int,b:int):int {if(b==0){throw "integer divide by zero";}if(b==-1){return 0;}return a%b;}\n'+
 'function rotL(a:int,b:int):int {let n:int=b&31;if(n==0){return a;}return (a<<n)|bridgeU32Shr(a,32-n);}\n'+
 'function rotR(a:int,b:int):int {return rotL(a,-(b&31));}\n'+
 'export {pick,flag,divS,remS,rotL,rotR};\n');
 const floats=out.some(pg=>/\b(?:putDouble|putLong|bridgeF|truncFloat|convertInt|extreme|roundIntegral)/.test(pg));
 if(floats)fs.writeFileSync('float.pg',helpers);
 const conversions=out.some(pg=>/\b(?:convertInt|truncFloat)\(/.test(pg));
 if(conversions)fs.copyFileSync(new URL('./_conversion.pg',import.meta.url),'conversion.pg');
 const imports=wideImports+
 (floats?'import {putDouble,putLong,extreme,roundIntegral} from "./float.pg";\n':'')+
 (conversions?'import {convertInt,truncFloat} from "./conversion.pg";\n':'')+'import {pick,flag,divS,remS,rotL,rotR} from "./ops.pg";\n';
 if(all)writeWhole(out,syms,imports);
 else{for(const [i,pg] of out.entries())writeBody(syms[i],pg,imports);writeExports(syms,'spliced.pg');}
 fs.writeFileSync('spliced.json',JSON.stringify(map,null,1));
}

// Split on generated function boundaries, keeping calls and exports explicit.
function writeBody(symbol,source,header){
  if(source.length<18000&&source.split('\n').length<240){
    fs.writeFileSync(symbol+'.pg',header+source+'\nexport {'+symbol+'};\n');return;
  }
  const definitions=source.split(/\n(?=function )/);
  const locations=new Map(),pages=[];
  let lines=0,bytes=0;
  for(const def of definitions){
    const size=def.split('\n').length, name=def.match(/^function (\w+)/)[1];
    if(!pages.length||lines+size>140||bytes+def.length>13000){pages.push([]);lines=0;bytes=0;}
    pages.at(-1).push({def,name});locations.set(name,pages.length-1);lines+=size;bytes+=def.length;
  }
  const filename=i=>i===pages.length-1?symbol:symbol+'chunk'+i;
  for(const [i,page] of pages.entries()){
    const deps=new Map(),body=page.map(x=>x.def).join('\n');
    for(const match of body.matchAll(/\b(f\d+[bd]\d+(?:x\d+)?)\(/g)){
      const name=match[1],owner=locations.get(name);
      if(owner!==undefined&&owner!==i){if(!deps.has(owner))deps.set(owner,new Set());deps.get(owner).add(name);}
    }
    const statements=[...deps].map(([o,set])=>'import {'+[...set].join(',')+'} from "./'+filename(o)+'.pg";');
    fs.writeFileSync(filename(i)+'.pg',header+statements.join('\n')+'\n'+body+'\nexport {'+page.map(x=>x.name).join(',')+'};\n');
  }
}
function writeExports(syms,file){
  const statements=syms.map(k=>'import {'+k+'} from "./'+k+'.pg";');
  if(syms.length<65){fs.writeFileSync(file,statements.join('\n')+'\nexport {'+syms.join(',')+'};\n');return;}
  const groups=[];
  for(let i=0;i<syms.length;i+=48){
    const slice=syms.slice(i,i+48),name='entries'+i+'.pg';
    writeExports(slice,name);
    groups.push('import {'+slice.join(',')+'} from "./'+name+'";');
  }
  fs.writeFileSync(file,groups.join('\n')+'\nexport {'+syms.join(',')+'};\n');
}

// Internal calls are ordered from leaves to roots. Group declarations across original
// Wasm functions so module count reflects source volume, not Wasm function count.
function writeWhole(sources,symbols,header){
  const pages=[],owners=new Map(),edges=/\b(f\d+(?:b\d+|d\d+x\d+)?)\(/g;
  let current,bytes=0;
  for(const source of sources)for(const def of source.split(/\n(?=function )/)){
    if(!current||bytes+def.length>80000){
      current={defs:[],imports:new Map(),exports:new Set()};pages.push(current);bytes=0;
    }
    const name=def.match(/^function (\w+)/)[1],index=pages.length-1;
    owners.set(name,index);
    for(const match of def.matchAll(edges)){
      const target=match[1],owner=owners.get(target);
      if(owner===undefined)throw Error('unresolved generated helper '+target);
      if(owner===index)continue;
      if(!current.imports.has(owner))current.imports.set(owner,new Set());
      current.imports.get(owner).add(target);pages[owner].exports.add(target);
    }
    current.defs.push(def);bytes+=def.length+1;
  }
  for(const name of symbols)pages[owners.get(name)].exports.add(name);
  function imports(map){
    return [...map].map(([i,names])=>'import {'+[...names].join(',')+'} from "./unit'+i+'.pg";').join('\n');
  }
  for(const [i,p] of pages.entries()){
    fs.writeFileSync('unit'+i+'.pg',header+imports(p.imports)+'\n'+p.defs.join('\n')+'\nexport {'+[...p.exports].join(',')+'};\n');
  }
  const byPage=new Map();
  for(const name of symbols){const i=owners.get(name);if(!byPage.has(i))byPage.set(i,[]);byPage.get(i).push(name);}
  fs.writeFileSync('spliced.pg',imports(byPage)+'\nexport {'+symbols.join(',')+'};\n');
}
