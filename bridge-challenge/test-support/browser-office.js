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
    if(errors.length) throw Error(errors[0]);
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
  await evaluate("document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))");
  const extent=await evaluate("({w:document.documentElement.scrollWidth,h:document.documentElement.scrollHeight})");
  assert(extent.w<=dimensions.width && extent.h<=dimensions.height,JSON.stringify({name,dimensions,extent}));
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
  if (name === "design") {
    const overlap = await evaluate(`(() => {
      const buttons = [...document.querySelectorAll('.camera-bar button,.item-slot,#mentor,#back-office,#run-analysis,#fullscreen,#sound-switch')];
      const boxes = buttons.map(b => b.getBoundingClientRect());
      return boxes.some((a,i) => boxes.slice(i+1).some(b =>
        a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom));
    })()`);
    assert.equal(overlap, false, "editor buttons overlap");
  }
  if (name === "letter") {
    assert(await evaluate(`(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const paper = box('.letter-sheet'), copy = box('.letter-copy'), home = box('[data-action=home]');
      return copy.left > paper.left && copy.right < paper.right && copy.top > paper.top &&
        copy.bottom < paper.bottom && home.top >= paper.bottom;
    })()`), "letter content or return control exceeds its allotted area");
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
const point = (x,y) => evaluate(`new DOMPoint(${x},${y}).matrixTransform(document.querySelector('#bridge-editor').getScreenCTM()).toJSON()`);
async function draw(from,to=from,y=320,endY=y) {
  const a=await point(from,y), b=await point(to,endY);
  await mouse("mousePressed",a.x,a.y);
  if(from!==to || y!==endY) await mouse("mouseMoved",b.x,b.y);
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
  const background = await evaluate("document.querySelector('.site-photo').getAttribute('src')");
  await action("accept");
  assert(await evaluate("document.querySelector('.accept-stamp')?.checkVisibility()"),"acceptance stamp");
  if(expectTools) {await screen("tools"); await capture("tools"); await action("use");}
  await screen("site");await capture("site");await action("build");
  await wait("document.querySelector('.game-shell').checkVisibility()");
  assert.equal(await evaluate("document.querySelector('#scene-art').getAttribute('href')"), background);
  await capture("design");
}
const tool=id=>click(`[data-tool="${id}"]`);
async function arch(left,right,base,rise) {
  await tool("rib"); await draw(left,left,base); await draw(right,right,base);
  const mid=(left+right)/2,initial=base-(right-left)/4;
  // Approach from five units above the handle so the final drag registers even at its preset height.
  const a=await point(mid,initial),b=await point(mid,base-rise),c=await point(mid,initial-16);
  await mouse("mousePressed",a.x,a.y);await mouse("mouseMoved",c.x,c.y);await mouse("mouseMoved",b.x,b.y);await mouse("mouseReleased",b.x,b.y);
}
async function stays(height,anchors) {
  await tool("tower");
  for(const x of [320,640]) await draw(x,x,440,height);
  await tool("cable");
  for(const [tower,deck] of anchors) await draw(tower,deck,height,320);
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
  await cdp("Page.enable");
  await cdp("Network.enable");
  await cdp("Network.emulateNetworkConditions",{offline:false,latency:150,downloadThroughput:200000,uploadThroughput:100000});
  await cdp("Emulation.setDeviceMetricsOverride",{width:1280,height:800,deviceScaleFactor:1,mobile:false});
  // Count scheduled notes while keeping the browser's audio graph and playback intact.
  await cdp("Page.addScriptToEvaluateOnNewDocument",{source:`
    window.scheduledNotes = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) {
      const result = start.apply(this, args);
      window.scheduledNotes++;
      return result;
    };
  `});
  await cdp("Page.navigate",{url});
  await screen("title");
  assert(!await evaluate("performance.getEntriesByType('resource').some(e=>e.name.includes('/npc/') || e.name.includes('/backgrounds/mission-'))"));
  await desk();
  await checkRenderedFonts();
  await cdp("Network.emulateNetworkConditions",{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  assert(await evaluate("document.querySelector('[data-action=\"ch1-2\"]').disabled"));
  await action("ch1-1"); await accept(true);
  assert(await evaluate("window.scheduledNotes > 0"), "interaction scheduled an effect");
  await click("#sound-switch");
  const mutedNotes = await evaluate("window.scheduledNotes");
  await cdp("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:2});
  const a=await point(360,320), b=await point(540,280);
  const finger=(id,p,dx=0)=>({id,x:p.x+dx,y:p.y});
  const touch=(type,touchPoints)=>cdp("Input.dispatchTouchEvent",{type,touchPoints});
  await touch("touchStart",[finger(1,a)]);
  await touch("touchMove",[finger(1,a,12)]);
  await touch("touchStart",[finger(1,a,12),finger(2,b)]);
  await touch("touchMove",[finger(1,a),finger(2,b,25)]);
  await touch("touchEnd",[]);
  await touch("touchStart",[finger(1,a)]);await touch("touchCancel",[]);
  assert.equal(await evaluate("document.querySelector('#road-count').textContent"),"0");
  await click("#fit-view");await cdp("Emulation.setTouchEmulationEnabled",{enabled:false});
  await click("#zoom-in");await tool("pan");await draw(440,480,260,280);await tool("road");
  await draw(360,600);await click("#fit-view"); await click("#back-office"); await screen("site"); await action("build");
  assert.equal(await evaluate("document.querySelector('#road-count').textContent"),"1");
  await click("#undo-design");
  assert.equal(await evaluate("document.querySelector('#road-count').textContent"), "0");
  await click("#redo-design");
  assert.equal(await evaluate("document.querySelector('#road-count').textContent"), "1");
  await click("#mentor");await click('[data-tab="tools"]');await capture("mentor");await click("#close-book");
  await run();
  await wait("document.querySelector('#secret-card').checkVisibility() && !document.querySelector('#mission-score').hidden");
  await capture("approved");await click("#redesign");await run();await wait("!document.querySelector('#mission-score').hidden");
  assert(await evaluate("document.querySelector('#secret-card').hidden"));
  assert.equal(await evaluate("window.scheduledNotes"), mutedNotes, "mute suppresses effects");
  await click("#sound-switch");
  await wait("window.scheduledNotes > " + mutedNotes);
  await click("#sound-switch");
  await click("#next-mission"); await accept(true);
  assert.match(await evaluate("document.querySelector('#design-title').innerText"), /자전거/);
  await draw(280,480);await draw(480,680);await run();await wait("document.querySelector('#analysis-result').dataset.state==='failure'");
  await capture("failed");await click("#inspect-failure");await capture("analysis");await click("#redesign");
  assert.equal(await evaluate("document.querySelector('#road-count').textContent"),"2");
  await tool("pier");await draw(480);await run();
  for(const n of [3,4,5,6,7,8]){
    await click("#next-mission");await accept([3,5,7].includes(n));
    if(n===8) break;
    if(n===3 || n===4){
      const y=n===3?240:400;
      await draw(240,480);await draw(480,720);await tool("truss");
      await draw(240,480,320,y);await draw(480,720,y,320);await draw(480,480,y,320);
    }else if(n===5 || n===6){
      await draw(320,480);await draw(480,640);
      if(n===5) await arch(360,600,400,40);else await arch(320,640,320,80);
    }else{
      for(let x=160;x<800;x+=160) await draw(x,x+160);
      await stays(240,[[320,400],[320,240],[640,560],[640,720]]);
    }
    await run();await wait("document.querySelector('.game-shell').dataset.phase==='result'");
    assert(await evaluate("!document.querySelector('#mission-score').hidden"),"M"+n+": "+await evaluate("document.querySelector('#result-summary').innerText"));
    console.log("M"+n+" approved");
  }
  for(let x=120;x<840;x+=120) await draw(x,x+120);
  await arch(200,760,400,80);await stays(200,[[320,200],[320,440],[640,520],[640,760]]);
  await tool("pier");await draw(240);await tool("truss");await draw(200,280,400,320);
  await capture("mixed-design");await evaluate("document.querySelector('#traffic-speed').value='1'");await click("#run-analysis");
  await wait("document.querySelector('#traffic-layer').childElementCount>0");
  await capture("passage");
  await click("#forces");await click("#forces");await evaluate("document.querySelector('#traffic-speed').value='instant'");
  await click("#next-mission");await screen("reward"); await capture("reward"); await action("letter"); await action("read"); await capture("letter"); await action("home");
  await capture("completed-office");
  await action("reward"); await click("#back-office"); await action("free");
  await wait("document.querySelector('#design-title').textContent === '자유 설계'");
  for(const [width,height] of [[1366,768],[1920,1080],[844,390],[667,375]]) {
    await cdp("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:width<900});
    await cdp("Page.reload"); await desk();
    if(width===667) {
      for(let i=1;i<=8;i++) {
        const card = await evaluate(`document.querySelector('[data-action="ch1-${i}"] img').src`);
        await action("ch1-"+i); await action("skip");
        assert.equal(await evaluate("document.querySelector('.site-photo').src"), card);
        await capture("commission"); await click("#back-office");
      }
    }
    await click("#back-office"); await screen("office"); await action("letter"); await action("read"); await capture("letter");
    await action("home"); await action("list"); await action("ch1-8"); await accept(false);
    if(width===667){
      const a=await point(120,320),b=await point(360,320);
      await cdp("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:2});
      await touch("touchStart",[finger(1,a)]);await touch("touchMove",[finger(1,b)]);await touch("touchEnd",[]);
      assert.equal(await evaluate("document.querySelector('#road-count').textContent"),"1");
      await cdp("Emulation.setTouchEmulationEnabled",{enabled:false});
      await draw(360,600);await draw(600,840);
      const before=await point(360,320);await run();
      await wait("document.querySelector('.game-shell').dataset.phase==='result'");
      const after=await point(360,320);
      assert(Math.hypot(before.x-after.x,before.y-after.y)<1,"test transition moved bridge coordinates");
      await click("#inspect-failure");await capture("analysis");await click("#redesign");
    }
  }
  const loaded = await evaluate("[...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family)");
  for (const family of ["Office Jua","Office Do Hyeon","Office Galmuri"]) assert(loaded.some(f=>f.includes(family)),family);
  for(let i=0;i<4;i++) await click("#back-office");
  await cdp("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await wait("document.querySelector('#rotation-gate').open");
  await capture("portrait-office");
  assert(await evaluate("document.documentElement.scrollWidth<=innerWidth && document.querySelector('#rotation-gate').checkVisibility() && document.querySelector('#sound-switch').getAttribute('aria-pressed')==='false'"));
  await cdp("Emulation.setDeviceMetricsOverride",{width:844,height:390,deviceScaleFactor:1,mobile:true});
  await wait("!document.querySelector('#rotation-gate').open");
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
  await cdp("Emulation.setDeviceMetricsOverride",{width:1280,height:800,deviceScaleFactor:1,mobile:false});
  await click("#fullscreen");
  await wait("!!document.fullscreenElement");
  await click("#back-office");
  await screen("site");
  assert(await evaluate("!!document.fullscreenElement"));
  await capture("fullscreen");
  await click("#fullscreen");
  await wait("!document.fullscreenElement");
  assert.deepEqual(errors,[]);
} finally {
  sessionId = undefined;
  await cdp("Target.disposeBrowserContext",{browserContextId});
  ws.close();
}
