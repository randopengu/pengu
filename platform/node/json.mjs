// Node's JSON implementation. Keep large trees on the host and copy only requested spans.
import {isDeepStrictEqual} from 'node:util';
export function jsonPorts(mem){
  const {string:s,encode:e,array,view,strings}=mem;
  const values=[undefined];
  const ref=x=>x===undefined?0:values.push(x)-1;
  function value(i){
    if(i<1||i>=values.length)throw RangeError('Missing JSON value');
    return values[i];
  }
  function checked(x,t){
    if(typeof x!==t)throw TypeError('Expected JSON '+t);
    return x;
  }
  function int(x){
    if(!Number.isInteger(x)||(x|0)!==x)throw TypeError('Expected JSON int32');
    return x;
  }
  function list(i){
    const a=value(i);
    if(!Array.isArray(a))throw TypeError('Expected JSON array');
    return a;
  }
  function own(i,k){
    const obj=value(i);
    return obj!=null&&Object.hasOwn(obj,k)?ref(obj[k]):0;
  }
  function parse(p){
    const text=s(p);
    try{
      // Preserve wide integer literals instead of rounding them in the JS host.
      if(!/\d{16}/.test(text))return ref(JSON.parse(text));
      return ref(JSON.parse(text,(_,v,c)=>typeof v==='number'&&/^-?\d{16,}$/.test(c.source)?BigInt(c.source):v));
    }catch{return 0;}
  }
  const dump=(id,n)=>e(JSON.stringify(value(id),(_,v)=>typeof v==='bigint'?JSON.rawJSON(v.toString()):v,n));
  return {
    Json_same:(a,b)=>+isDeepStrictEqual(value(a),value(b)),
    Json_read:parse,Json_dump:id=>dump(id,0),Json_pretty:id=>dump(id,2),Json_quote:p=>e(JSON.stringify(s(p))),
    Json_kind:i=>{
      if(i===0)return e('missing');
      const v=value(i);
      return e(v===null?'null':Array.isArray(v)?'array':typeof v==='bigint'?'number':typeof v);
    },
    Json_object:()=>ref(Object.create(null)),Json_array:()=>ref([]),
    Json_keys:i=>array(Object.keys(value(i)).map(e)),Json_count:i=>list(i).length,
    Json_item:(i,k)=>own(i,k),Json_get:(i,k)=>own(i,s(k)),
    Json_put:(i,k,x)=>{
      const obj=value(i);
      if(Array.isArray(obj)||!obj||typeof obj!=='object')throw TypeError('Expected JSON object');
      Object.defineProperty(obj,s(k),{enumerable:true,configurable:true,writable:true,value:value(x)});
    },
    Json_push:(i,x)=>{list(i).push(value(x));},
    Json_text:i=>e(checked(value(i),'string')),Json_number:i=>int(value(i)),Json_truth:i=>+checked(value(i),'boolean'),
    Json_ints:i=>array(list(i).map(int)),Json_strings:i=>array(list(i).map(t=>e(checked(t,'string')))),
    Json_literal:p=>ref(s(p)),Json_integer:n=>ref(n),
    Json_numeric:i=>checked(value(i),'number'),
    Json_real:n=>{if(!Number.isFinite(n))throw RangeError('Non-finite JSON number');return ref(n);},
    Json_assign:(i,k,x)=>{const a=list(i);if(k<0||k>=a.length)throw RangeError('Array index');a[k]=value(x);},
    Json_erase:(i,k)=>{delete value(i)[s(k)];},
    Json_words:p=>ref(Array.from(view(p))),Json_list:p=>ref(strings(p)),Json_clone:i=>ref(structuredClone(value(i)))
  };
}
