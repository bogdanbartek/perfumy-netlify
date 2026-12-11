'use strict';
(function(){
const $=s=>document.querySelector(s);
const zl=n=>(Math.round(n*100)/100).toLocaleString('pl-PL',{minimumFractionDigits:0,maximumFractionDigits:2})+' zł';
const num=v=>{if(v===''||v==null)return null;const n=parseFloat(String(v).replace(',','.'));return isFinite(n)?n:null};
const newId=()=>{const a=new Uint8Array(9);crypto.getRandomValues(a);return [...a].map(b=>b.toString(16).padStart(2,'0')).join('')};
const ID_RE=/^[a-z0-9]{8,40}$/;
const COLORS=['#A86D12','#4F5FB0','#23805F','#B4463A','#7A4FA8','#2B7FA6','#9A7A12','#B04F86','#5E7A2E','#6B6579'];
const TYPES={flakon:'Flakon',tester:'Tester',sospiro:'Sospiro'};
const GONE={D:'Damskie',M:'Męskie',U:'Unisex',Z:'Zestaw'};
const LS_KEY='perfumy-admin-key',LS_TAB='perfumy-admin-zakladka';
const lsGet=k=>{try{return localStorage.getItem(k)}catch(e){return null}};
const lsSet=(k,v)=>{try{v==null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch(e){}};

/* ---------- stan ---------- */
const DEF_SETTINGS={rates:{flakon:'85',tester:'70',sospiro:'60'},warehouse:'',delivery:'Za pobraniem InPost Paczkomat',locker:'',name:'',phone:'',email:'',street:'',city:'',wf:'',wt:'58',ws:'40',ship:'',partners:['Bodzio','Adi'],lastW:0,dlv:false};
let S={people:[],settings:structuredClone(DEF_SETTINGS)};
let C={warehouse:'',items:[],nw:[]};
let CAT=[],CATMAP=new Map(),CATMK=new Map();
let TG={token:false,chat:false};
let KEY=lsGet(LS_KEY);
const ui={sel:null,q:'',b:'all',g:'all',t:'all',nw:false,wf:'all',limit:120,tab:location.hash==='#katalog'?'cat':location.hash==='#zamowienia'?'orders':lsGet(LS_TAB)==='cat'?'cat':'orders',fresh:new Set(),known:new Map(),loaded:false};

// C.nw = klucze perfum, których nie było w poprzednim katalogu (zaznaczane na zielono do następnej aktualizacji)
function buildCat(){const nw=new Set(C.nw||[]);
  CAT=C.items.map(r=>{const it=expandRow(r);Object.assign(it,splitName(it.name));it.key=(it.name+' '+it.fq).toUpperCase().replace(/[’‘`]/g,"'");it.nw=nw.has(matchKey(it.id));return it});
  CATMAP=new Map(CAT.map(i=>[i.id,i]));CATMK=new Map(CAT.map(i=>[matchKey(i.id),i]));}
const catOf=l=>CATMAP.get(l.id)||CATMK.get(matchKey(String(l.id||'')));
const catDesc=it=>TYPES[it.k]+(it.s?` +${it.s} zł`:'');
// 'gone' = nie ma w katalogu, 'diff' = w katalogu jest inny rodzaj (np. już nie Sospiro) albo inna dopłata
const lstat=l=>{const it=catOf(l);return !it?'gone':it.k!==l.k||it.s!==l.s?'diff':'ok'};
function problems(){const r={gone:[],diff:[]};S.people.forEach(p=>p.items.forEach(l=>{const s=lstat(l);if(s!=='ok')r[s].push({p,l})}));return r}
// podepnij pozycje z zamówień pod nowe nazwy tych samych perfum (żeby wiadomość do hurtowni miała aktualny zapis)
function relink(){let n=0;
  S.people.forEach(p=>{let ch=0;p.items.forEach(l=>{if(CATMAP.has(l.id))return;const it=catOf(l);if(it){l.id=it.id;l.n=it.name;l.raw=it.raw;n++;ch++}});
    if(!ch)return;
    p.items=p.items.reduce((a,l)=>{const d=a.find(x=>x.id===l.id);if(d){d.q+=l.q;d.m+=l.m}else a.push(l);return a},[]);
    saveOrder(p);if(p.hasMeta||p.items.some(l=>l.o!=null||l.m))saveMeta(p)});
  return n}

const person=id=>S.people.find(p=>p.id===id);
const unit=(p,l)=>l.o!=null?l.o:(num(p.r[l.k])||0)+l.s;
// l.m = ile sztuk nie przyszło w dostawie; kwota osoby liczy tylko to, co faktycznie przyszło
const arrived=l=>l.q-l.m;
const pQty=p=>p.items.reduce((a,l)=>a+l.q,0);
const pMiss=p=>p.items.reduce((a,l)=>a+l.m,0);
const pTot=p=>p.items.reduce((a,l)=>a+unit(p,l)*arrived(l),0);
const pOrd=p=>p.items.reduce((a,l)=>a+unit(p,l)*l.q,0);
// koszt w hurtowni: cena hurtowni dla typu + dopłata z katalogu, za to, co przyszło; null, gdy brakuje ceny hurtowni dla któregoś typu
const WKEY={flakon:'wf',tester:'wt',sospiro:'ws'};
const wUnit=l=>{const w=num(S.settings[WKEY[l.k]]);return w==null?null:w+l.s};
const pCost=p=>p.items.reduce((a,l)=>{const c=wUnit(l);return a==null||c==null?null:a+c*arrived(l)},0);
function profitText(p){if(!p.items.length)return'';const c=pCost(p);
  return c==null?'Zysk: uzupełnij ceny hurtowni po lewej.':`Hurtownia ${zl(c)}, zysk <b class="${pTot(p)-c<0?'neg':'pos'}">${zl(pTot(p)-c)}</b>`}
const partners=()=>S.settings.partners;
const pGroups=()=>{const g=partners().map((n,i)=>({n,ps:S.people.filter(p=>p.w===i)}));const o=S.people.filter(p=>!(p.w in partners()));if(o.length)g.push({n:'Bez wspólnika',ps:o});return g};
const wName=w=>partners()[w]??'Bez wspólnika';
const wOpts=sel=>partners().map((n,i)=>`<option value="${i}"${i===sel?' selected':''}>${esc(n)}</option>`).join('');
// zamówienie ze strony bez przypisanego wspólnika: wspólnik z linku (?od=Imię), inaczej pierwszy
const refW=ref=>{const i=ref?partners().findIndex(n=>n.toLowerCase()===String(ref).toLowerCase()):-1;return i<0?0:i};
const niceName=l=>{const it=catOf(l)||splitName(l.n);return [it.br,it.mo,it.vol,it.conc].filter(Boolean).join(' ')+(l.k==='tester'?' (tester)':'')};
// p.pa = kwota z chwili oznaczenia "zapłacone"; jeśli potem dojdą perfumy, wychodzi dopłata, a jak czegoś nie przyślą - zwrot
const paidAmt=p=>p.paid?p.pa:0;
const owe=p=>Math.round((pTot(p)-paidAmt(p))*100)/100;
const settled=p=>p.paid&&owe(p)===0;
const payLabel=p=>!p.paid?'niezapłacone':owe(p)>0?'dopłata '+zl(owe(p)):owe(p)<0?'do zwrotu '+zl(-owe(p)):'zapłacone';
const paidBtnHtml=p=>'<span class="box"></span>'+(!p.paid?'Nie zapłacił(a)':owe(p)>0?'Brakuje '+zl(owe(p)):owe(p)<0?'Do zwrotu '+zl(-owe(p)):'Zapłacił(a)');
const plural=n=>n+(n===1?' osoba':n%10>=2&&n%10<=4&&(n%100<10||n%100>=20)?' osoby':' osób');

function personFrom(o,meta,idx){
  const m=meta||{};const ov=m.o||{},mi=m.m||{};
  const r={};for(const k of Object.keys(TYPES))r[k]=(m.r&&m.r[k]!=null&&m.r[k]!=='')?m.r[k]:S.settings.rates[k];
  const items=(o.items||[]).map(l=>{const q=Math.max(1,+l.q||1);return {id:l.id,n:l.n,raw:l.raw||l.n,k:l.k||'flakon',s:+l.s||0,q,m:Math.min(q,Math.max(0,+mi[l.id]||0)),o:ov[l.id]!=null?+ov[l.id]:null}});
  const p={id:o.id,name:o.nick,w:m.w!=null?+m.w:refW(o.ref),paid:!!m.paid,pa:m.pa!=null?+m.pa:null,c:m.c!=null?m.c:idx,r,hasMeta:!!meta,
    source:o.source,ref:o.ref||'',createdAt:o.createdAt,updatedAt:o.updatedAt,items};
  if(p.paid&&p.pa==null)p.pa=pTot(p);
  return p;
}
const fromServer=state=>state.orders.map((o,idx)=>personFrom(o,o.meta,idx));

/* ---------- komunikacja z serwerem ---------- */
function setSync(kind,text){const el=$('#sync');el.classList.toggle('on',kind==='ok');el.classList.toggle('err',kind==='err');el.querySelector('span').textContent=text}
async function api(path,opts={}){
  const res=await fetch(path,{...opts,headers:{'content-type':'application/json','x-admin-key':KEY||'',...(opts.headers||{})}});
  let data=null;try{data=await res.json()}catch(e){}
  if(res.status===401){showLogin('Złe hasło albo zostało zmienione. Zaloguj się ponownie.');throw Object.assign(new Error('unauthorized'),{status:401})}
  if(!res.ok)throw Object.assign(new Error((data&&data.error)||'http_'+res.status),{status:res.status,data});
  return data;
}
const pend=new Map();
function queue(key,fn,delay=600){
  const p=pend.get(key)||{};p.fn=fn;clearTimeout(p.timer);p.timer=setTimeout(()=>run(key),delay);pend.set(key,p);setSync('','Zapisywanie…');
}
async function run(key){
  const p=pend.get(key);if(!p)return;
  if(p.running){p.again=true;return}
  const fn=p.fn;p.fn=null;p.running=true;
  try{await fn()}
  catch(e){if(e.status!==401){setSync('err','Nie zapisano zmian. Sprawdź internet.');p.fn=p.fn||fn;p.running=false;p.timer=setTimeout(()=>run(key),4000);return}}
  p.running=false;
  if(p.fn||p.again){p.again=false;return run(key)}
  pend.delete(key);if(!pend.size)setSync('ok','Wszystko zapisane');
}
function dropPending(id){for(const k of ['o:'+id,'m:'+id]){const p=pend.get(k);if(p)clearTimeout(p.timer);pend.delete(k)}}
function saveOrder(p){queue('o:'+p.id,()=>api('/api/admin/order',{method:'PUT',body:JSON.stringify({id:p.id,nick:p.name,items:p.items.map(({o,m,...l})=>l)})}))}
function saveMeta(p){p.hasMeta=true;queue('m:'+p.id,()=>api('/api/admin/meta',{method:'PUT',body:JSON.stringify({id:p.id,meta:{r:p.r,paid:p.paid,pa:p.paid?p.pa:null,c:p.c,w:p.w,
  o:Object.fromEntries(p.items.filter(l=>l.o!=null).map(l=>[l.id,l.o])),m:Object.fromEntries(p.items.filter(l=>l.m).map(l=>[l.id,l.m]))}})}))}
function saveSettings(){queue('s',()=>api('/api/admin/settings',{method:'PUT',body:JSON.stringify(S.settings)}),800)}
window.addEventListener('beforeunload',e=>{if(pend.size){e.preventDefault();e.returnValue=''}});

async function load(first){
  const st=await api('/api/admin/state');
  if(first){const ss=st.settings||{};S.settings=Object.assign(structuredClone(DEF_SETTINGS),ss);S.settings.rates=Object.assign({},DEF_SETTINGS.rates,ss.rates||{});
    if(!Array.isArray(S.settings.partners)||!S.settings.partners.length)S.settings.partners=DEF_SETTINGS.partners.slice();
    C=st.catalog;buildCat()}
  TG=st.telegram||TG;
  const people=fromServer(st);
  if(!first){
    for(const o of people){
      const prev=ui.known.get(o.id);
      if(!prev){if(o.source==='web'){ui.fresh.add(o.id);toast(`Nowe zamówienie: ${o.name}`)}}
      else if(prev!==o.updatedAt&&o.source==='web'&&o.id!==ui.sel){ui.fresh.add(o.id);toast(`${o.name} zmienił(a) zamówienie`)}
    }
  }
  ui.known=new Map(people.map(o=>[o.id,o.updatedAt]));
  S.people=people;
  if(first)relink();
  if(ui.sel&&!person(ui.sel))ui.sel=null;
  if(!ui.sel&&first)ui.sel=S.people[0]?.id||null;
  renderAll();if(!pend.size)setSync('ok','Wszystko zapisane');
}
const anyDialog=()=>[...document.querySelectorAll('dialog')].some(d=>d.open);
async function poll(){
  if(!ui.loaded||document.hidden||pend.size||anyDialog())return;
  const a=document.activeElement;
  if(a&&(a.closest('#personPanel')||a.closest('.defaults'))&&a.matches('input,textarea,select'))return;
  try{await load(false)}catch(e){if(e.status!==401)setSync('err','Brak połączenia, spróbuję za chwilę')}
}
setInterval(poll,15000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll()});

/* ---------- logowanie ---------- */
function showLogin(msg){$('#login').hidden=false;if(msg)$('#loginHint').textContent=msg;$('#pass').value='';setTimeout(()=>$('#pass').focus(),0)}
$('#loginForm').addEventListener('submit',async e=>{
  e.preventDefault();KEY=$('#pass').value;
  try{await api('/api/admin/check',{method:'POST'});lsSet(LS_KEY,KEY);$('#login').hidden=true;await start()}
  catch(err){if(err.message==='admin_password_not_set')$('#loginHint').textContent='Na Netlify nie ustawiono jeszcze zmiennej ADMIN_PASSWORD. Instrukcja jest w README.';
    else if(err.status!==401)$('#loginHint').textContent='Brak połączenia z serwerem. Spróbuj za chwilę.'}
});
$('#logout').addEventListener('click',()=>{KEY=null;lsSet(LS_KEY,null);ui.loaded=false;showLogin('Wylogowano.')});

/* ---------- akcje ---------- */
const nextColor=()=>S.people.reduce((m,x)=>Math.max(m,(x.c||0)+1),0);
function addPerson(name,w){
  const p={id:newId(),name,w,paid:false,pa:null,c:nextColor(),r:Object.assign({},S.settings.rates),items:[],source:'admin',createdAt:new Date().toISOString()};
  S.people.push(p);ui.known.set(p.id,null);ui.sel=p.id;saveOrder(p);saveMeta(p);renderAll();
}
function addItem(it){const p=person(ui.sel);if(!p)return;const l=p.items.find(x=>x.id===it.id);if(l)l.q++;else p.items.push({id:it.id,n:it.name,raw:it.raw,k:it.k,s:it.s,q:1,m:0,o:null});saveOrder(p);renderAll();}
// własne okno potwierdzenia; wynik: true = tak, false = drugi przycisk, null = zamknięte Esc (gdy podano własny drugi przycisk)
function ask(msg,yes='Tak',no){const d=$('#askDlg'),y=$('#askYes'),n=$('#askNo');$('#askText').textContent=msg;y.textContent=yes;n.textContent=no||'Anuluj';d.showModal();y.focus();
  return new Promise(res=>{const done=v=>{d.close();res(v)};y.onclick=()=>done(true);n.onclick=()=>done(false);d.oncancel=e=>{e.preventDefault();done(no?null:false)}})}
// gdy część nie przyszła, pytamy, za ile osoba zapłaciła: za całe zamówienie (wtedy wychodzi zwrot) czy tylko za to, co przyszło
async function togglePaid(p){if(settled(p)){p.paid=false;p.pa=null;saveMeta(p);renderAll();return}
  let amt=pTot(p);
  if(!p.paid&&pMiss(p)){const r=await ask(`${p.name}: część perfum nie przyszła.\n\nIle zapłacił(a)?\nZa całe zamówienie: ${zl(pOrd(p))} (wtedy do zwrotu ${zl(pOrd(p)-pTot(p))})\nTylko za to, co przyszło: ${zl(pTot(p))}`,'Za całe zamówienie','Za to, co przyszło');
    if(r==null)return;if(r)amt=pOrd(p);}
  p.paid=true;p.pa=Math.round(amt*100)/100;saveMeta(p);renderAll();}
let toastT;function toast(m,ms=3800){const t=$('#toast');t.textContent=m;t.classList.add('show');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('show'),ms)}
function when(iso){if(!iso)return'';const d=new Date(iso),now=new Date();const hm=d.toLocaleTimeString('pl-PL',{hour:'2-digit',minute:'2-digit'});
  if(d.toDateString()===now.toDateString())return 'dziś '+hm;const y=new Date(now);y.setDate(now.getDate()-1);if(d.toDateString()===y.toDateString())return 'wczoraj '+hm;
  return d.toLocaleDateString('pl-PL',{day:'numeric',month:'short'})+' '+hm}

/* ---------- widok ---------- */
function renderTally(){
  const tot=S.people.reduce((a,p)=>a+pTot(p),0),qty=S.people.reduce((a,p)=>a+pQty(p),0),miss=S.people.reduce((a,p)=>a+pMiss(p),0);
  const paid=S.people.reduce((a,p)=>a+Math.min(paidAmt(p),pTot(p)),0);
  const due=S.people.reduce((a,p)=>a+Math.max(0,owe(p)),0),back=S.people.reduce((a,p)=>a+Math.max(0,-owe(p)),0);
  const withSum=S.people.filter(p=>pTot(p)>0);
  const costs=S.people.map(pCost);const cost=costs.every(c=>c!=null)?costs.reduce((a,c)=>a+c,0):null;
  const ship=num(S.settings.ship)||0;const profit=cost==null?null:tot-cost-ship;
  $('#tally').innerHTML=`<div class="tally-nums">
    <div class="big">${esc(zl(tot).replace(' zł',''))}<small>zł razem</small></div>
    <div class="stat"><b>${qty}</b>szt. w zamówieniu</div>
    ${miss?`<div class="stat unpaid"><b>${miss} szt.</b>nie przyszło</div>`:''}
    <div class="stat paid"><b>${zl(paid)}</b>zapłacone</div>
    <div class="stat unpaid"><b>${zl(due)}</b>do odebrania</div>
    ${back?`<div class="stat unpaid"><b>${zl(back)}</b>do zwrotu (nadpłaty)</div>`:''}
    ${qty?`<div class="stat"><b>${cost==null?'?':zl(cost+ship)}</b>koszt hurtowni${ship?' z wysyłką':''}</div>
    <div class="stat profit${profit!=null&&profit<0?' neg':''}"><b>${profit==null?'?':zl(profit)}</b>${profit==null?'zysk: uzupełnij ceny hurtowni':'zysk'}</div>`:''}</div>
    ${withSum.length?`<div class="bar" role="img" aria-label="Udział osób w kwocie">${withSum.map(p=>`<span class="${owe(p)>0?'unp':''}" style="flex-grow:${pTot(p)};background-color:${COLORS[p.c%COLORS.length]}" title="${esc(p.name)}: ${zl(pTot(p))} (${payLabel(p)})"></span>`).join('')}</div>
    <div class="legend">${withSum.map(p=>`<span><i style="background:${COLORS[p.c%COLORS.length]}"></i>${esc(p.name)} ${zl(pTot(p))}</span>`).join('')}<span>paski w kreskę = jeszcze nie zapłacili</span></div>`:''}
    ${renderEarn()}`;
}
// zarobek wspólników: ceny hurtowni vs. kwota od osób, osobno dla każdego wspólnika
function renderEarn(){const ps=S.people.filter(p=>p.items.length);if(!ps.length)return'';
  if(ps.some(p=>pCost(p)==null))return `<p class="hint earn-hint">Żeby zobaczyć zarobek wspólników, wpisz ceny hurtowni za sztukę (w zakładce Zamówienia osób albo w oknie „Wiadomość do hurtowni”).</p>`;
  const rows=pGroups().filter(g=>g.ps.length).map(g=>{const c=g.ps.reduce((a,p)=>a+pCost(p),0),r=g.ps.reduce((a,p)=>a+pTot(p),0);return{n:g.n,c,r,e:r-c}});
  const T=rows.reduce((a,x)=>({c:a.c+x.c,r:a.r+x.r,e:a.e+x.e}),{c:0,r:0,e:0});
  const tr=(x,cls='')=>`<tr class="${cls}"><th>${esc(x.n)}</th><td>${zl(x.c)}</td><td>${zl(x.r)}</td><td class="${x.e<0?'neg':'pos'}">${zl(x.e)}</td></tr>`;
  return `<table class="earn"><thead><tr><th>Wspólnik</th><th>Ceny hurtowni</th><th>Z marżą (od osób)</th><th>Zarobek</th></tr></thead>
    <tbody>${rows.map(x=>tr(x)).join('')}${rows.length>1?tr(Object.assign({n:'Razem'},T),'sum'):''}</tbody></table>
    <p class="hint earn-hint">Za to, co przyszło. Bez kosztu wysyłki. Dopłaty z katalogu (+25 zł itd.) są w obu kolumnach, więc nie zmieniają zarobku.</p>`;}
function renderObar(){
  const chip=(k,lab,ps)=>`<button class="chip${String(ui.wf)===String(k)?' on':''}" data-wf="${k}">${esc(lab)} <span class="cnt">${ps.length} os. · ${zl(ps.reduce((a,p)=>a+pTot(p),0))}</span></button>`;
  $('#obar').innerHTML=`<div class="seg">${chip('all','Wszyscy',S.people)}${partners().map((n,i)=>chip(i,n,S.people.filter(p=>p.w===i))).join('')}</div>
    <div class="obar-r"><label class="sw"><input type="checkbox" id="dlvMode"${S.settings.dlv?' checked':''}> Po dostawie: zaznaczam braki</label><button class="btn" id="openDlv">Podsumowanie dostawy</button>
      <button class="btn" id="expP" title="Zapisz plik z osobami z tej listy, żeby wysłać go wspólnikowi albo wczytać w aplikacji na komputerze">Eksportuj ${ui.wf==='all'?'wszystkich':'osoby: '+esc(wName(ui.wf))}</button>
      <button class="btn" id="impP" title="Wczytaj plik z osobami od wspólnika albo z aplikacji na komputerze">Importuj osoby</button></div>`;}
function renderPeople(){
  const list=S.people.filter(p=>ui.wf==='all'||p.w===ui.wf);
  $('#pcount').textContent=list.length?plural(list.length):'';
  $('#people').innerHTML=list.length?list.map(p=>{const bad=p.items.filter(l=>lstat(l)!=='ok').length,miss=pMiss(p);return `<li class="person${p.id===ui.sel?' sel':''}${ui.fresh.has(p.id)?' fresh':''}" data-id="${p.id}" tabindex="0">
    <span class="dot" style="background:${COLORS[p.c%COLORS.length]}"></span>
    <span class="nm">${esc(p.name)}</span><span class="sum">${zl(pTot(p))}</span>
    <span class="meta">${pQty(p)} szt.${ui.wf==='all'?` · ${esc(wName(p.w))}`:''}${p.source==='admin'?', dodane ręcznie':p.updatedAt?', '+when(p.updatedAt):''}${miss?` <span class="wtxt">· ${miss} nie przyszło</span>`:''}${bad?` <span class="wtxt">· ${bad} do sprawdzenia</span>`:''}</span>
    <span style="text-align:right"><button class="pill ${settled(p)?'paid':'unpaid'}" data-paid="${p.id}" title="${settled(p)?'Kliknij, aby oznaczyć jako niezapłacone':'Kliknij, gdy zapłaci całość'}">${payLabel(p)}</button></span></li>`}).join('')
    :`<li class="empty" style="padding:18px 10px"><strong>${S.people.length?'Brak osób od '+esc(wName(ui.wf)):'Brak zamówień'}</strong>Wyślij znajomym link do strony albo dodaj osobę ręcznie.</li>`;
  $('#newW').innerHTML=wOpts(ui.wf==='all'?S.settings.lastW:ui.wf);
}
function rateInputs(rates,attr){return Object.keys(TYPES).map(k=>`<div class="rate"><label for="${attr}-${k}">${TYPES[k]}</label><div class="money"><input class="in${num(rates[k])==null?' bad':''}" title="Pusta stawka liczy się jako 0 zł" id="${attr}-${k}" ${attr}="${k}" inputmode="decimal" value="${esc(rates[k]??'')}"></div></div>`).join('')}
function renderDefaults(){$('#defRates').innerHTML=rateInputs(S.settings.rates,'data-def');
  const st=S.settings;
  $('#whRates').innerHTML=Object.keys(TYPES).map(k=>`<div class="rate"><label for="wh-${k}">${TYPES[k]}</label><div class="money"><input class="in" id="wh-${k}" data-wh="${WKEY[k]}" inputmode="decimal" value="${esc(st[WKEY[k]]??'')}"></div></div>`).join('')
    +`<div class="rate"><label for="wh-ship" title="Koszt wysyłki z hurtowni, odejmowany od zysku">Wysyłka</label><div class="money"><input class="in" id="wh-ship" data-wh="ship" inputmode="decimal" value="${esc(st.ship??'')}"></div></div>`;
  const pi=$('#partners');if(document.activeElement!==pi)pi.value=partners().join(', ');}
function renderPerson(){
  const el=$('#personPanel');const p=person(ui.sel);
  if(!p){el.innerHTML=`<div class="empty" style="padding:70px 24px"><strong>${S.people.length?'Wybierz osobę z listy':'Czekam na zamówienia'}</strong>Zamówienia ze strony pojawią się tu same. Możesz też dodać osobę ręcznie i w zakładce Lista perfum klikać perfumy.</div>`;return}
  const flag=l=>{const s=lstat(l);return s==='gone'?'<span class="b x">brak w aktualnym katalogu</span>':s==='diff'?`<button class="b x" data-sync title="Kliknij, aby przyjąć rodzaj i dopłatę z katalogu">w katalogu: ${catDesc(catOf(l))}</button>`:''};
  const dlv=S.settings.dlv;
  // w trybie dostawy: 1 szt. = ptaszek, więcej = licznik "przyszło x/y"
  const arrCell=l=>l.q===1?`<label class="arr"><input type="checkbox" data-arr${l.m?'':' checked'}> ${l.m?'nie przyszło':'przyszło'}</label>`
    :`<div class="qty"><button data-dm="1" aria-label="Przyszło mniej">−</button><span>${arrived(l)}/${l.q}</span><button data-dm="-1" aria-label="Przyszło więcej">+</button></div>`;
  const origin=p.source==='web'?'Zamówienie ze strony'+(p.ref?` (link od: ${esc(p.ref)})`:'')+(p.createdAt?', złożone '+when(p.createdAt):'')+(p.updatedAt&&p.updatedAt!==p.createdAt?', zmienione '+when(p.updatedAt):''):'Dodane ręcznie w panelu';
  el.innerHTML=`<div class="ph">
      <input class="pname" id="pname" value="${esc(p.name)}" aria-label="Nick">
      <select class="in wsel" id="pw" aria-label="Wspólnik" title="Od którego wspólnika jest ta osoba">${wOpts(p.w)}</select>
      <button class="paidbtn${settled(p)?' on':''}" id="ppaid" title="${settled(p)?'Kliknij, aby oznaczyć jako niezapłacone':'Kliknij, gdy zapłaci całość'}">${paidBtnHtml(p)}</button>
      <button class="btn" data-tab="cat">Dodaj perfumy</button>
      <button class="btn" id="pmsg" title="Tekst do wysłania tej osobie, żeby sprawdziła zamówienie">Wiadomość dla osoby</button>
      <button class="btn" id="pexp" title="Zapisz plik z tą osobą, żeby wysłać go wspólnikowi">Eksportuj</button>
      <button class="btn ghost danger" id="pdel">Usuń</button></div>
    <div class="when">${origin}</div>
    <div class="prates">${rateInputs(p.r,'data-rate')}</div>
    ${p.items.length?`<div class="lines-wrap"><table class="lines"><thead><tr><th>Perfumy</th><th>Ilość</th>${dlv?'<th>Przyszło</th>':''}<th class="r">Cena za szt.</th><th class="r">Razem</th><th><span class="sr">Usuń</span></th></tr></thead><tbody>
    ${p.items.map((l,i)=>`<tr data-i="${i}"${l.m?` class="${l.m===l.q?'gone':'part'}"`:''}><td><a class="lname" href="${esc(fragUrl(l.n))}" target="_blank" rel="noopener noreferrer" title="Otwórz na Fragrantice">${esc(l.n)}<span class="ext" aria-hidden="true">↗</span></a><div class="badges">${l.k!=='flakon'?`<span class="b ${l.k==='tester'?'t':'p'}">${TYPES[l.k]}</span>`:''}${l.s?`<span class="b s">+${l.s} zł dopłaty</span>`:''}${l.m?`<span class="b x">nie przyszło: ${l.m} szt.</span>`:''}${flag(l)}</div></td>
      <td><div class="qty"><button data-dq="-1" aria-label="Mniej">−</button><span>${l.q}</span><button data-dq="1" aria-label="Więcej">+</button></div></td>
      ${dlv?`<td>${arrCell(l)}</td>`:''}
      <td><div class="pricecell">${l.o!=null?`<button class="reset" data-reset title="Wróć do stawki osoby">auto</button>`:''}<div class="money pricein${l.o!=null?' ov':''}"><input class="in" data-ov inputmode="decimal" value="${unit(p,l)}" aria-label="Cena za sztukę" title="${l.o!=null?'Cena ręczna':'Stawka '+TYPES[l.k].toLowerCase()+(l.s?' + dopłata '+l.s+' zł':'')}"></div></div></td>
      <td class="r" data-ls>${zl(unit(p,l)*arrived(l))}</td>
      <td class="r"><button class="x" data-rm aria-label="Usuń pozycję">×</button></td></tr>`).join('')}
    </tbody></table></div>`:`<div class="empty" style="border-top:1px solid var(--line)"><strong>${esc(p.name)} nie ma jeszcze perfum</strong>Kliknij „Dodaj perfumy”, żeby wybrać je z listy.</div>`}
    <div class="pfoot"><span class="hint">${pQty(p)} szt.${pMiss(p)?`, ${pMiss(p)} nie przyszło (zamówione za ${zl(pOrd(p))})`:''}. Zmiana stawki przelicza wszystkie pozycje bez ręcznej ceny.<span class="pprofit" id="pprofit">${profitText(p)}</span></span><span class="tot" id="ptot">${zl(pTot(p))}</span></div>`;
}
function renderCatalog(){
  const q=ui.q.trim().toUpperCase().replace(/[’‘`]/g,"'");const words=q.split(/\s+/).filter(Boolean);
  const list=CAT.filter(i=>(ui.b==='all'||i.br===ui.b)&&(ui.g==='all'||i.g===ui.g)&&(ui.t==='all'||(ui.t==='T'?i.t:ui.t==='P'?i.p:!i.t))&&(!ui.nw||i.nw)&&words.every(w=>i.key.includes(w)));
  const p=person(ui.sel);const inCart=new Map(p?p.items.map(l=>[l.id,l.q]):[]);
  const nNew=CAT.filter(i=>i.nw).length;
  $('#catInfo').textContent=`${list.length} z ${CAT.length}`+(nNew&&C.updatedAt?` · ${nNew} nowych od ${new Date(C.updatedAt).toLocaleDateString('pl-PL')}`:'');const hq=ui.q.trim();
  $('#clist').innerHTML=(list.length?`<li class="chead" aria-hidden="true"><span>Marka</span><span>Model</span><span>Płeć</span><span>Rodzaj</span><span>Pojemność</span><span></span><span class="r">Cena</span><span></span></li>`:'')
    +list.slice(0,ui.limit).map(i=>{const href=fragUrl(i.name);return `<li class="ci${i.nw?' new':''}">
    <a class="cb" href="${esc(href)}" target="_blank" rel="noopener noreferrer" tabindex="-1">${hl(i.br,hq)}</a>
    <a class="cm" href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="Otwórz na Fragrantice (${esc(i.name)})">${i.mo?hl(i.mo,hq):'—'}<span class="ext" aria-hidden="true">↗</span></a>
    <span class="cg">${GONE[i.g]||''}</span><span class="cc">${i.conc}</span><span class="cv">${i.vol}</span>
    <div class="badges">${i.nw?'<span class="b n">Nowe</span>':''}${i.t?'<span class="b t">Tester</span>':''}${i.p?'<span class="b p">Sospiro promo</span>':''}${i.s?`<span class="b s">+${i.s} zł</span>`:''}${i.ex?`<span class="b e">${esc(i.ex)}</span>`:''}</div>
    <span class="cpr">${p?zl((num(p.r[i.k])||0)+i.s):''}</span>
    <button class="addbtn${inCart.has(i.id)?' in-cart':''}" data-add="${esc(i.id)}" ${p?'':'disabled title="Najpierw wybierz osobę"'}>${inCart.has(i.id)?'+1 (×'+inCart.get(i.id)+')':'Dodaj'}</button></li>`}).join('')
    +(list.length>ui.limit?`<li><button class="btn more" id="more">Pokaż więcej (${list.length-ui.limit})</button></li>`:'')
    +(!list.length?`<li class="empty"><strong>Nic nie pasuje</strong>Zmień wyszukiwanie lub filtr.</li>`:'');
}
function renderFilters(){
  const g=[['all','Wszystkie'],['D','Damskie'],['M','Męskie'],['U','Unisex'],['Z','Zestawy']];
  const t=[['all','Flakony i testery'],['F','Tylko flakony'],['T','Tylko testery'],['P','Sospiro promo']];
  const bc=new Map();CAT.forEach(i=>bc.set(i.br,(bc.get(i.br)||0)+1));if(!bc.has(ui.b))ui.b='all';
  $('#bf').innerHTML=`<option value="all">Wszystkie marki</option>`+[...bc].sort((a,b)=>a[0].localeCompare(b[0],'pl')).map(([b,n])=>`<option value="${esc(b)}"${ui.b===b?' selected':''}>${esc(b)} (${n})</option>`).join('');
  $('#gf').innerHTML=g.map(([k,v])=>`<button class="chip${ui.g===k?' on':''}" data-g="${k}" aria-pressed="${ui.g===k}">${v}</button>`).join('');
  $('#tf').innerHTML=t.map(([k,v])=>`<button class="chip${ui.t===k?' on':''}" data-t="${k}" aria-pressed="${ui.t===k}">${v}</button>`).join('');
  const nNew=CAT.filter(i=>i.nw).length;if(!nNew)ui.nw=false;
  $('#nf').hidden=!nNew;$('#nf').innerHTML=nNew?`<button class="chip nwchip${ui.nw?' on':''}" data-nw aria-pressed="${ui.nw}">Tylko nowe (${nNew})</button>`:'';
}
function renderFor(){const p=person(ui.sel);
  $('#forBar').innerHTML=S.people.length?`<label for="forSel">Dodajesz dla</label><select class="in" id="forSel">${S.people.map(x=>`<option value="${x.id}"${x.id===ui.sel?' selected':''}>${esc(x.name)} (${esc(wName(x.w))})</option>`).join('')}</select>
    ${p?`<span class="hint">${pQty(p)} szt., ${zl(pTot(p))}</span><button class="btn ghost" data-tab="orders">Zobacz zamówienie</button>`:''}`
    :`<span class="hint">Żeby dodawać perfumy, najpierw dodaj osobę.</span><button class="btn" data-tab="orders">Dodaj osobę</button>`;}
function renderTabs(){document.querySelectorAll('.tab').forEach(b=>{const on=b.dataset.tab===ui.tab;b.classList.toggle('on',on);b.setAttribute('aria-selected',on)});
  $('#view-cat').hidden=ui.tab!=='cat';$('#view-orders').hidden=ui.tab!=='orders';
  // katalog na całą stronę: bez podsumowania, lista zajmuje resztę okna
  document.body.classList.toggle('catmode',ui.tab==='cat');$('#nord').textContent=S.people.length||'';
  const pr=problems();$('#nwarn').textContent=pr.gone.length+pr.diff.length||'';}
function setTab(t){ui.tab=t;lsSet(LS_TAB,t);try{history.replaceState(null,'',t==='cat'?'#katalog':'#zamowienia')}catch(e){}renderTabs();window.scrollTo(0,0);}
// /admin/#katalog otwiera od razu sam katalog (np. w drugiej karcie obok zamówień)
window.addEventListener('hashchange',()=>{const t=location.hash==='#katalog'?'cat':location.hash==='#zamowienia'?'orders':null;if(t&&t!==ui.tab)setTab(t)});
function renderAll(){renderTally();renderTabs();renderObar();renderPeople();renderDefaults();renderPerson();renderFor();renderFilters();renderCatalog();}
function refreshNumbers(){renderTally();renderObar();renderPeople();renderFor();renderCatalog();const p=person(ui.sel);if(!p)return;
  document.querySelectorAll('#personPanel tr[data-i]').forEach(tr=>{const l=p.items[+tr.dataset.i];if(!l)return;tr.querySelector('[data-ls]').textContent=zl(unit(p,l)*arrived(l));const inp=tr.querySelector('[data-ov]');if(l.o==null&&document.activeElement!==inp)inp.value=unit(p,l)});
  const t=$('#ptot');if(t)t.textContent=zl(pTot(p));const pr=$('#pprofit');if(pr)pr.innerHTML=profitText(p);
  const pb=$('#ppaid');if(pb){pb.innerHTML=paidBtnHtml(p);pb.classList.toggle('on',settled(p))}}

/* ---------- zdarzenia ---------- */
function select(id){ui.sel=id;ui.fresh.delete(id);renderAll()}
document.addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(b)setTab(b.dataset.tab)});
$('#forBar').addEventListener('change',e=>{if(e.target.id==='forSel')select(e.target.value)});
$('#addPerson').addEventListener('submit',e=>{e.preventDefault();const n=$('#newName').value.trim();if(!n)return;$('#newName').value='';addPerson(n,+$('#newW').value||0);});
$('#newW').addEventListener('change',e=>{S.settings.lastW=+e.target.value;saveSettings()});
$('#partners').addEventListener('change',e=>{const a=e.target.value.split(',').map(x=>x.trim()).filter(Boolean);
  if(a.length)S.settings.partners=a;else toast('Musi być przynajmniej jeden wspólnik');
  if(ui.wf!=='all'&&ui.wf>=partners().length)ui.wf='all';saveSettings();renderAll();});
$('#obar').addEventListener('click',e=>{const c=e.target.closest('[data-wf]');if(c){ui.wf=c.dataset.wf==='all'?'all':+c.dataset.wf;renderAll();return}
  if(e.target.id==='openDlv')openDelivery();
  if(e.target.id==='expP')exportPeople(S.people.filter(p=>ui.wf==='all'||p.w===ui.wf),ui.wf==='all'?'wszyscy':wName(ui.wf));
  if(e.target.id==='impP')$('#impFile').click();});
$('#obar').addEventListener('change',e=>{if(e.target.id==='dlvMode'){S.settings.dlv=e.target.checked;saveSettings();renderAll()}});
$('#people').addEventListener('click',e=>{const pb=e.target.closest('[data-paid]');if(pb){togglePaid(person(pb.dataset.paid));return}
  const li=e.target.closest('.person');if(li)select(li.dataset.id)});
$('#people').addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('.person'))select(e.target.dataset.id)});
$('#defRates').addEventListener('input',e=>{const k=e.target.dataset.def;if(!k)return;S.settings.rates[k]=e.target.value;e.target.classList.toggle('bad',num(e.target.value)==null);
  // osoby bez własnych stawek (świeże zamówienia ze strony) idą za domyślnymi
  S.people.forEach(p=>{if(!p.hasMeta)p.r[k]=e.target.value});saveSettings();refreshNumbers()});
