/**
 * The project's path inside the chat (036, MCP Apps): the validated two-lane schema, drawn from the
 * tool's structured result. Hosts that show apps (MCP Apps, ChatGPT) render it in a sandboxed
 * frame; others read the same facts as text. Self-contained: no network, no script from elsewhere.
 */
export const PATH_VIEW_URI = 'ui://pono/project-path.html';
export const APP_MIME = 'text/html;profile=mcp-app';

export const PATH_VIEW_HTML = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pono</title>
<style>
:root{--bg:#f8f6f2;--paper:#fff;--lane:#f1eee8;--ink:#15171a;--soft:#3c4248;--mute:#6b7279;--line:#cfcac0;
--ok:#1d6b45;--run:#2f5f9e;--warn:#8a5a0e;--bad:#a3261c;--idle:#8a8f95;font-family:"Inter Tight",system-ui,sans-serif}
@media (prefers-color-scheme:dark){:root{--bg:#131416;--paper:#1b1c1f;--lane:#17181b;--ink:#ecebe7;--soft:#c2c2bf;--mute:#9a9da2;--line:#3a3d42;
--ok:#5fb183;--run:#7aa7e0;--warn:#d9a645;--bad:#e3715f;--idle:#6e7176}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);padding:12px}
h1{font-size:16px;margin:0 0 4px}p{margin:0 0 10px;color:var(--soft);font-size:13px}
.wrap{overflow-x:auto}svg{display:block;width:100%;min-width:720px;height:auto}
.lane{fill:var(--paper);stroke:var(--line)}.lane.p{fill:var(--lane);stroke-dasharray:5 4}
.ll{font-size:11px;font-weight:600;letter-spacing:.06em;fill:var(--mute)}
.box{fill:var(--paper);stroke:var(--line)}.t{font-size:14px;font-weight:700;fill:var(--ink)}
.s{font-size:12px;font-weight:600;fill:var(--soft)}.f{font-size:11.5px;fill:var(--soft)}
.e{fill:none;stroke:var(--mute);stroke-width:1.5}
.healthy .box{stroke:var(--ok)}.active .box{stroke:var(--run);stroke-width:1.6}.warning .box{stroke:var(--warn);stroke-width:1.6}
.failing .box{stroke:var(--bad);stroke-width:1.6}.d{fill:var(--idle)}.healthy .d{fill:var(--ok)}.active .d{fill:var(--run)}
.warning .d{fill:var(--warn)}.failing .d{fill:var(--bad)}
</style></head><body>
<h1 id="title">Pono</h1><p id="verdict"></p>
<div class="wrap"><svg id="svg" viewBox="0 0 900 360" role="img" aria-label="Chemin du projet"></svg></div>
<script>
var L={ai:"Ton IA",sandbox:"Sandbox",code:"Ton code",rule:"La règle",hosting:"Hébergeur",database:"Base"};
var V={release_waiting:"Une mise en ligne attend ta validation dans la console.",production_down:"La production ne répond pas.",
release_not_live:"La dernière mise en ligne n'a pas été construite.",not_online:"Pas encore en ligne.",all_good:"Tout va bien."};
var POS={ai:[0,"t"],sandbox:[1,"b"],code:[2,"t"],rule:[3,"b"],hosting:[4,"t"],database:[5,"t"]};
var W=136,H=104,X=function(c){return 10+c*148},Y=function(l){return l==="t"?46:226};
function esc(s){return String(s==null?"":s).replace(/[&<>]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;"}[c]})}
function line(s){var f=s.facts||{},o=[];
 if(s.id==="ai"&&f.lastAt)o.push("dernier geste "+String(f.lastAt).slice(11,16));
 if(s.id==="sandbox")o.push(s.state);
 if(s.id==="code")o.push("branche "+(f.branch||"dev"));
 if(s.id==="rule"){o.push("mode "+(f.mode||""));if(f.number)o.push("#"+f.number+" "+s.state)}
 if(s.id==="hosting"&&f.url)o.push(String(f.url).replace(/^https?:\\/\\//,"").slice(0,22));
 if(s.id==="database")o.push(s.state);return o}
function render(d){if(!d||!d.steps)return;
 document.getElementById("title").textContent=d.project||"Pono";
 document.getElementById("verdict").textContent=V[d.verdict]||"";
 var g='<rect class="lane" x="2" y="4" width="896" height="170" rx="10"/><text class="ll" x="16" y="28">À TOI · TES COMPTES</text>'+
 '<rect class="lane p" x="2" y="190" width="896" height="166" rx="10"/><text class="ll" x="16" y="214">TENU PAR PONO</text>';
 var by={};d.steps.forEach(function(s){by[s.id]=s});
 var order=["ai","sandbox","code","rule","hosting"];
 for(var i=0;i<order.length-1;i++){var a=POS[order[i]],b=POS[order[i+1]];
  var x1=X(a[0])+W/2,y1=a[1]==="t"?Y("t")+H:Y("b"),x2=X(b[0])+W/2,y2=b[1]==="t"?Y("t")+H:Y("b");
  g+='<path class="e" d="M'+x1+' '+y1+' C'+x1+' '+(y1+(a[1]==="t"?50:-50))+' '+x2+' '+(y2+(b[1]==="t"?50:-50))+' '+x2+' '+y2+'"/>'}
 g+='<path class="e" d="M'+(X(4)+W)+' '+(Y("t")+H/2)+' L'+X(5)+' '+(Y("t")+H/2)+'"/>';
 d.steps.forEach(function(s){var p=POS[s.id];if(!p)return;var x=X(p[0]),y=Y(p[1]);
  g+='<g class="'+esc(s.tone)+'" transform="translate('+x+' '+y+')"><rect class="box" width="'+W+'" height="'+H+'" rx="8"/>'+
  '<circle class="d" cx="'+(W-14)+'" cy="18" r="4.5"/><text class="t" x="12" y="24">'+esc(L[s.id])+'</text>'+
  '<text class="s" x="12" y="46">'+esc((s.service||"").slice(0,20))+'</text>';
  line(s).slice(0,2).forEach(function(t,k){g+='<text class="f" x="12" y="'+(66+k*16)+'">'+esc(t)+'</text>'});g+='</g>'});
 document.getElementById("svg").innerHTML=g}
// MCP Apps: the host sends the tool's result after the handshake.
var id=0;function send(m,p){window.parent.postMessage({jsonrpc:"2.0",id:++id,method:m,params:p},"*")}
window.addEventListener("message",function(e){var m=e.data||{};
 if(m.method==="ui/notifications/tool-result"&&m.params)render(m.params.structuredContent);
 if(m.id===1&&m.result)window.parent.postMessage({jsonrpc:"2.0",method:"ui/notifications/initialized",params:{}},"*")});
send("ui/initialize",{appInfo:{name:"pono",version:"1"},appCapabilities:{},protocolVersion:"2025-11-21"});
// ChatGPT: the result is on window.openai.
if(window.openai&&window.openai.toolOutput)render(window.openai.toolOutput);
window.addEventListener("openai:set_globals",function(){if(window.openai)render(window.openai.toolOutput)});
</script></body></html>`;

/** ChatGPT's own resource type for a tool's view (Apps SDK), beside the MCP Apps one. */
export const SKYBRIDGE_MIME = 'text/html+skybridge';
export const PATH_VIEW_URI_OPENAI = 'ui://pono/project-path.skybridge.html';
export const SITE_VIEW_URI = 'ui://pono/site.html';
export const SITE_VIEW_URI_OPENAI = 'ui://pono/site.skybridge.html';

/**
 * The site itself inside the chat (038): the desktop and mobile captures Pono's browser took on
 * the sandbox, and what a person notices first. Images come in the tool's result, nothing loads.
 */
export const SITE_VIEW_HTML = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pono</title>
<style>
:root{--bg:#f8f6f2;--paper:#fff;--ink:#15171a;--soft:#3c4248;--mute:#6b7279;--line:#cfcac0;--ok:#1d6b45;--warn:#8a5a0e;
font-family:"Inter Tight",system-ui,sans-serif}
@media (prefers-color-scheme:dark){:root{--bg:#131416;--paper:#1b1c1f;--ink:#ecebe7;--soft:#c2c2bf;--mute:#9a9da2;--line:#3a3d42;--ok:#5fb183;--warn:#d9a645}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);padding:12px}
h1{font-size:16px;margin:0 0 10px}.shots{display:grid;grid-template-columns:3fr 1fr;gap:12px;align-items:start}
figure{margin:0;background:var(--paper);border:1px solid var(--line);border-radius:8px;overflow:hidden}
figure img{display:block;width:100%;height:auto}figcaption{font-size:12px;color:var(--mute);padding:6px 10px}
ul{margin:12px 0 0;padding:0;list-style:none;display:grid;gap:6px}li{font-size:13px;color:var(--soft);padding-left:16px;position:relative}
li::before{content:"";position:absolute;left:0;top:6px;width:7px;height:7px;border-radius:50%;background:var(--warn)}
.ok::before{background:var(--ok)}@media (max-width:520px){.shots{grid-template-columns:1fr}}
</style></head><body>
<h1 id="title">Pono</h1><div class="shots" id="shots"></div><ul id="findings"></ul>
<script>
var LABEL={desktop:"Ordinateur",mobile:"Téléphone"};
function render(d){if(!d||!d.shots)return;
 document.getElementById("title").textContent=d.project||"Pono";
 var s=document.getElementById("shots");s.innerHTML="";
 d.shots.forEach(function(x){var f=document.createElement("figure");var i=document.createElement("img");
  i.src="data:image/jpeg;base64,"+x.image;i.alt=(LABEL[x.device]||x.device);f.appendChild(i);
  var c=document.createElement("figcaption");c.textContent=(LABEL[x.device]||x.device)+(x.status?" · "+x.status:"");f.appendChild(c);s.appendChild(f)});
 var u=document.getElementById("findings");u.innerHTML="";
 if(!d.findings||!d.findings.length){var li=document.createElement("li");li.className="ok";li.textContent="Aucune remarque mécanique.";u.appendChild(li)}
 else d.findings.forEach(function(f){var li=document.createElement("li");li.textContent=f.what;u.appendChild(li)})}
var id=0;function send(m,p){window.parent.postMessage({jsonrpc:"2.0",id:++id,method:m,params:p},"*")}
window.addEventListener("message",function(e){var m=e.data||{};
 if(m.method==="ui/notifications/tool-result"&&m.params)render(m.params.structuredContent);
 if(m.id===1&&m.result)window.parent.postMessage({jsonrpc:"2.0",method:"ui/notifications/initialized",params:{}},"*")});
send("ui/initialize",{appInfo:{name:"pono",version:"1"},appCapabilities:{},protocolVersion:"2025-11-21"});
if(window.openai&&window.openai.toolOutput)render(window.openai.toolOutput);
window.addEventListener("openai:set_globals",function(){if(window.openai)render(window.openai.toolOutput)});
</script></body></html>`;
