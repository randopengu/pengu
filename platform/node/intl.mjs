import {createHash} from 'node:crypto';

export function intlPorts(mem){
  const segmenters=[];
  const controllers=[];
  const controller=id=>controllers[id-1];
  return {
    NodeText_controllerRef:()=>controllers.push(new AbortController()),
    NodeText_abortRef:id=>{controller(id).abort();},
    NodeText_abortedRef:id=>+controller(id).signal.aborted,
    NodeText_dateNow:()=>Date.now(),
    NodeText_dateNumber:n=>new Date(n).getTime(),
    NodeText_dateText:p=>Date.parse(mem.string(p)),
    NodeText_dateParse:p=>Date.parse(mem.string(p)),
    NodeText_iso:id=>mem.encode(new Date(id).toISOString()),
    NodeText_codeUnit:n=>mem.encode(String.fromCharCode(n)),
    NodeText_testRegex:(p,s,f)=>+new RegExp(mem.string(s),mem.string(f)).test(mem.string(p)),
    NodeText_replaceRegex:(p,s,f,r)=>mem.encode(mem.string(p).replace(new RegExp(mem.string(s),mem.string(f)),mem.string(r))),
    NodeText_splitRegex:(p,s,f,n)=>{
      const parts=mem.string(p).split(new RegExp(mem.string(s),mem.string(f)),n);
      if(parts.includes(undefined))throw TypeError('Unmatched split capture cannot be stored in string[]');
      return mem.array(parts.map(x=>mem.encode(x)));
    },
    NodeText_parseInteger:(p,r)=>Number.parseInt(mem.string(p),r),
    NodeText_toNumber:p=>Number(mem.string(p)),
    NodeText_localeCompare:(a,b)=>mem.string(a).localeCompare(mem.string(b)),
    NodeText_nowIso:()=>mem.encode(new Date().toISOString()),
    NodeText_jsonString:p=>mem.encode(JSON.stringify(mem.string(p))),
    NodeText_sha256Hex:p=>mem.encode(createHash('sha256').update(mem.string(p),'utf8').digest('hex')),
    NodeText_matches:(text,pattern,flags)=>{
      const result=mem.string(text).match(new RegExp(mem.string(pattern),mem.string(flags)));
      if(!result)return mem.array([]);
      // Keep absent captures distinct from groups which captured an empty string.
      return mem.array(result.map(value=>mem.encode(value===undefined?'':'1'+value)));
    },
    NodeText_unit:code=>mem.encode(String.fromCharCode(code)),
    NodeText_slice:(p,start,end)=>mem.encode(mem.string(p).slice(start,end)),
    NodeText_substring:(p,start,end)=>mem.encode(mem.string(p).substring(start,end)),
    NodeIntl_segmenter:(locale,kind)=>
      segmenters.push(new Intl.Segmenter(mem.string(locale)||undefined,{granularity:mem.string(kind)})),
    NodeIntl_segments:(handle,text)=>{
      const values=segmenters[handle-1].segment(mem.string(text));
      return mem.array(Array.from(values,item=>mem.encode(item.segment)));
    }
  };
}