$('#whRates').addEventListener('input',e=>{const k=e.target.dataset.wh;if(!k)return;S.settings[k]=e.target.value;saveSettings();refreshNumbers()});
$('#clearAll').addEventListener('click',async()=>{if(!S.people.length)return;
  if(!await ask(`Usunąć wszystkie zamówienia (${S.people.length})? Tego nie da się cofnąć. Zrób to po rozliczeniu dostawy.`,'Usuń wszystko'))return;
  const ids=S.people.map(p=>p.id);ids.forEach(dropPending);
  try{for(const id of ids)await api('/api/admin/order?id='+id,{method:'DELETE'});S.people=[];ui.sel=null;
    if(S.settings.dlv){S.settings.dlv=false;saveSettings()}renderAll();toast('Wszystkie zamówienia usunięte')}
  catch(e){toast('Nie wszystko udało się usunąć, odświeżam');load(false)}});

const pp=$('#personPanel');
pp.addEventListener('input',e=>{const p=person(ui.sel);if(!p)return;const t=e.target;
  if(t.id==='pname'){p.name=t.value.trim()||'Bez imienia';saveOrder(p);renderTally();renderPeople();renderFor();renderCatalog();return}
  if(t.dataset.rate){p.r[t.dataset.rate]=t.value;t.classList.toggle('bad',num(t.value)==null);saveMeta(p);refreshNumbers();return}
  if(t.hasAttribute('data-ov')){const tr=t.closest('tr');const l=p.items[+tr.dataset.i];const v=num(t.value);if(v==null)return;l.o=v;t.parentElement.classList.add('ov');saveMeta(p);refreshNumbers();}});
