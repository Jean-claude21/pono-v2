/**
 * The project's plan inside the chat (036, 110, MCP Apps): the same blocks and named links as the
 * console's plan, drawn from the tool's structured result. Hosts that show apps (MCP Apps, ChatGPT) render it in a sandboxed
 * frame; others read the same facts as text. Self-contained: no network, no script from elsewhere.
 */
export const PATH_VIEW_URI = 'ui://pono/project-path.html';
export const APP_MIME = 'text/html;profile=mcp-app';

export const PATH_VIEW_HTML = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pono</title>
<style>
:root{--bg:#f2f2ef;--paper:#fff;--paper2:#f7f7f5;--ink:#121211;--soft:#3d3d39;--mute:#5b5b56;--line:#e1e1dc;--strong:#c9c9c3;
--ok:#12813d;--accent:#c2410c;--soft-accent:#fdeee6;--bad:#cf1a1f;--idle:#7a7a74;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
@media (prefers-color-scheme:dark){:root{--bg:#0b0b0a;--paper:#151513;--paper2:#1b1b19;--ink:#f2f2ef;--soft:#c9c9c3;--mute:#a5a59e;
--line:#2a2a27;--strong:#3d3d39;--ok:#3fbf6c;--accent:#ff6a26;--soft-accent:#2a1a12;--bad:#ff5a5f;--idle:#7a7a74}}
*{box-sizing:border-box;border-radius:0}body{margin:0;background:var(--bg);color:var(--ink);padding:12px}
h1{font-size:15px;margin:0 0 6px}
.next{display:flex;gap:8px;align-items:center;padding:8px 12px;margin:0 0 10px;background:var(--paper2);font-size:13px;border:1px solid var(--line)}
.next.warn{background:var(--soft-accent);border-color:transparent}.next b{font-weight:500;color:var(--soft)}
.wrap{overflow-x:auto;background:var(--bg);background-image:radial-gradient(var(--strong) 1px,transparent 1px);background-size:16px 16px;border:1px solid var(--line)}
svg{display:block;width:100%;min-width:760px;height:auto}
.box{fill:var(--paper);stroke:var(--strong)}.ghost .box{fill:var(--paper2);stroke-dasharray:5 4}
.sep{stroke:var(--line)}.n{font-size:13.5px;font-weight:600;fill:var(--ink)}.k{font-family:ui-monospace,monospace;font-size:10.5px;fill:var(--mute)}
.l{font-size:12px;fill:var(--soft)}.dot{fill:var(--idle)}.healthy .dot{fill:var(--ok)}.warning .dot,.active .dot{fill:var(--accent)}.failing .dot{fill:var(--bad)}
.e{fill:none;stroke:var(--soft);stroke-width:1.5;stroke-dasharray:5 5}.hot .e{stroke:var(--accent)}.off .e{stroke:var(--strong);stroke-dasharray:2 5}
.p{fill:var(--paper);stroke:var(--soft);stroke-width:1.5}.hot .p{fill:var(--accent);stroke:var(--accent)}.off .p{stroke:var(--strong)}
.lt{font-family:ui-monospace,monospace;font-size:10.5px;fill:var(--soft);paint-order:stroke;stroke:var(--bg);stroke-width:5px}
.hot .lt{fill:var(--accent)}.off .lt{fill:var(--mute)}
.road{display:grid;border:1px solid var(--line);background:var(--paper);margin:0 0 10px}.road>div{padding:8px 10px;display:grid;gap:4px;min-width:0}
.road>div+div{border-left:1px solid var(--line)}.road .now{background:var(--paper2)}.road small{color:var(--mute);font-size:11.5px}
.road strong{font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cells{display:flex;gap:3px}.cells i{flex:1;height:5px;background:var(--line)}
.cells i.d{background:var(--ok)}.cells i.r{background:var(--accent)}
</style></head><body>
<h1 id="title">Pono</h1><div class="road" id="road" hidden></div><p class="next" id="next"></p>
<div class="wrap"><svg id="svg" viewBox="0 0 1080 420" role="img" aria-label="Plan du projet"></svg></div>
<script>
var V={release_waiting:"Une mise en ligne attend ta validation.",production_down:"La production ne répond pas.",
release_not_live:"La dernière mise en ligne n'a pas été construite.",not_online:"Pas encore en ligne.",
not_checked:"La production n'a pas encore répondu.",all_good:"Tout va bien : chaque étape répond."};
var USE={tasks:"Tâches",errors:"Erreurs",mail:"Mails",payments:"Paiements",visits:"Visites",marketing:"Marketing"};
var MODE={ask:"Demander",auto:"Automatique",bypass:"Direct"};
var AG={"claude-code":"Claude Code",codex:"Codex"};
var BW=186,BH=66,C=[20,300,580,860],R=[24,184,344];
function esc(s){return String(s==null?"":s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}
function cut(s,n){s=String(s||"");return s.length>n?s.slice(0,n-1)+"…":s}
function render(d){if(!d||!d.steps)return;
 document.getElementById("title").textContent=d.project||"Pono";
 var rd=document.getElementById("road"),bd=d.build;
 if(bd&&bd.phases&&bd.phases.length){var ST={done:"terminée",running:"en cours",planned:"prévue"};
  rd.style.gridTemplateColumns="repeat("+bd.phases.length+",1fr)";rd.hidden=false;
  rd.innerHTML=bd.phases.map(function(p,i){var c="";for(var k=0;k<p.tasks;k++)c+='<i class="'+(k<p.done?"d":"")+'"></i>';
   return '<div class="'+(p.id===bd.current?"now":"")+'"><small>Phase '+(i+1)+" sur "+bd.phases.length+" · "+esc(ST[p.state]||"")+'</small><strong>'+esc(p.title)+'</strong><div class="cells">'+c+"</div></div>"}).join("")}
 var nx=document.getElementById("next");nx.className="next"+(d.verdict==="all_good"?"":" warn");
 nx.innerHTML="<b>Prochaine étape :</b> "+esc(V[d.verdict]||"");
 var by={};d.steps.forEach(function(s){by[s.id]=s});
 var B=[],L=[],ag=(d.codingAgents||[])[0],rule=by.rule,host=by.hosting,wait=rule&&rule.state==="waiting",num=rule&&rule.facts?rule.facts.number:null;
 B.push({id:"agent",x:C[0],y:R[0],n:ag?(AG[ag.agent]||ag.agent):"Agent de code",k:"Agent",t:ag?"healthy":"idle",l:ag?"connecté · ton abonnement":"aucun agent connecté",g:!ag});
 if(by.sandbox)B.push({id:"sandbox",x:C[1],y:R[0],n:"Sandbox",k:"Dev",t:by.sandbox.tone,l:by.sandbox.state==="none"?"pas de sandbox":by.sandbox.state});
 if(by.code)B.push({id:"code",x:C[2],y:R[0],n:String(by.code.service||"").split("/").pop()||"Ton code",k:"Code",t:by.code.tone,l:"branche "+((by.code.facts||{}).branch||"dev")});
 if(rule)B.push({id:"rule",x:C[3],y:R[0],n:"La règle",k:MODE[(rule.facts||{}).mode]||"",t:rule.tone,l:num?"#"+num+" · "+(wait?"à valider":rule.state):"aucune mise en ligne"});
 if(by.ai)B.push({id:"ai",x:C[0],y:R[1],n:"Ton IA",k:"Chat",t:by.ai.tone,l:by.ai.state==="none"?"aucune IA reliée":"reliée",g:by.ai.state==="none"});
 if(by.database)B.push({id:"database",x:C[1],y:R[1],n:by.database.service||"Base",k:"Base",t:by.database.tone,l:by.database.state==="none"?"aucune base":by.database.state,g:by.database.state==="none"});
 if(host){var u=(host.facts||{}).url;B.push({id:"hosting",x:C[3],y:R[1],n:host.service||"Hébergeur",k:"En ligne",t:host.tone,l:u?String(u).replace(/^https?:\\/\\//,""):"pas encore en ligne",g:!host.service})}
 var lp=d.loops||{count:0,open:0};
 B.push({id:"loops",x:C[3],y:R[2],n:"Boucles",k:String(lp.count),t:lp.open>0?"warning":"healthy",l:lp.count+" boucles · "+lp.open+" signaux ouverts"});
 var feed=[],stand=[];(d.tools||[]).forEach(function(t){((t.feeds||[]).length?feed:stand).push(t)});
 var ry=function(r){return 24+160*r},sp=[[C[2],ry(2)],[C[1],ry(2)],[C[0],ry(2)],[C[2],ry(1)]];
 for(var r=3;sp.length<feed.length+stand.length;r++)sp.push([C[2],ry(r)],[C[1],ry(r)],[C[0],ry(r)]);
 feed.concat(stand).forEach(function(t,i){var f=(t.feeds||[]).length>0;B.push({id:"t"+i,x:sp[i][0],y:sp[i][1],n:t.provider||t.usage,k:USE[t.usage]||t.label||t.usage,t:t.linked?"healthy":"idle",l:t.linked?"relié":"pas relié",g:!t.linked});
  if(f)L.push(["t"+i,"r","loops","l",t.linked?"nourrit":"pas relié",t.linked?"go":"off"])});
 L.push(["agent","r","sandbox","l",ag?"code dans":"pas relié",ag?"go":"off"],["sandbox","r","code","l","pousse","go"],
  ["code","r","rule","l",wait&&num?"propose v"+num:"propose",wait?"hot":"go"],["rule","b","hosting","t","met en ligne",host&&host.service?"go":"off"],
  ["agent","b","ai","t","confie des tâches",by.ai&&by.ai.state!=="none"?"go":"off"],["hosting","b","loops","t","lu chaque heure","go"]);
 var I={};B.forEach(function(b){I[b.id]=b});
 function port(b,s){return s==="r"?[b.x+BW,b.y+BH/2]:s==="l"?[b.x,b.y+BH/2]:s==="b"?[b.x+BW/2,b.y+BH]:[b.x+BW/2,b.y]}
 var g="";L.forEach(function(k){var a=I[k[0]],b=I[k[2]];if(!a||!b)return;var p1=port(a,k[1]),p2=port(b,k[3]),v=k[1]==="b";
  var dd=v?"M"+p1[0]+","+p1[1]+" C"+p1[0]+","+(p1[1]+p2[1])/2+" "+p2[0]+","+(p1[1]+p2[1])/2+" "+p2[0]+","+p2[1]
   :"M"+p1[0]+","+p1[1]+" C"+(p1[0]+p2[0])/2+","+p1[1]+" "+(p1[0]+p2[0])/2+","+p2[1]+" "+p2[0]+","+p2[1];
  g+='<g class="'+k[5]+'"><path class="e" d="'+dd+'"/><rect class="p" x="'+(p1[0]-3.5)+'" y="'+(p1[1]-3.5)+'" width="7" height="7"/><rect class="p" x="'+(p2[0]-3.5)+'" y="'+(p2[1]-3.5)+'" width="7" height="7"/>'+
  '<text class="lt" x="'+(v?p1[0]+10:(p1[0]+p2[0])/2)+'" y="'+(v?(p1[1]+p2[1])/2+4:p1[1]-9)+'" text-anchor="'+(v?"start":"middle")+'">'+esc(k[4])+'</text></g>'});
 B.forEach(function(b){g+='<g class="'+esc(b.t)+(b.g?" ghost":"")+'" transform="translate('+b.x+' '+b.y+')"><rect class="box" width="'+BW+'" height="'+BH+'"/>'+
  '<line class="sep" x1="0" y1="34" x2="'+BW+'" y2="34"/><text class="n" x="10" y="23">'+esc(cut(b.n,16))+'</text>'+
  '<text class="k" x="'+(BW-10)+'" y="22" text-anchor="end">'+esc(cut(b.k,12))+'</text>'+
  '<rect class="dot" x="10" y="46" width="8" height="8"/><text class="l" x="26" y="54">'+esc(cut(b.l,24))+'</text></g>'});
 var sv=document.getElementById("svg");sv.setAttribute("viewBox","0 0 1080 "+(Math.max.apply(null,B.map(function(b){return b.y+BH}))+30));sv.innerHTML=g}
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
