// An independent Pengu state and event tree for every root on the page.
function penguRoots(){
    const targets=Array.from(document.querySelectorAll('pengu-root'));
    if(!targets.length)throw Error('Expected <pengu-root></pengu-root>');
    return targets;
}
function penguBytes(data){
    const s=atob(data);
    const a=new Uint8Array(s.length);
    for(let i=0;i<s.length;i++)a[i]=s.charCodeAt(i);
    return a;
}
function reportMountError(error){
    const status=document.createElement('pre');
    status.setAttribute('role','alert');
    status.textContent=String(error);
    (document.querySelector('pengu-root')||document.body).replaceChildren(status);
    console.error(error);
}