pp.addEventListener('change',e=>{const t=e.target,p=person(ui.sel);if(!p)return;
  if(t.id==='pw'){p.w=+t.value;saveMeta(p);renderAll();return}
  if(t.hasAttribute('data-arr')){const l=p.items[+t.closest('tr').dataset.i];l.m=t.checked?0:l.q;saveMeta(p);renderAll();return}
  if(t.hasAttribute('data-ov'))renderPerson();});
pp.addEventListener('click',async e=>{const p=person(ui.sel);if(!p)return;const t=e.target.closest('button');if(!t)return;
  if(t.id==='ppaid'){togglePaid(p);return}
  if(t.id==='pmsg'){openPm(p);return}
  if(t.id==='pexp'){exportPeople([p],p.name);return}
  if(t.id==='pdel'){if(!await ask('Usunąć '+p.name+' razem z zamówieniem?','Usuń'))return;dropPending(p.id);
    try{await api('/api/admin/order?id='+p.id,{method:'DELETE'})}catch(err){toast('Nie udało się usunąć');return}
    S.people=S.people.filter(x=>x!==p);ui.sel=S.people[0]?.id||null;renderAll();return}
  const tr=t.closest('tr');if(!tr)return;const i=+tr.dataset.i;const l=p.items[i];
  const hadMeta=l.o!=null||l.m>0;
  if(t.dataset.dq){l.q+= +t.dataset.dq;l.m=Math.min(l.m,l.q);if(l.q<1)p.items.splice(i,1);saveOrder(p);if(hadMeta)saveMeta(p);renderAll();return}
  if(t.dataset.dm){l.m=Math.min(l.q,Math.max(0,l.m+ +t.dataset.dm));saveMeta(p);renderAll();return}
  if(t.hasAttribute('data-rm')){p.items.splice(i,1);saveOrder(p);if(hadMeta)saveMeta(p);renderAll();return}
  if(t.hasAttribute('data-sync')){const it=catOf(l);if(it){l.k=it.k;l.s=it.s}saveOrder(p);renderAll();return}
  if(t.hasAttribute('data-reset')){l.o=null;saveMeta(p);renderAll();}});

