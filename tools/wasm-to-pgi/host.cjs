// ABI adapter for re-entering translated functions from their original Wasm instance.
const fs=require('node:fs');
const cp=require('node:child_process');
const path=require('node:path');
function read64(s,p){return BigInt.asIntN(64,(BigInt(s[p+1]>>>0)<<32n)|BigInt(s[p]>>>0));}
function write64(s,p,v){s[p]=Number(BigInt.asIntN(32,v));s[p+1]=Number(BigInt.asIntN(32,v>>32n));}

function instantiate(directory,tier,runner,imports={}){
  const file=name=>path.join(directory,name);
  const specs=JSON.parse(fs.readFileSync(file('spliced.json')));
  const module=new WebAssembly.Module(fs.readFileSync(file('spliced.wasm')));
  const implementations={},counts={};let instance;
  for(const f of Object.values(specs)){
    counts[f.symbol]=0;
    implementations[f.symbol]=(...args)=>{
      counts[f.symbol]++;
      let s=Array(f.registers).fill(0);
      args.forEach((v,i)=>{const at=f.paramSlots[i];if(f.wideParams[i])write64(s,at,v);else s[at]=v;});
      for(;;){
        s=JSON.parse(cp.execFileSync(runner,[file('spliced.pgi'),f.symbol,tier,'--args',JSON.stringify([s])],{encoding:'utf8'}));
        if(s[1]===-1)return f.result?(f.wideResult?read64(s,2):s[2]):undefined;
        const e=f.events[s[1]-1], a=e.args.map((p,i)=>e.wideArgs?.[i]?read64(s,p):s[p]);
        const ex=instance.exports;
        let v;
        if(e.kind==='load'||e.kind==='store'){
          const m=new DataView(ex.memory.buffer), address=(a[0]>>>0)+e.offset;
          if(address+e.bytes>m.byteLength)throw new WebAssembly.RuntimeError('out of bounds memory access');
          if(e.kind==='load'){
            if(e.bytes===8)v=m.getBigInt64(address,true);
            else{
              v=m['get'+(e.signed?'Int':'Uint')+e.bytes*8](address,true);
              if(e.wideValue)v=BigInt(v);
            }
          }else if(e.bytes===8)m.setBigInt64(address,read64(s,e.args[1]),true);
          else m['setUint'+e.bytes*8](address,a[1],true);
        }else if(e.kind==='global-get')v=ex[e.export].value;
        else if(e.kind==='global-set')ex[e.export].value=a[0];
        else if(e.kind==='call'||e.kind==='indirect')v=ex[e.export](...a);
        else if(e.kind==='memory-copy'||e.kind==='memory-fill'){
          const mem=new Uint8Array(ex.memory.buffer),[dst,src,len]=a.map(x=>x>>>0);
          if(dst+len>mem.length||(e.kind==='memory-copy'&&src+len>mem.length))throw new WebAssembly.RuntimeError('out of bounds memory access');
          if(e.kind==='memory-copy')mem.copyWithin(dst,src,src+len);
          else mem.fill(src&255,dst,dst+len);
        }else if(e.kind==='memory-size')v=ex.memory.buffer.byteLength/65536;
        else if(e.kind==='memory-grow'){try{v=ex.memory.grow(a[0]>>>0);}catch(err){if(!(err instanceof RangeError))throw err;v=-1;}}
        else throw Error('unknown host event '+e.kind);
        if(e.dest>=0){if(e.wideResult)write64(s,e.dest,v);else s[e.dest]=v|0;}
      }
    };
  }
  instance=new WebAssembly.Instance(module,{...imports,pengu:implementations});return {instance,counts};
}
module.exports={instantiate};
