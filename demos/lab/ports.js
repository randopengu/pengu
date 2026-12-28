// UI events, file downloads and worker messages cross the boundary here.
const get=id=>document.getElementById(id), text=get('text'), run=get('run');
const {worker,controller,editor,samples,image,files}=JSON.parse(get('bundle').textContent);
const url=URL.createObjectURL(new Blob([worker],{type:'text/javascript'}));
const compile=src=>WebAssembly.compile(Uint8Array.from(atob(src),x=>x.charCodeAt(0)));
const [module,paint]=await Promise.all([compile(controller),compile(editor)]);
const size=n=>n.toLocaleString('en-US')+' B';
let job,timer,binary;
function start(){
  const next=job=new Worker(url);
  next.onmessage=({data:d})=>{
    if(next!==job)return;
    if(d.type==='ready')call('Lab_started',size(d.bytes),d.hash);
    else if(d.type==='rebuilt')call('Lab_rebuilt',d.hash);
    else if(d.type==='result'){
      binary=d.binary;call('Lab_result',d.name,d.value,d.output,size(binary.byteLength));
    }else call('Lab_fail',d.message,d.where||'');
  };
  next.onerror=e=>{if(next===job)call('Lab_failed',e.message||'');};
  next.postMessage({type:'init',image,files,editor:paint});
}
function scrollEditor(){
  get('ink').style.transform='translate('+-text.scrollLeft+'px,'+-text.scrollTop+'px)';
  get('ln').style.transform='translateY('+-text.scrollTop+'px)';
}
function highlight(){
  const highlighter=bindPengu(paint);
  const src=highlighter.mem.encode(text.value);
  get('ink').innerHTML=highlighter.text('Editor_render',src);
  get('ln').textContent=highlighter.text('Editor_lines',src);
  scrollEditor();
}
const {call}=bindPengu(module,mem=>({
  ...documentPorts(mem),
  LabHost_source:i=>mem.encode(samples[i].source),LabHost_hint:i=>mem.encode(samples[i].hint),
  LabHost_highlight:()=>{text.scrollTop=text.scrollLeft=0;highlight();},
  LabHost_start:start,LabHost_cancel:()=>job.terminate(),
  LabHost_clearTimer:()=>clearTimeout(timer),LabHost_forget:()=>{binary=null;},
  LabHost_post:(p,timeout)=>{
    timer=setTimeout(()=>call('Lab_timeout'),timeout);
    job.postMessage({type:mem.string(p),source:text.value});
  }
}));
Array.from(get('choices').children).forEach((button,i)=>{button.onclick=()=>call('Lab_choose',i);});
text.onscroll=scrollEditor;
text.oninput=()=>{highlight();call('Lab_edited');};
text.onkeydown=e=>{
  if(e.key==='Tab'&&!e.shiftKey&&!text.readOnly){
    e.preventDefault();text.setRangeText('    ',text.selectionStart,text.selectionEnd,'end');
    text.dispatchEvent(new Event('input'));
  }
  if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();run.click();}
};
function save(data,filename){
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}));
  link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
get('source').onclick=()=>save(text.value,'main.pg');
get('wasm').onclick=()=>save(binary,'main.wasm');
get('reset').onclick=()=>call('Lab_reset');
run.onclick=()=>call('Lab_run',0);
get('build').onclick=()=>call('Lab_run',1);
call('Lab_boot',samples.length,navigator.platform.includes('Mac'));