const resetList=()=>{ui.limit=120;$('#clist').scrollTop=0};
$('#q').addEventListener('input',e=>{ui.q=e.target.value;resetList();renderCatalog();});
$('#bf').addEventListener('change',e=>{ui.b=e.target.value;resetList();renderCatalog()});
$('#gf').addEventListener('click',e=>{const b=e.target.closest('[data-g]');if(b){ui.g=b.dataset.g;resetList();renderFilters();renderCatalog()}});
$('#tf').addEventListener('click',e=>{const b=e.target.closest('[data-t]');if(b){ui.t=b.dataset.t;resetList();renderFilters();renderCatalog()}});
$('#nf').addEventListener('click',e=>{if(e.target.closest('[data-nw]')){ui.nw=!ui.nw;resetList();renderFilters();renderCatalog()}});
// doczytuj kolejne pozycje, gdy lista dojedzie prawie do końca
$('#clist').addEventListener('scroll',e=>{const l=e.target;if($('#more')&&l.scrollTop+l.clientHeight>l.scrollHeight-400){ui.limit+=200;renderCatalog()}});
window.addEventListener('scroll',()=>{if(ui.tab==='cat'&&$('#more')&&innerHeight+scrollY>document.documentElement.scrollHeight-600){ui.limit+=200;renderCatalog()}},{passive:true});
$('#clist').addEventListener('click',e=>{const b=e.target.closest('[data-add]');if(b){const it=CATMAP.get(b.dataset.add);if(it)addItem(it);return}
  if(e.target.id==='more'){ui.limit+=200;renderCatalog()}});

