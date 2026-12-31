import {emitKeypressEvents} from 'node:readline';
import {PassThrough} from 'node:stream';

const segments=new Intl.Segmenter(undefined,{granularity:'grapheme'});
const esc='\x1b[';
const reset=esc+'0m';

// Count cells per grapheme, keeping combining marks and emoji sequences intact.
// Ambiguous-width characters use the common single-column terminal setting.
export function cellWidth(g){
  if(/^[\p{Mark}\p{Cf}]+$/u.test(g))return 0;
  if(/\p{Emoji_Presentation}|\uFE0F|\u20E3/u.test(g))return 2;
  const c=g.codePointAt(0);
  return (c>=0x1100&&c<=0x115f)||(c>=0x2329&&c<=0x232a)||
    (c>=0x2e80&&c<=0xa4cf&&c!==0x303f)||(c>=0xac00&&c<=0xd7a3)||
    (c>=0xf900&&c<=0xfaff)||(c>=0xfe10&&c<=0xfe19)||(c>=0xfe30&&c<=0xfe6f)||
    (c>=0xff01&&c<=0xff60)||(c>=0xffe0&&c<=0xffe6)||
    (c>=0x20000&&c<=0x3fffd)?2:1;
}
export function wrapRows(text,columns){
  const lines=[];
  let row='',style='',used=0;
  function next(){
    lines.push(row+(style?reset:''));
    row=style;
    used=0;
  }
  function add(g){
    const width=cellWidth(g);
    if(columns>0&&used>0&&used+width>columns)next();
    row+=g;
    used+=width;
  }
  for(const part of text.split(/(\x1b\[[\d;]+m|\n|\t)/)){
    if(!part)continue;
    if(part==='\n'){next();continue;}
    if(part==='\t'){
      const spaces=8-used%8;
      for(let i=0;i<spaces;i++)add(' ');
      continue;
    }
    if(part.startsWith(esc)&&/^\x1b\[[\d;]+m$/.test(part)){
      style=part===reset?'':style+part;
      row+=part;
      continue;
    }
    for(const {segment} of segments.segment(part))add(segment);
  }
  next();
  return lines;
}

export function changedRows(prev,lines){
  let patch='';
  for(let i=0;i<Math.max(lines.length,prev.length);i++){
    if(prev[i]!==lines[i])patch+=esc+(i+1)+';1H'+esc+'2K'+(lines[i]??'');
  }
  return patch;
}

export function terminalPorts(mem,input,output=process.stdout){
  let session;
  function begin(){
    input??=process.stdin;
    if(session)throw Error('Terminal already active');
    const tty=!!output.isTTY&&process.env.TERM!=='dumb';
    const raw=!!input.isRaw;
    const paused=input.isPaused();
    const keys=new PassThrough();
    const queue=[];
    let waiting,end=false,previous=[],resized=false;
    function send(token){
      if(end)return;
      if(token==='')end=true;
      if(waiting){const resolve=waiting;waiting=null;resolve(token);}
      else queue.push(token);
    }
    function resize(){
      if(!resized){resized=true;send('@resize');}
    }
    function data(chunk){keys.write(chunk);}
    function eof(){keys.end();send('');}
    function key(text,k){
      if(k.ctrl&&k.name==='c'){send('');return;}
      if(k.ctrl){send('@ctrl:'+k.name);return;}
      if(['up','down','left','right','escape','backspace','delete','tab','home','end','pageup','pagedown','return','enter'].includes(k.name)){
        send('@'+(k.name==='enter'?'return':k.name));return;
      }
      if(text)send(':'+text);
    }
    function finish(){
      if(!session)return;
      session=null;
      input.off('data',data);
      input.off('end',eof);
      input.off('error',eof);
      output.off('resize',resize);
      process.off('exit',finish);
      keys.off('keypress',key);
      keys.destroy();
      if(input.isTTY)input.setRawMode(raw);
      if(paused||!input.listenerCount('data'))input.pause();
      if(tty)output.write(esc+'?25h'+esc+'?1049l');
      send('');
    }
    function paint(text){
      const lines=wrapRows(text,tty?output.columns:0);
      if(tty&&output.rows)lines.length=Math.min(lines.length,output.rows);
      const patch=tty?changedRows(previous,lines):lines.join('\n')+'\n';
      if(patch&&(tty||previous.join('\n')!==lines.join('\n')||!previous.length))output.write(patch);
      previous=lines;
    }
    async function read(){
      if(waiting)throw Error('Only one outstanding terminal read is supported');
      const token=queue.length?queue.shift():end?'':await new Promise(resolve=>{waiting=resolve;});
      if(token==='@resize'){resized=false;previous=[];if(tty)output.write(esc+'2J');}
      return mem.encode(token);
    }
    session={finish,paint,read};
    try{
      emitKeypressEvents(keys);
      keys.on('keypress',key);
      process.once('exit',finish);
      if(input.isTTY)input.setRawMode(true);
      if(tty)output.write(esc+'?1049h'+esc+'?25l');
      output.on('resize',resize);
      input.once('end',eof);
      input.once('error',eof);
      input.on('data',data);
      if(input.readableEnded)eof();
      else input.resume();
    }catch(error){finish();throw error;}
  }
  return {
    Terminal_clean:p=>mem.encode(mem.string(p).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g,'')),
    Terminal_sgr:p=>{
      const style=mem.string(p);
      if(!/^\d{1,3}(;\d{1,3})*$/.test(style))throw TypeError('Invalid terminal style');
      return mem.encode(esc+style+'m');
    },
    Terminal_wrap:(p,width)=>mem.encode(wrapRows(mem.string(p),width).join('\n')),
    Terminal_columns:()=>output.isTTY?output.columns||0:0,
    Terminal_begin:begin,
    TerminalInput_readKey:()=>session.read(),
    Terminal_paintText:p=>session.paint(mem.string(p)),
    Terminal_finish:()=>session?.finish()
  };
}
