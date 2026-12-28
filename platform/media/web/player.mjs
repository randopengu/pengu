async function playPenguMedia(){
  const roots=penguRoots();
  if(roots.length!==1)throw Error('Expected one media root');
  const options=MEDIA.web||{};
  document.title=MEDIA.title;
  const root=roots[0],template=root.querySelector('#pengu-surface');
  template.replaceWith(template.content);
  const canvas=root.querySelector('#arena'),pad=root.querySelector('#touch');
  const status=root.querySelector(':scope > #load');
  const bytes=penguBytes(PACK);
  const compressed=new Blob([bytes.subarray(4)]).stream();
  const raw=await new Response(compressed.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
  const device=mediaDevice(canvas,raw,GLSL,MEDIA);
  const app=await loadPenguSession(loadPenguModule,penguBytes(WASM),device.imports);
  app.reset();
  app.prepare();
  const qa=location.hash==='#test';
  const call=await mediaInput(canvas,pad,app,options,qa);
  if(qa)app.step(0,0,0);
  app.paint();
  status?.remove();
  inspectPenguMedia?.(root,app,canvas,MEDIA.title,PENGU_FRAME);
  roots[0].dataset.ready='true';
  if(qa){
    window.flight={
      mode:app.currentMode,
      push(rows){for(const row of rows)app.step(...row);return Array.from(app.words());},
      draw(){app.paint();return device.error();}
    };
    return;
  }
  call('Player_reset',performance.now());
  call('Player_resize');
  call('Controls_sync');
  function frame(now){call('Player_frame',now);requestAnimationFrame(frame);}
  requestAnimationFrame(frame);
}
playPenguMedia().catch(reportMountError);