/* linki dla klientów: ogólny i osobny dla każdego wspólnika (zamówienie od razu trafia do niego) */
const linkDlg=$('#linkDlg');
const baseLink=()=>location.origin+'/';
function openLinks(){const L=[['Ogólny link',baseLink()],...partners().map(n=>['Link od: '+n,baseLink()+'?od='+encodeURIComponent(n)])];
  $('#links').innerHTML=L.map(([lab,url])=>`<div class="lk"><b>${esc(lab)}</b><code>${esc(url)}</code><button class="btn" data-copy="${esc(url)}">Kopiuj</button></div>`).join('')
    +`<p class="hint" style="margin:0">Zamówienie złożone z linku wspólnika trafia od razu do jego osób. Klient nie widzi, od kogo jest link.</p>`;
  linkDlg.showModal();}
$('#copyLink').addEventListener('click',openLinks);
$('#closeLink').addEventListener('click',()=>linkDlg.close());
linkDlg.addEventListener('click',async e=>{if(e.target===linkDlg){linkDlg.close();return}const b=e.target.closest('[data-copy]');if(!b)return;
  try{await navigator.clipboard.writeText(b.dataset.copy);toast('Skopiowano: '+b.dataset.copy)}catch(err){prompt('Skopiuj link:',b.dataset.copy)}});

