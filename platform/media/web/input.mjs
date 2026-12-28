// Translate DOM events to the compiled controller. Element access and
// pointer lock must remain on the browser thread that received the event.
async function mediaInput(canvas,pad,app,options,qa){
  const knob=pad.querySelector('#knob'),captured=()=>!!document.pointerLockElement;
  const touch=e=>e.pointerType==='touch',scan=code=>SCANS[code]||0;
  const mod=await WebAssembly.compile(penguBytes(PLAYER));
  const {call,mem}=bindPengu(mod,()=>({
    Surface_active:app.active,Surface_mode:app.currentMode,
    Surface_input:app.input,Surface_advance:app.advance,
    Surface_round:Math.round,Surface_ceil:Math.ceil,
    Surface_width:()=>innerWidth,Surface_height:()=>innerHeight,
    Surface_density:()=>canvas.clientWidth*devicePixelRatio,
    Surface_capture:id=>canvas.setPointerCapture(id),
    Surface_unlock:()=>document.exitPointerLock(),
    Surface_present:(w,h)=>{canvas.width=w;canvas.height=h;},
    Surface_paint:()=>{app.paint();canvas.dataset.mode=String(app.currentMode());},
    Surface_stick:(x,y)=>{if(knob)knob.style.transform='translate('+x+'px,'+y+'px)';},
    Surface_display:(active,show)=>{
      pad.hidden=!show||!pad.childElementCount;
      canvas.style.cursor=active?'crosshair':'pointer';
    },
    Surface_focus:lock=>{
      canvas.focus();app.activateAudio?.();
      if(lock){try{canvas.requestPointerLock()?.catch(()=>{});}catch{}}
    }
  }));
  const keys=names=>mem.array((names||[]).map(scan));
  call('Player_start',keys(options.stick),keys(options.activate),
    matchMedia('(pointer: coarse)').matches,scan(options.routes?.[location.hash.slice(1)]),qa);
  if(qa)return;
  document.addEventListener('keydown',e=>{
    if(call('Controls_keyDown',scan(e.code),e.metaKey,e.altKey,e.repeat,captured()))e.preventDefault();
  });
  document.addEventListener('keyup',e=>call('Controls_key',scan(e.code),0));
  canvas.addEventListener('contextmenu',e=>e.preventDefault());
  canvas.addEventListener('wheel',e=>{
    if(call('Controls_wheel',e.deltaY))e.preventDefault();
  },{passive:false});
  document.addEventListener('pointerlockchange',()=>call('Controls_lock',document.pointerLockElement===canvas));
  window.addEventListener('blur',()=>call('Controls_blur'));
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)call('Controls_blur');
    call('Player_reset',performance.now());
  });
  canvas.addEventListener('pointerdown',e=>{
    e.preventDefault();call('Controls_press',e.pointerId,e.clientX,e.clientY,touch(e),e.button,captured());
  });
  document.addEventListener('mousemove',e=>call('Controls_mouse',e.movementX,e.movementY,!!e.buttons));
  canvas.addEventListener('pointermove',e=>call('Controls_drag',e.pointerId,e.clientX,e.clientY));
  for(const event of ['pointerup','pointercancel']){
    window.addEventListener(event,e=>call('Controls_lift',e.pointerId,touch(e),e.button));
  }
  for(const button of pad.querySelectorAll('button')){
    button.onpointerdown=e=>{e.preventDefault();call('Controls_tap',scan(button.dataset.key));};
  }
  window.addEventListener('resize',()=>call('Player_resize'));
  return call;
}
