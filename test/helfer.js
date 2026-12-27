"use strict";
const {profil} = require("./profil.js");
// Kleiner Helfer fuer test/reif.js: Edge oder Chrome ohne Fenster steuern, mit echten Mausklicks (merkt, wenn etwas davor liegt).
// Die Dateiauswahl des Browsers wird durch einen Ordner im Browserprofil ersetzt.
const {spawn}=require("child_process"),fs=require("fs"),os=require("os"),path=require("path");
const warte=ms=>new Promise(r=>setTimeout(r,ms));
const BROWSER=["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe","C:/Program Files/Google/Chrome/Application/chrome.exe"].find(p=>fs.existsSync(p));
const PICKER=`(()=>{const wurzel=()=>navigator.storage.getDirectory();
 window.showOpenFilePicker=async()=>{const n=localStorage.getItem('__datei')||'board.md';return [await (await wurzel()).getFileHandle(n)]};
 window.showSaveFilePicker=async o=>{localStorage.setItem('__datei',o.suggestedName);return (await wurzel()).getFileHandle(o.suggestedName,{create:true})};
 window.showDirectoryPicker=async()=>wurzel();})()`;
async function start({cdp,locale="de-DE",picker=true}){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"bm_gang_"));
 const br=spawn(BROWSER,["--headless=new","--remote-debugging-port="+cdp,"--user-data-dir="+profil(tmp),"--no-first-run","--no-default-browser-check","--disable-extensions","--disable-sync","--disable-background-networking","--disable-component-update","--lang="+locale,"about:blank"],{stdio:"ignore"});
 let info;for(let i=0;i<80&&!info;i++){await warte(200);try{info=await(await fetch("http://127.0.0.1:"+cdp+"/json/version")).json()}catch(e){}}
 const ws=new WebSocket(info.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener("open",r));
 let nr=0;const offen=new Map(),ereignisse=[],konsole=[];
 ws.addEventListener("message",ev=>{const m=JSON.parse(ev.data);
  if(m.id&&offen.has(m.id)){const o=offen.get(m.id);offen.delete(m.id);m.error?o.nein(new Error(o.method+": "+m.error.message)):o.ok(m.result)}
  else if(m.method){ereignisse.push(m);
   if(m.method==="Runtime.exceptionThrown")konsole.push("AUSNAHME "+JSON.stringify(m.params.exceptionDetails).slice(0,300));
   if(m.method==="Runtime.consoleAPICalled"&&/error|warn/.test(m.params.type))konsole.push(m.params.type+" "+JSON.stringify(m.params.args).slice(0,300));
   if(m.method==="Log.entryAdded"&&/error|warn/.test(m.params.entry.level))konsole.push("LOG "+m.params.entry.text+" "+(m.params.entry.url||""));}});
 const roh=(method,params={},sessionId)=>{const id=++nr;ws.send(JSON.stringify({id,method,params,sessionId}));return new Promise((ok,nein)=>offen.set(id,{ok,nein,method}))};
 const {targetId}=await roh("Target.createTarget",{url:"about:blank"});
 const {sessionId}=await roh("Target.attachToTarget",{targetId,flatten:true});
 const c=(m,p)=>roh(m,p,sessionId);
 for(const d of["Page","Runtime","Log","Network"])await c(d+".enable");
 await c("Emulation.setLocaleOverride",{locale});
 await c("Network.setUserAgentOverride",{userAgent:(await roh("Browser.getVersion")).userAgent.replace("Headless",""),acceptLanguage:locale});
 if(picker)await c("Page.addScriptToEvaluateOnNewDocument",{source:PICKER});
 const ev=async x=>{const r=await c("Runtime.evaluate",{expression:x,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw new Error("JS: "+(r.exceptionDetails.exception&&r.exceptionDetails.exception.description||r.exceptionDetails.text)+" :: "+x.slice(0,120));return r.result.value};
 const bis=async(x,ms=6000)=>{for(let t=0;t<ms;t+=100){if(await ev(x))return true;await warte(100)}return false};
 const geh=async u=>{await c("Page.navigate",{url:u});await warte(300);await bis("document.readyState==='complete'");await warte(500)};
 let mobil=false;
 const groesse=async(w,h)=>{mobil=w<600;await c("Emulation.setDeviceMetricsOverride",{width:w,height:h,deviceScaleFactor:1,mobile:mobil});await c("Emulation.setTouchEmulationEnabled",{enabled:mobil})};
 const foto=async f=>{const r=await c("Page.captureScreenshot",{format:"jpeg",quality:72});fs.writeFileSync(f,Buffer.from(r.data,"base64"))};
 const ort=(sel,text)=>ev(`(()=>{const t=${JSON.stringify(text||"")};const l=[...document.querySelectorAll(${JSON.stringify(sel||"button,a,summary,label,[role=button],[role=menuitem],[role=option],.karte,input,textarea,select")})].filter(e=>{const b=e.getBoundingClientRect();return b.width>0&&b.height>0&&getComputedStyle(e).visibility!=='hidden'});const n=e=>(e.textContent||'').trim();const e=!t?l[0]:(l.find(e=>n(e)===t)||l.find(e=>n(e).startsWith(t))||l.find(e=>n(e).includes(t))||l.find(e=>[e.getAttribute('aria-label'),e.placeholder,e.title].some(a=>a&&a.includes(t))));if(!e)return null;e.scrollIntoView({block:'center'});const b=e.getBoundingClientRect(),x=b.x+Math.min(b.width/2,200),y=b.y+b.height/2;const o=document.elementFromPoint(x,y);return {x,y,frei:!!o&&(o===e||e.contains(o)||o.contains(e)),davor:o?(o.id||o.className||o.tagName)+'':''}})()`);
 const maus=async(x,y)=>{for(const type of["mousePressed","mouseReleased"])await c("Input.dispatchMouseEvent",{type,x,y,button:"left",clickCount:1})};
 const klick=async(sel,text)=>{const o=await ort(sel,text);if(!o)return "NICHT GEFUNDEN "+(text||sel);await maus(o.x,o.y);await warte(350);return o.frei?"ok":"VERDECKT von "+o.davor};
 const tippe=async t=>{await c("Input.insertText",{text:t});await warte(80)};
 const feld=async(sel,t)=>{const k=await klick(sel);await ev(`document.activeElement&&document.activeElement.select&&document.activeElement.select()`);await tippe(t);return k};
 const taste=async(key,mod=0)=>{const code={Enter:13,Escape:27,Tab:9,Backspace:8}[key]||0;for(const type of["keyDown","keyUp"])await c("Input.dispatchKeyEvent",{type,key,code:key,windowsVirtualKeyCode:code,modifiers:mod,text:type==="keyDown"&&key==="Enter"?"\r":undefined});await warte(250)};
 const breit=()=>ev(`(()=>{const W=innerWidth,r=[];if(document.documentElement.scrollWidth>W)r.push('SEITE '+document.documentElement.scrollWidth);for(const e of document.querySelectorAll('body *')){const b=e.getBoundingClientRect();if(!b.width||!b.height)continue;const s=getComputedStyle(e);if(s.visibility==='hidden')continue;if(/auto|scroll/.test(s.overflowX)&&e.scrollWidth>e.clientWidth+1&&!/PRE|TEXTAREA/.test(e.tagName))r.push('SCROLLT '+e.tagName+'#'+e.id+'.'+e.className+' '+e.scrollWidth+'>'+e.clientWidth);else if(b.right>W+1&&b.left<W)r.push('RAGT '+e.tagName+'#'+e.id+'.'+e.className+' '+Math.round(b.right))}return r.slice(0,8)})()`);
 const text=()=>ev("document.body.innerText");
 const ende=async()=>{try{await roh("Browser.close")}catch(e){}await warte(600);try{br.kill()}catch(e){}try{fs.rmSync(tmp,{recursive:true,force:true})}catch(e){}};
 return {c,ev,bis,geh,groesse,foto,ort,klick,maus,tippe,feld,taste,breit,text,ende,konsole,ereignisse,warte,tmp};
}
module.exports={start,warte};