/* Telegram */
$('#tgBtn').addEventListener('click',async()=>{
  if(!TG.token){alert('Powiadomienia na Telegramie nie są jeszcze skonfigurowane.\n\n1. Na Telegramie napisz do @BotFather, wyślij /newbot i utwórz bota.\n2. Skopiuj token bota i dodaj go na Netlify jako zmienną TELEGRAM_BOT_TOKEN, potem zrób ponowny deploy.\n3. Napisz /start do swojego bota i kliknij tu jeszcze raz.');return}
  try{await api('/api/admin/telegram',{method:'POST'});TG.chat=true;toast('Gotowe, sprawdź Telegram. Powiadomienia są włączone.')}
  catch(e){if(e.status===401)return;alert(tgError(e))}});
function tgError(e){const m=e.message;
  if(m==='no_chat')return 'Bot jeszcze nie dostał od Ciebie wiadomości. Otwórz swojego bota na Telegramie, wyślij /start i kliknij ten przycisk ponownie.\n\nMożesz też wpisać swój numer czatu na Netlify jako TELEGRAM_CHAT_ID (numer poda Ci bot @userinfobot).';
  if(m==='telegram_rate_limited'||m==='telegram_429'){const s=e.data&&e.data.retryAfter;
    return 'Telegram chwilowo blokuje bota, bo dostał za dużo zapytań naraz. To nie znaczy, że coś jest źle ustawione.\n\nOdczekaj'+(s?(s<90?s+' s':'około '+Math.ceil(s/60)+' min'):'kilka minut')+' i kliknij ten przycisk jeden raz.'}
  if(m==='telegram_bad_token'||m==='telegram_401'||m==='telegram_404')return 'Telegram nie rozpoznaje tokenu bota. Sprawdź na Netlify zmienną TELEGRAM_BOT_TOKEN: w polu Value ma być sam token, np. 1234567890:AAH..., bez nazwy zmiennej i bez spacji. Po /revoke w @BotFather trzeba wpisać nowy token. Potem zrób ponowny deploy.';
  if(m==='telegram_webhook')return 'Ten bot jest podpięty do innej usługi (ma ustawiony webhook), więc strona nie widzi Twoich wiadomości. Wpisz na Netlify TELEGRAM_CHAT_ID albo załóż nowego bota.';
  if(m==='telegram_403')return 'Bot nie może do Ciebie pisać. Otwórz bota na Telegramie, kliknij Start (albo odblokuj go) i spróbuj ponownie.';
  if(m==='telegram_400')return 'Telegram odrzucił numer czatu. Sprawdź TELEGRAM_CHAT_ID na Netlify albo usuń tę zmienną.';
  if(m==='telegram_unreachable'||m==='network')return 'Serwer nie mógł połączyć się z Telegramem. Spróbuj za chwilę.';
  return 'Nie udało się połączyć z Telegramem ('+m+').'}

/* aktualizacja katalogu: eksport HTML z Telegrama albo Excel (.xlsx) / CSV */
$('#updCat').addEventListener('click',()=>$('#catFile').click());
async function updateCatalog(f){
  let r;
  try{r=await parseCatalogFile(f)}
  catch(err){toast(err.message==='xls_old'?'To stary format Excela (.xls). Otwórz plik w Excelu i zapisz jako .xlsx.':'Nie udało się odczytać pliku. Wrzuć eksport messages.html z Telegrama albo plik .xlsx / .csv.',7000);return}
  if(r.items.length<10){toast(r.mode==='telegram'?'W tym pliku nie znalazłem katalogu. Wrzuć eksport messages.html z kanału.':`W tym pliku znalazłem tylko ${r.items.length} perfum. Arkusz powinien mieć kolumnę „Nazwa” albo listę z nagłówkami DAMSKIE / MĘSKIE / TESTERY…`,8000);return}
  const oldK=new Set(CAT.map(i=>matchKey(i.id))),newK=new Set(r.items.map(i=>matchKey(i.id)));
  const added=[...newK].filter(k=>!oldK.has(k)),gone=[...oldK].filter(k=>!newK.has(k)).length;
  // podejrzanie mały plik (np. eksport tylko kilku ostatnich wiadomości) - nie podmieniaj bez pytania
  if(r.items.length<CAT.length*0.7&&!await ask(`Nowy katalog ma ${r.items.length} pozycji, a obecny ${CAT.length}. Z listy zniknie ${gone} perfum.\n\nCzy to na pewno pełny katalog?`,'Podmień katalog'))return;
  const next={warehouse:r.warehouse||C.warehouse,items:r.items.map(i=>[i.raw,i.g,i.t?1:0,i.p?1:0]),nw:added};
  try{const res=await api('/api/admin/catalog',{method:'PUT',body:JSON.stringify(next)});next.updatedAt=res.updatedAt}
  catch(err){if(err.status!==401)toast('Nie udało się zapisać katalogu na serwerze. Spróbuj ponownie.');return}
  C=next;ui.nw=false;buildCat();const moved=relink();renderAll();
  const pr=problems(),who=[...new Set(pr.gone.map(x=>x.p.name))];
  const src=r.mode==='tabela'?' z arkusza':r.mode==='lista'?' z arkusza (lista z nagłówkami)':'';
  toast(`Katalog zaktualizowany${src} (także na stronie dla klientów): ${CAT.length} pozycji, ${added.length} nowych, ${gone} zniknęło.`
    +(moved?` ${moved} poz. w zamówieniach dopasowano do nowych nazw.`:'')
    +(pr.gone.length?` W zamówieniach brakuje ${pr.gone.length} poz. (${who.join(', ')}), oznaczone na czerwono.`:'')
    +(pr.diff.length?` ${pr.diff.length} poz. ma w katalogu inny rodzaj lub dopłatę.`:''),pr.gone.length||pr.diff.length?12000:5000);
}
$('#catFile').addEventListener('change',e=>{const f=e.target.files[0];e.target.value='';if(f)updateCatalog(f)});

