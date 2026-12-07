// Run against a local build preview and a local Chrome started with remote debugging.
// node test-support/browser-office.js <preview-url> <chrome-port>
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

const [, , url, port] = process.argv;
const browser = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
const ws = new WebSocket(browser.webSocketDebuggerUrl);
await once(ws,"open");
let seq = 0, sessionId;
const requests = new Map(), errors = [];
ws.onmessage = ({data}) => {
  const msg = JSON.parse(data);
  if (msg.method === "Runtime.exceptionThrown") errors.push(msg.params.exceptionDetails.exception?.description);
  if (!requests.has(msg.id)) return;
  const {resolve,reject} = requests.get(msg.id);
  requests.delete(msg.id);
  msg.error ? reject(Error(msg.error.message)) : resolve(msg.result);
};
function cdp(method,params={},session=sessionId) {
  const id = ++seq;
  return new Promise((resolve,reject)=>{
    requests.set(id,{resolve,reject});
    ws.send(JSON.stringify({method,params,id,sessionId:session}));
  });
}
async function evaluate(expression) {
  const res = await cdp("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
  if (res.exceptionDetails) throw Error(res.exceptionDetails.exception.description);
  return res.result.value;
}
async function wait(expression) {
  for(let i=0;i<120;i++) {
    if(await evaluate(expression)) return;
    await delay(100);
  }
  throw Error(expression+" timed out: "+ await evaluate("document.body.innerText.slice(-2500)"));
}
const screen = name => wait(`document.querySelector('#office-flow:not([hidden])')?.dataset.screen === '${name}'`);
async function click(selector) {
  await wait(`document.querySelector('${selector}')?.checkVisibility() && !document.querySelector('${selector}').disabled`);
  const {x,y} = await evaluate(`(()=>{const e=document.querySelector('${selector}');e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  await mouse("mousePressed",x,y);
  await mouse("mouseReleased",x,y);
}
const action = id => click(`[data-action="${id}"]`);
async function capture(name) {
  const dimensions = await evaluate("({width:innerWidth,height:innerHeight})");
  if (dimensions.width > dimensions.height && ["title","office","completed-office","list","commission"].includes(name)) {
    await evaluate("document.fonts.ready.then(()=>true)");
    const layout = await evaluate(`(()=>{
      const root=document.documentElement;
      const outside=[...document.querySelectorAll('#office-flow button,#office-flow img')].filter(e=>{
        const b=e.getBoundingClientRect();return b.left < -1 || b.top < -1 || b.right>innerWidth+1 || b.bottom>innerHeight+1;
      }).map(e=>e.dataset.action||e.alt);
      return {width:root.scrollWidth,height:root.scrollHeight,outside,
        title:document.querySelector('#office-flow h1')?.textContent,
        boxes:[...document.querySelectorAll('.commission aside,.contract,.contract > *')].map(e=>[e.tagName,e.clientHeight])};
    })()`);
    assert(layout.width<=dimensions.width && layout.height<=dimensions.height && !layout.outside.length,
      JSON.stringify({name,dimensions,layout}));
    if(name==="list") assert(await evaluate(`Array.from(document.querySelectorAll('.request-card')).every(c=>{
      const art=c.querySelector('img')??c.querySelector('.card-art');
      return art.getBoundingClientRect().bottom<=c.querySelector('strong').getBoundingClientRect().top+1;
    })`),"thumbnail overlaps a mission title");
  }
  if (!process.env.BRIDGE_QA_IMAGES) return;
  // A blink can replace the portrait src while decode() is pending.
  await evaluate(`Promise.all([...document.querySelectorAll('#office-flow img')].map(i=>{
    const frame=new Image();frame.src=i.src;return frame.decode();
  }))`);
  await evaluate(`Promise.all([...document.querySelectorAll('.office-scene,.letter-sheet')].map(async e=>{
    const url=getComputedStyle(e).backgroundImage.match(/^url\\("(.*)"\\)$/)?.[1];
    if(url){const i=new Image(); i.src=url; await i.decode();}
  }))`);
  await evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
  const {data} = await cdp("Page.captureScreenshot",{format:"jpeg",quality:78});
  await writeFile(join(process.env.BRIDGE_QA_IMAGES,dimensions.width+"-"+name+".jpg"),Buffer.from(data,"base64"));
}
const mouse = (type,x,y) => cdp("Input.dispatchMouseEvent",{type,x,y,button:"left",buttons:type==="mouseReleased"?0:1,clickCount:1});
async function draw(from,to=from) {
  const point = x => evaluate(`(()=>{const svg=document.querySelector('#bridge-editor');svg.scrollIntoView({behavior:'instant',block:'center'});return new DOMPoint(${x},320).matrixTransform(svg.getScreenCTM()).toJSON()})()`);
  const a=await point(from), b=await point(to);
  await mouse("mousePressed",a.x,a.y);
  if(from!==to) await mouse("mouseMoved",b.x,b.y);
  await mouse("mouseReleased",b.x,b.y);
}
async function run() {
  await evaluate("document.querySelector('#traffic-speed').value='instant'");
  await click("#run-analysis");
}
async function accept(expectTools) {
  await screen("commission");
  await action("skip");
  await wait("Array.from(document.querySelectorAll('#office-flow img')).every(i=>i.complete && i.naturalWidth)");
  await capture("commission");
  await action("accept");
  assert(await evaluate("document.querySelector('.accept-stamp')?.checkVisibility()"),"acceptance stamp");
  if(expectTools) {await screen("tools"); await capture("tools"); await action("use");}
  await wait("document.querySelector('.game-shell').checkVisibility()");
}
async function desk() {
  await screen("title"); await capture("title"); await action("start"); await screen("demo"); await action("home");
  await screen("office"); await capture("office"); await action("list");
  await capture("list");
  if(await evaluate("document.querySelector('.request-card.locked')!==null")) {
    assert(await evaluate("!document.querySelector('.request-card.locked img')"));
    await capture("locked-list");
  }
}
async function checkRenderedFonts() {
  await cdp("DOM.enable");
  await cdp("CSS.enable");
  const {root} = await cdp("DOM.getDocument");
  for(const selector of [".board-head h1",".request-card strong",".card-art small"]) {
    const {nodeId} = await cdp("DOM.querySelector",{nodeId:root.nodeId,selector});
    const {fonts} = await cdp("CSS.getPlatformFontsForNode",{nodeId});
    assert(fonts.some(f=>f.isCustomFont && f.glyphCount>0),selector);
    console.log(selector,fonts.filter(f=>f.isCustomFont).map(f=>f.familyName).join(", "));
  }
}
const {browserContextId} = await cdp("Target.createBrowserContext",{disposeOnDetach:true});
try {
  const {targetId} = await cdp("Target.createTarget",{url:"about:blank",browserContextId});
  ({sessionId} = await cdp("Target.attachToTarget",{targetId,flatten:true}));
  await cdp("Runtime.enable");
  await cdp("Network.enable");
  await cdp("Network.emulateNetworkConditions",{offline:false,latency:150,downloadThroughput:200000,uploadThroughput:100000});
  await cdp("Emulation.setDeviceMetricsOverride",{width:1280,height:800,deviceScaleFactor:1,mobile:false});
  await cdp("Page.navigate",{url});
  await screen("title");
  assert(!await evaluate("performance.getEntriesByType('resource').some(e=>e.name.includes('/npc/') || e.name.includes('/backgrounds/mission-'))"));
  await desk();
  await checkRenderedFonts();
  await cdp("Network.emulateNetworkConditions",{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  assert(await evaluate("document.querySelector('[data-action=\"ch1-2\"]').disabled"));
  await action("ch1-1"); await accept(true); await draw(360,600); await run();
  await wait("document.querySelector('#mission-score').innerText.includes('설계의 비밀')");
  await click("#next-mission"); await accept(true);
  assert.match(await evaluate("document.querySelector('#design-title').innerText"), /자전거/);
  await click("#back-office"); await action("list"); await action("ch1-1"); await accept(false);
  await draw(360,600); await run(); await wait("!document.querySelector('#mission-score').hidden");
  assert.doesNotMatch(await evaluate("document.querySelector('#mission-score').innerText"), /설계의 비밀/);
  console.log("M1 first approval, M2 tools, M1 retry passed");
  // Set up only the seven prerequisite approvals in the disposable browser context.
  await evaluate(`(()=>{const k="bridge-challenge.chapter1.v1",p=JSON.parse(localStorage[k]);p.approved=Array.from({length:7},(_,i)=>"ch1-"+(i+1));localStorage[k]=JSON.stringify(p)})()`);
  await cdp("Page.reload"); await desk(); await action("ch1-8"); await accept(true);
  for(let x=120;x<840;x+=120) await draw(x,x+120);
  await click('[data-tool="pier"]'); await draw(280); await draw(680);
  await run(); await screen("reward"); await capture("reward"); await action("letter"); await action("read"); await capture("letter"); await action("home");
  await capture("completed-office");
  await action("reward"); await action("home"); await action("free");
  await wait("document.querySelector('#design-title').textContent === '자유 설계'");
  for(const [width,height] of [[844,390],[667,375]]) {
    await cdp("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:true});
    await cdp("Page.reload"); await desk();
    if(width===667) {
      for(let i=1;i<8;i++) {
        await action("ch1-"+i); await action("skip"); await capture("commission"); await action("list");
      }
    }
    await action("ch1-8"); await accept(false);
  }
  const loaded = await evaluate("[...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family)");
  for (const family of ["Office Jua","Office Do Hyeon","Office Galmuri"]) assert(loaded.some(f=>f.includes(family)),family);
  await click("#back-office");
  await cdp("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await capture("portrait-office");
  assert(await evaluate("document.documentElement.scrollWidth<=innerWidth && document.querySelector('.rotate-note').checkVisibility()"));
  await action("list"); await action("ch1-8"); await accept(false);
  assert(await evaluate("document.querySelector('#design-title').textContent.includes('도시')"));
  const decoded = await evaluate(`(async()=>{
    const missions=Array.from({length:8},(_,i)=>'mission-0'+(i+1));
    const paths=[...['office',...missions].map(n=>'backgrounds/'+n+'.webp'),
      ...missions.flatMap(n=>['idle','blink','talk','worried','happy','special'].map(s=>'npc/'+n+'/'+s+'.png')),
      ...['closed','open','paper'].map(n=>'letters/letter-'+n+'.png'),
      ...['01','02','03'].map(n=>'rewards/rosette-'+n+'.png')];
    for(const path of paths){const img=new Image();img.src=new URL('assets/'+path,location.href);await img.decode();}
    return paths.length;
  })()`);
  assert.equal(decoded,63);
  await cdp("Network.setCacheDisabled",{cacheDisabled:true});
  await cdp("Network.setBlockedURLs",{urls:["*/fonts/*"]});
  await cdp("Page.reload"); await desk(); await action("ch1-1"); await accept(false);
  console.log("Local fonts loaded; navigation and acceptance also passed with font downloads blocked");
  assert.deepEqual(errors,[]);
  console.log("M8 editor → real worker approval → chapter reward, letter, rosette and free design passed");
} finally {
  sessionId = undefined;
  await cdp("Target.disposeBrowserContext",{browserContextId});
  ws.close();
}
