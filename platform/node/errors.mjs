import {externalPorts} from './external.mjs';
import {appendFileSync,mkdirSync,writeFileSync,readFileSync,statSync,lstatSync,Stats} from 'node:fs';
import {isNativeError} from 'node:util/types';
import {randomUUID} from 'node:crypto';

// Preserve Error and cause identity across event delivery and re-emission.
// Handles are local to one module and never serialized.
export function errorValues(mem,invoke){
  const ids=new Map(),values=[undefined],raised=new Map();
  function save(value){
    if(value===undefined)return 0;
    if(!ids.has(value)){ids.set(value,values.length);values.push(value);}
    return ids.get(value);
  }
  function value(id){
    if(!Number.isInteger(id)||id<0||id>=values.length)throw Error('Unknown Node value');
    return values[id];
  }
  function scalar(id,type){
    const val=value(id);
    if(typeof val!==type)throw TypeError('Expected '+type+' as Error cause');
    return val;
  }
  function error(id){
    const e=value(id);
    if(!isNativeError(e))throw TypeError('Expected a Node Error');
    return e;
  }
  function update(id,name,message){
    const e=error(id);
    const label=mem.string(name),text=mem.string(message);
    if(e.name!==label)e.name=label;
    if(e.message!==text)e.message=text;
    return e;
  }
  const imports={
    ...externalPorts(mem,save,value,invoke),
    NodeError_make:(message,cause)=>save(new Error(mem.string(message),cause?{cause:value(cause)}:undefined)),
    NodeError_detail:id=>{
      const e=error(id);
      const info=[String(e.name),String(e.message)];
      if(typeof e.stack==='string')info.push(e.stack);
      return mem.array(info.map(mem.encode));
    },
    NodeError_causeOf:id=>save(error(id).cause),
    // A positive handle is the original JS value. A syntax error travels
    // back as a negative handle so the guest can enter its catch block.
    NodeError_parseValue:p=>{
      const text=mem.string(p);
      try{return save(JSON.parse(text));}
      catch(e){return -save(e);}
    },
    NodeError_valueType:id=>mem.encode(typeof value(id)),
    NodeError_hasKey:(id,key)=>+(mem.string(key) in value(id)),
    NodeError_fieldRef:(id,key)=>save(value(id)[mem.string(key)]),
    NodeError_readEncodedRef:(p,e)=>{
      try{return save(readFileSync(mem.string(p),mem.string(e)));}
      catch(error){return -save(error);}
    },
    NodeError_readText:p=>{
      try{return save(readFileSync(mem.string(p),'utf8'));}
      catch(e){return -save(e);}
    },
    NodeError_writeText:(p,t)=>{
      const path=mem.string(p),text=mem.string(t);
      try{writeFileSync(path,text);return 0;}
      catch(e){return save(e);}
    },
    NodeError_statRef:(p,follow)=>{
      const path=mem.string(p);
      try{return save(follow?statSync(path):lstatSync(path));}
      catch(e){return -save(e);}
    },
    NodeError_statTest:(id,key)=>{
      const st=value(id),name=mem.string(key);
      if(!(st instanceof Stats)||!['isFile','isDirectory','isSymbolicLink','isBlockDevice','isCharacterDevice','isFIFO','isSocket'].includes(name))throw TypeError('Unsupported stat predicate');
      return +st[name]();
    },
    NodeError_statNumber:(id,key)=>{
      const st=value(id),name=mem.string(key);
      if(!(st instanceof Stats)||!['size','mode','uid','gid','dev','ino','nlink','rdev','blksize','blocks','atimeMs','mtimeMs','ctimeMs','birthtimeMs'].includes(name))throw TypeError('Unsupported stat field');
      return st[name];
    },
    NodeError_appendText:(p,t)=>{
      const path=mem.string(p),text=mem.string(t);
      try{appendFileSync(path,text);return 0;}
      catch(e){return save(e);}
    },
    NodeError_makeDirectory:(p,recursive,hasMode,mode)=>{
      const file=mem.string(p),options={recursive:!!recursive};
      if(hasMode)options.mode=mode;
      try{mkdirSync(file,options);return 0;}
      catch(e){return save(e);}
    },
    // The guest exception ABI carries text. Preserve host value identity
    // within this module with a one-use marker; ordinary guest strings
    // remain strings. Never infer an Error from its display text.
    NodeError_raised:id=>{
      const v=value(id);
      if(typeof v==='string')return mem.encode(v);
      const descriptor=isNativeError(v)?Object.getOwnPropertyDescriptor(v,'message'):null;
      const brief=typeof descriptor?.value==='string'?descriptor.value:'Node exception';
      const token=brief+' [Pengu thrown '+randomUUID()+']';
      raised.set(token,id);return mem.encode(token);
    },
    NodeError_caughtRef:p=>{
      const text=mem.string(p);
      if(!raised.has(text))return save(text);
      const id=raised.get(text);raised.delete(text);return id;
    },
    NodeError_stringValue:id=>mem.encode(String(value(id))),
    NodeError_isArrayValue:id=>+Array.isArray(value(id)),
    NodeError_isErrorValue:id=>+isNativeError(value(id)),
    NodeError_numberValue:id=>scalar(id,'number'),
    NodeError_boolValue:id=>+scalar(id,'boolean'),
    NodeError_stringRef:p=>save(mem.string(p)),
    NodeError_numberRef:n=>save(n),
    NodeError_nullRef:()=>save(null),
    NodeError_truthOf:id=>+!!value(id),
    NodeError_equal:(a,b)=>+(value(a)===value(b)),
    NodeError_boolRef:x=>save(!!x)
  };
  return {imports,save,value,error,update,close(){ids.clear();raised.clear();values.length=1;}};
}