/* eksport / import osób: plik .json do przesłania wspólnikowi (zgodny z aplikacją na komputer) */
const EXP='zamowienia-perfum-osoby';
function exportPeople(ps,label){if(!ps.length){toast('Brak osób do eksportu');return}
  // wn = nazwa wspólnika; u drugiej osoby lista wspólników może mieć inną kolejność
  const data={type:EXP,v:1,at:new Date().toISOString(),people:ps.map(p=>({id:p.id,name:p.name,w:p.w,wn:wName(p.w),paid:p.paid,pa:p.pa,c:p.c,r:p.r,items:p.items.map(l=>({id:l.id,n:l.n,raw:l.raw,k:l.k,s:l.s,q:l.q,m:l.m,o:l.o}))}))};
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,1)],{type:'application/json'}));
  a.download=('osoby-'+label+'-'+new Date().toISOString().slice(0,10)+'.json').replace(/[\\/:*?"<>|\s]+/g,'_');
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  toast('Zapisano plik: '+plural(ps.length)+'. Wyślij go wspólnikowi.');}
function normPerson(d){const r=Object.assign({},S.settings.rates,d.r||{});
  const items=(Array.isArray(d.items)?d.items:[]).filter(l=>l&&l.id).map(l=>{const q=Math.max(1,Math.floor(+l.q)||1);return {id:String(l.id),n:String(l.n||l.id.slice(2)),raw:String(l.raw||l.n||''),k:TYPES[l.k]?l.k:'flakon',s:+l.s||0,q,m:Math.min(q,Math.max(0,Math.floor(+l.m)||0)),o:l.o==null||!isFinite(+l.o)?null:+l.o}});
  const p={id:ID_RE.test(String(d.id||''))?String(d.id):newId(),name:String(d.name||'Bez imienia').trim().slice(0,40)||'Bez imienia',w:Math.max(0,Math.floor(+d.w)||0),paid:!!d.paid,pa:d.pa==null?null:+d.pa,c:0,r,items,source:'admin',hasMeta:true};
  if(p.paid&&p.pa==null)p.pa=pTot(p);return p}
async function importPeople(f){
  let d=null;try{d=JSON.parse(await f.text())}catch(_){}
  if(!d||d.type!==EXP||!Array.isArray(d.people)||!d.people.length){toast('To nie jest plik z eksportu osób (z panelu albo z aplikacji na komputer).');return}
  const inc=d.people.filter(x=>x&&typeof x==='object').map(x=>Object.assign(normPerson(x),{wn:typeof x.wn==='string'?x.wn.trim().slice(0,30):''}));
  const dup=inc.filter(p=>person(p.id));let replace=false;
  if(dup.length)replace=await ask(`${dup.map(p=>p.name).join(', ')} ${dup.length===1?'jest':'są'} już w panelu (z wcześniejszego importu).\n\nZastąpić wersją z pliku? „Anuluj” pominie te osoby, a resztę doda.`,'Zastąp');
  let added=0,repl=0,newPartner=false;
  inc.forEach(p=>{const old=person(p.id);if(old&&!replace)return;
    if(p.wn){let w=partners().findIndex(n=>n.toLowerCase()===p.wn.toLowerCase());if(w<0){S.settings.partners.push(p.wn);w=partners().length-1;newPartner=true}p.w=w}
    delete p.wn;
    if(old){p.c=old.c;p.source=old.source;p.ref=old.ref;p.createdAt=old.createdAt;S.people[S.people.indexOf(old)]=p;repl++}
    else{p.c=nextColor();p.createdAt=new Date().toISOString();S.people.push(p);ui.known.set(p.id,null);added++}
    saveOrder(p);saveMeta(p)});
  if(newPartner)saveSettings();
  if(!added&&!repl){toast('Nic nie zaimportowano.');return}
  ui.sel=inc.find(p=>person(p.id)===p)?.id||ui.sel;ui.wf='all';
  relink();renderAll();
  const pr=problems();
  toast(`Zaimportowano: ${added?'dodano '+plural(added):''}${added&&repl?', ':''}${repl?'zastąpiono '+plural(repl):''}.`+(pr.gone.length?` ${pr.gone.length} poz. nie ma w katalogu (oznaczone na czerwono).`:''),pr.gone.length?9000:4000);
}
$('#impFile').addEventListener('change',e=>{const f=e.target.files[0];e.target.value='';if(f)importPeople(f)});

/* wiadomość do hurtowni */
const dlg=$('#msgDlg');
function buildMsg(){
  const st=S.settings;const agg=new Map();
  S.people.forEach(p=>p.items.forEach(l=>{const a=agg.get(l.id)||{raw:l.raw,k:l.k,s:l.s,q:0};a.q+=l.q;agg.set(l.id,a)}));
  const arr=[...agg.values()].sort((a,b)=>a.raw.localeCompare(b.raw,'pl'));
  const perf=arr.filter(a=>a.k!=='tester'),test=arr.filter(a=>a.k==='tester');
  const total=arr.reduce((s,a)=>s+a.q,0);const sur=arr.reduce((s,a)=>s+a.s*a.q,0);
  const L=[];L.push((st.warehouse||C.warehouse||'MAGAZYN NR. 1').toUpperCase(),'');
  if(perf.length){L.push('PERFUMY','');perf.forEach(a=>L.push(`${a.q} x ${a.raw}`));L.push('')}
  if(test.length){L.push('TESTERY','');test.forEach(a=>L.push(`${a.q} x ${a.raw}`));L.push('')}
  if(!arr.length)L.push('(brak pozycji w zamówieniu)','');
  L.push(`(łączna ilość sztuk ${total} szt.)`,'','','DOSTAWA I PŁATNOŚĆ','',st.delivery||'',`Nr Paczkomatu: ${st.locker||'[NUMER]'}`,'','','DANE DO PRZESYŁKI','');
  [st.name,st.phone,st.email,st.street?st.street+',':'',st.city].filter(Boolean).forEach(x=>L.push(x));L.push('');
  const groups=[['flakon','wf',''],['sospiro','ws',' (Sospiro)'],['tester','wt',' (testery)']].map(([k,f,lab])=>({q:arr.filter(a=>a.k===k).reduce((s,a)=>s+a.q,0),p:num(st[f]),lab})).filter(g=>g.q);
  const fmt=n=>(Math.round(n*100)/100).toString().replace('.',',');
  const known=groups.every(g=>g.p!=null);
  if(groups.length===1&&!sur){const g=groups[0];L.push(`${g.q} szt. x ${g.p!=null?fmt(g.p):'[CENA]'} PLN = ${g.p!=null?fmt(g.q*g.p):'[KWOTA]'} PLN + KOSZT WYSYŁKI`)}
  else if(groups.length){groups.forEach(g=>L.push(`${g.q} szt. x ${g.p!=null?fmt(g.p):'[CENA]'} PLN = ${g.p!=null?fmt(g.q*g.p):'[KWOTA]'} PLN${g.lab}`));
    if(sur)L.push(`DOPŁATY: ${fmt(sur)} PLN`);
    L.push(`RAZEM: ${known?fmt(groups.reduce((s,g)=>s+g.q*g.p,0)+sur):'[KWOTA]'} PLN + KOSZT WYSYŁKI`)}
  return {text:L.join('\n'),total};
}
function fillForm(){$('#msgForm').querySelectorAll('[data-k]').forEach(i=>{const k=i.dataset.k;i.value=k==='warehouse'?(S.settings.warehouse||C.warehouse||''):(S.settings[k]??'')})}
function regen(){const r=buildMsg();$('#msgText').value=r.text;
  const pr=problems(),w=[],lst=a=>a.map(({p,l})=>`${esc(l.n)} ×${l.q} (${esc(p.name)})`).join(', ');
  if(pr.gone.length)w.push(`<b>${pr.gone.length} poz. nie ma w aktualnym katalogu</b>, a są w tej wiadomości: ${lst(pr.gone)}. Usuń je w zamówieniach osób albo z tekstu.`);
  if(pr.diff.length)w.push(`<b>${pr.diff.length} poz. ma w katalogu inny rodzaj lub dopłatę</b> niż w zamówieniu: ${lst(pr.diff)}. Ceny dla znajomych mogą się nie zgadzać.`);
  if(r.total>0&&r.total<10)w.push(`<b>${r.total} szt.</b>, a minimum w hurtowni to 10.`);
  const el=$('#msgWarn');el.innerHTML=w.map(x=>`<p>${x}</p>`).join('');el.hidden=!w.length;}
$('#openMsg').addEventListener('click',()=>{fillForm();regen();dlg.showModal();});
$('#closeMsg').addEventListener('click',()=>dlg.close());
dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close()});
$('#msgForm').addEventListener('input',e=>{const k=e.target.dataset.k;if(!k)return;S.settings[k]=e.target.value;saveSettings();regen();if(k in{wf:1,wt:1,ws:1}){renderDefaults();refreshNumbers()}});
$('#regen').addEventListener('click',regen);
async function copyText(ta,ok){try{await navigator.clipboard.writeText(ta.value);toast(ok)}catch(e){ta.select();try{document.execCommand('copy');toast(ok)}catch(_){toast('Zaznacz tekst i skopiuj Ctrl+C')}}}
$('#copyMsg').addEventListener('click',()=>copyText($('#msgText'),'Skopiowano wiadomość'));

