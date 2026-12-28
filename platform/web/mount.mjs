async function mountPengu(){
    const wasm=await WebAssembly.compile(penguBytes(WASM));
    for(const element of penguRoots()){
        const app=await loadPenguModule(wasm);
        const views=Object.keys(app.exports).filter(name=>name.endsWith('_render'));
        const name=element.getAttribute('component')||views[0]?.slice(0,-7);
        if(!name)throw Error('Expected a PGX component with a render block');
        const observe=inspectPenguView?.(element,name,app);
        app.reactive.createInstance(name,element,observe);
        element.dataset.ready='true';
    }
}
mountPengu().catch(reportMountError);
