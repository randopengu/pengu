// Give a page module access to controls without evaluating strings as HTML.
export function documentPorts({string:s,encode:e},doc=document){
  const el=p=>doc.getElementById(s(p));
  return {
    Page_text:(p,v)=>{el(p).textContent=s(v);},
    Page_read:p=>e(el(p).textContent),
    Page_input:(p,v)=>{el(p).value=s(v);},
    Page_value:p=>e(el(p).value),
    Page_style:(p,v)=>{el(p).className=s(v);},
    Page_disable:(p,v)=>{el(p).disabled=!!v;},
    Page_readOnly:(p,v)=>{el(p).readOnly=!!v;},
    Page_hide:(p,v)=>{el(p).hidden=!!v;},
    Page_pressed:(p,v)=>el(p).setAttribute('aria-pressed',String(!!v))
  };
}