/* wiadomość dla jednej osoby: lista zamówionych perfum z kwotami i suma */
function personMsg(p){const L=[`ZAMÓWIENIE ${p.name.toUpperCase()}:`,''];
  p.items.forEach(l=>{const u=unit(p,l);L.push(`${niceName(l)}: ${l.q>1?`${l.q} x ${zl(u)} = `:''}${zl(u*l.q)}`)});
  L.push('',`RAZEM: ${zl(pOrd(p))}`);return L.join('\n')}
const pmDlg=$('#pmDlg');
function openPm(p){$('#pmTitle').textContent='Wiadomość dla: '+p.name;$('#pmText').value=personMsg(p);pmDlg.showModal();}
$('#closePm').addEventListener('click',()=>pmDlg.close());
pmDlg.addEventListener('click',e=>{if(e.target===pmDlg)pmDlg.close()});
$('#copyPm').addEventListener('click',()=>copyText($('#pmText'),'Skopiowano wiadomość'));

/* dostawa: braki z paczki, ile zapłacić hurtowni i ile wziąć/oddać osobom */
const ddlg=$('#dlvDlg');
function buildDelivery(){
  const st=S.settings,wp={flakon:num(st.wf),tester:num(st.wt),sospiro:num(st.ws)};
  let ordQ=0,arrQ=0,ordW=0,arrW=0,wKnown=true;
  S.people.forEach(p=>p.items.forEach(l=>{if(wp[l.k]==null)wKnown=false;const u=(wp[l.k]||0)+l.s;ordQ+=l.q;arrQ+=arrived(l);ordW+=u*l.q;arrW+=u*arrived(l)}));
  const groups=pGroups();const ship=num(st.ship)||0;
  groups.forEach(g=>{g.tot=g.ps.reduce((a,p)=>a+pTot(p),0);g.col=g.ps.reduce((a,p)=>a+Math.max(0,owe(p)),0);g.ref=g.ps.reduce((a,p)=>a+Math.max(0,-owe(p)),0);g.miss=g.ps.reduce((a,p)=>a+pOrd(p)-pTot(p),0);g.earn=wKnown?g.tot-g.ps.reduce((a,p)=>a+pCost(p),0):null});
  const L=['BRAKI W DOSTAWIE',''];
  groups.forEach(g=>{if(!g.ps.length)return;L.push(g.n.toUpperCase());
    const miss=g.ps.flatMap(p=>p.items.filter(l=>l.m).map(l=>`- ${p.name}: ${niceName(l)} x${l.m} (${zl(unit(p,l)*l.m)})`));
    L.push(...(miss.length?['Nie przyszło:',...miss]:['Wszystko przyszło.']));
    const set=g.ps.filter(p=>owe(p)!==0).map(p=>`- ${p.name}: ${owe(p)>0?'do zapłaty '+zl(owe(p)):'do zwrotu '+zl(-owe(p))}${!p.paid&&pMiss(p)?` (zamiast ${zl(pOrd(p))}, bez tego, co nie przyszło)`:''}${p.paid?'':' - jeszcze nic nie płacił/a'}`);
    if(set.length)L.push('Rozliczenie:',...set);L.push('')});
  if(wKnown&&ordQ)L.push(`HURTOWNIA: za to, co przyszło ${zl(arrW)}${arrW!==ordW?` (zamiast ${zl(ordW)})`:''} + wysyłka${ship?' '+zl(ship):''}`);
  if(wKnown&&ordQ){L.push('','ZAROBEK (bez wysyłki)');groups.forEach(g=>{if(g.ps.length)L.push(`- ${g.n}: ${zl(g.earn)}`)})}
  const stat=(v,lab,c='')=>`<div class="stat ${c}"><b>${v}</b>${lab}</div>`;
  const html=`${ordQ===arrQ?`<p class="hint" style="margin:0">Nie zaznaczono żadnych braków. Włącz „Po dostawie: zaznaczam braki” w zakładce Zamówienia osób i odznacz perfumy, które nie przyszły.</p>`:''}
    <h3>Sztuki</h3><div class="dstats">${stat(ordQ,'zamówione')}${stat(arrQ,'przyszło','paid')}${stat(ordQ-arrQ,'nie przyszło','unpaid')}</div>
    <h3>Hurtownia</h3>${wKnown?`<div class="dstats">${stat(zl(ordW),'za całe zamówienie')}${stat(zl(arrW),'za to, co przyszło')}</div><p class="hint" style="margin:0">${ship?'Plus wysyłka '+zl(ship)+'.':'Bez kosztu wysyłki.'}</p>`
      :`<p class="hint" style="margin:0">Uzupełnij ceny hurtowni (zakładka Zamówienia osób albo okno „Wiadomość do hurtowni”), żeby policzyć tę kwotę.</p>`}
    <h3>Wspólnicy</h3>${groups.map(g=>`<div class="pcard"><div><b>${esc(g.n)}</b> <span class="hint">${plural(g.ps.length)}</span></div>
      <div class="dstats">${stat(zl(g.tot),'za to, co przyszło')}${g.earn!=null?stat(zl(g.earn),'zarobek','paid'):''}${g.miss?stat(zl(g.miss),'nie przyszło (wartość)','unpaid'):''}${stat(zl(g.col),'do wzięcia od osób','unpaid')}${stat(zl(g.ref),'do oddania osobom')}</div>
      ${g.ps.filter(p=>!p.paid&&pMiss(p)).length?`<p class="hint" style="margin:6px 0 0">${esc(g.ps.filter(p=>!p.paid&&pMiss(p)).map(p=>p.name).join(', '))}: nieoznaczone jako zapłacone, więc nie ma zwrotu, tylko mniejsza kwota do zapłaty. Jeśli już zapłacili za całość, kliknij przy nich „Nie zapłacił(a)” i wybierz „Za całe zamówienie”.</p>`:''}</div>`).join('')}`;
  return {text:L.join('\n').trim(),html};
}
function openDelivery(){const r=buildDelivery();$('#dlvSum').innerHTML=r.html;$('#dlvText').value=r.text;ddlg.showModal();}
$('#closeDlv').addEventListener('click',()=>ddlg.close());
ddlg.addEventListener('click',e=>{if(e.target===ddlg)ddlg.close()});
$('#copyDlv').addEventListener('click',()=>copyText($('#dlvText'),'Skopiowano podsumowanie'));

/* ---------- start ---------- */
async function start(){
  setSync('','Wczytywanie…');
  try{await load(true);ui.loaded=true}
  catch(e){if(e.status!==401)setSync('err','Nie udało się wczytać danych. Odśwież stronę.')}
}
renderTabs();
if(KEY)start();else showLogin();
})();
