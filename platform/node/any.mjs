const ops={
  43:(a,b)=>a+b,45:(a,b)=>a-b,42:(a,b)=>a*b,47:(a,b)=>a/b,37:(a,b)=>a%b,
  38:(a,b)=>a&b,124:(a,b)=>a|b,94:(a,b)=>a^b,15420:(a,b)=>a<<b,15934:(a,b)=>a>>b,
  15677:(a,b)=>a===b,8509:(a,b)=>a!==b,60:(a,b)=>a<b,62:(a,b)=>a>b,
  15421:(a,b)=>a<=b,15933:(a,b)=>a>=b
};
const methods=new Set(('at includes indexOf lastIndexOf slice concat join push pop shift unshift reverse splice '+
  'toUpperCase toLowerCase trim startsWith endsWith split substring replace repeat charAt').split(' '));

const builtins=new Map([
  ['path',['join','resolve','normalize','dirname','basename','extname','relative','isAbsolute','sep','delimiter']],
  ['os',['platform','arch','type','release','homedir','tmpdir','EOL']],
]);

export function anyPorts(mem,hostValues){
  const modules=new Map();
  const namespaces=new WeakSet();
  function builtin(name){
    if(modules.has(name))return modules.get(name);
    const keys=builtins.get(name);
    if(!keys)throw TypeError('Unsupported Node built-in '+name);
    const source=process.getBuiltinModule('node:'+name);
    const view=Object.create(null);
    for(const k of keys)view[k]=source[k];
    namespaces.add(view);
    const id=save(Object.freeze(view));
    modules.set(name,id);
    return id;
  }
  const values=[undefined,null];
  const save=x=>x===undefined?0:x===null?1:values.push(x)-1;
  const matches=(x,t)=>t===1?Number.isInteger(x)&&x>=-2147483648&&x<=2147483647:
    t===2?typeof x==='boolean':t===4?typeof x==='string':t===6?typeof x==='number':t===7&&x===null;
  function cast(i,t){
    if(!matches(values[i],t))throw TypeError('Invalid any cast from '+typeof values[i]);
    return values[i];
  }
  return {
    AnyOps_fromHostRef:i=>save(hostValues.value(i)),
    AnyOps_toHostRef:i=>hostValues.save(values[i]),
    AnyOps_builtinRef:p=>builtin(mem.string(p)),
    AnyOps_intRef:save,AnyOps_boolRef:b=>save(!!b),AnyOps_textRef:s=>save(mem.string(s)),
    AnyOps_numberRef:save,AnyOps_make:a=>save(a?[]:{}),
    AnyOps_spreadRef:(a,b)=>save({...values[a],...values[b]}),
    AnyOps_addItem:(i,v)=>{values[i].push(values[v]);},
    AnyOps_getItem:(i,k)=>save(Object.hasOwn(values[i],values[k])?values[i][values[k]]:undefined),
    AnyOps_putItem:(i,k,v,own)=>{
      const x=values[i],key=String(values[k]);
      if(!own&&Object.hasOwn(x,key))x[key]=values[v];
      else Object.defineProperty(x,key,{value:values[v],enumerable:true,writable:true,configurable:true});
    },
    AnyOps_callItem:(i,k,a)=>{
      const x=values[i],key=values[k];
      if(namespaces.has(x)&&Object.hasOwn(x,key)&&typeof x[key]==='function')
        return save(Reflect.apply(x[key],undefined,values[a]));
      if(!methods.has(key)||(!Array.isArray(x)&&typeof x!=='string')||typeof x[key]!=='function')
        throw TypeError('Unsupported any method '+key);
      return save(Reflect.apply(x[key],x,values[a]));
    },
    AnyOps_testType:(i,t)=>+matches(values[i],t),
    AnyOps_readInt:i=>cast(i,1),AnyOps_readNumber:i=>cast(i,6),
    AnyOps_readText:i=>mem.encode(cast(i,4)),AnyOps_readBool:i=>+cast(i,2),
    AnyOps_display:i=>mem.encode(String(values[i])),AnyOps_typeName:i=>mem.encode(typeof values[i]),
    AnyOps_truthOf:i=>+!!values[i],AnyOps_arrayTest:i=>+Array.isArray(values[i]),
    AnyOps_keyList:i=>mem.array(Object.keys(values[i]).map(k=>mem.encode(k))),
    AnyOps_op:(a,b,k)=>save(ops[k](values[a],values[b])),
    AnyOps_checkOp:(a,b,k)=>+ops[k](values[a],values[b])
  };
}
