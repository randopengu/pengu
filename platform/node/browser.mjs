// Local Playwright port for Pengu test programs. Keep state in one worker
// so a suite can await real input, downloads and progressive HTTP responses.
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fixtures} from './fixtures.mjs';
import {runtime} from './page.mjs';
const {chromium}=createRequire(new URL('../../language/package.json',import.meta.url))('playwright');
let browser,page,server,pending,touch;
let errors=[],requests=[];
const file=p=>pathToFileURL(resolve(p)).href;

async function hold(path,count){
  const data=readFileSync(path);
  server=createServer((req,res)=>{
    if(req.url!=='/')return res.writeHead(404).end();
    pending=()=>res.end(data.subarray(count));
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Length':data.length});
    res.write(data.subarray(0,count));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  await page.goto('http://127.0.0.1:'+server.address().port+'/',{waitUntil:'commit'});
}

export async function close(){
  server?.closeAllConnections();server?.close();server=null;
  await browser?.close();browser=null;
}
export default async function dispatch(method,args){
  if(method==='launch'){
    browser=await chromium.launch(args);
    return browser.version();
  }
  if(method==='page'){
    await page?.close();touch=null;errors=[];requests=[];
    page=await browser.newPage(args);page.setDefaultTimeout(15000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,400)+' '+m.location().url.slice(0,240));});
    page.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url());});
    return;
  }
  if(method==='runtime')return page.evaluate(runtime,args);
  if(method==='touch'){
    touch??=await page.context().newCDPSession(page);
    return touch.send('Input.dispatchTouchEvent',args);
  }
  if(method==='serve'){
    if(server)throw Error('Test server already running');
    server=fixtures(args);server.listen(0,'127.0.0.1');await once(server,'listening');
    return 'http://127.0.0.1:'+server.address().port+'/';
  }
  if(method==='route'){
    await page.route('**/*',route=>{
      const key=new URL(route.request().url()).pathname;
      return Object.hasOwn(args,key)?route.fulfill(args[key]):route.abort();
    });
    return;
  }
  const [key,val,other]=args;
  const find=()=>page.locator(key);
  switch(method){
    case 'links':return find().evaluateAll(list=>list.map(el=>el.href));
    case 'errors':return errors;
    case 'requests':return requests;
    case 'file':await page.goto(file(key)+(val||''));return;
    case 'goto':await page.goto(key);return;
    case 'prefix':return hold(key,val);
    case 'release':pending();pending=null;return;
    case 'disable':return page.evaluate(k=>{globalThis[k]=undefined;},key);
    case 'global':await page.waitForFunction(k=>!!globalThis[k],key);return;
    case 'wait':return find().waitFor({timeout:val??30000});
    case 'timeout':return page.waitForTimeout(key);
    case 'download':{
      const event=page.waitForEvent('download');
      await find().click();return (await event).saveAs(val);
    }
    case 'fill':return find().fill(val);
    case 'attr':return find().getAttribute(val);
    case 'property':return find().evaluate((el,k)=>el[k],val);
    case 'style':return find().evaluate((el,k)=>getComputedStyle(el)[k],val);
    case 'duration':return find().evaluate(el=>el.getAnimations()[0].effect.getTiming().duration);
    case 'rect':return find().boundingBox();
    case 'viewport':return page.setViewportSize({width:key,height:val});
    case 'motion':return page.emulateMedia({reducedMotion:key});
    case 'screenshot':await page.screenshot({path:key});return;
    case 'mouse':case 'keyboard':case 'touchscreen':
      return page[method][key](...args.slice(1));
    case 'click':case 'tap':case 'innerText':case 'textContent':case 'allTextContents':
    case 'inputValue':case 'count':case 'isVisible':case 'isDisabled':return find()[method]();
    default:throw Error('Unknown browser operation: '+method);
  }
}
