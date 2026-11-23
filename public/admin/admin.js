'use strict';
(function(){
const $=s=>document.querySelector(s);
const zl=n=>(Math.round(n*100)/100).toLocaleString('pl-PL',{minimumFractionDigits:0,maximumFractionDigits:2})+' zł';
const num=v=>{if(v===''||v==null)return null;const n=parseFloat(String(v).replace(',','.'));return isFinite(n)?n:null};
const newId=()=>{const a=new Uint8Array(9);crypto.getRandomValues(a);return [...a].map(b=>b.toString(16).padStart(2,'0')).join('')};
const COLORS=['#A86D12','#4F5FB0','#23805F','#B4463A','#7A4FA8','#2B7FA6','#9A7A12','#B04F86','#5E7A2E','#6B6579'];
const TYPES={flakon:'Flakon',tester:'Tester',sospiro:'Sospiro'};
const LS_KEY='perfumy-admin-key';
const lsGet=k=>{try{return localStorage.getItem(k)}catch(e){return null}};
const lsSet=(k,v)=>{try{v==null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch(e){}};

/* ---------- stan ---------- */
const DEF_SETTINGS={rates:{flakon:'85',tester:'70',sospiro:'60'},warehouse:'',delivery:'Za pobraniem InPost Paczkomat',locker:'',name:'',phone:'',email:'',street:'',city:'',wf:'',wt:'58',ws:'40',ship:''};
let S={people:[],settings:structuredClone(DEF_SETTINGS)};
let C={warehouse:'',items:[]};
let CAT=[],CATMAP=new Map();
let TG={token:false,chat:false};
let KEY=lsGet(LS_KEY);
const ui={sel:null,q:'',g:'all',t:'all',limit:120,fresh:new Set(),known:new Map(),loaded:false};

function buildCat(){CAT=C.items.map(expandRow);CATMAP=new Map(CAT.map(i=>[i.id,i]));}
const person=id=>S.people.find(p=>p.id===id);
const unit=(p,l)=>l.o!=null?l.o:(num(p.r[l.k])||0)+l.s;
const pQty=p=>p.items.reduce((a,l)=>a+l.q,0);
const pTot=p=>p.items.reduce((a,l)=>a+unit(p,l)*l.q,0);
// koszt w hurtowni: cena hurtowni dla typu + dopłata z katalogu; null, gdy brakuje ceny hurtowni dla któregoś typu
const WKEY={flakon:'wf',tester:'wt',sospiro:'ws'};
const wUnit=l=>{const w=num(S.settings[WKEY[l.k]]);return w==null?null:w+l.s};
const pCost=p=>p.items.reduce((a,l)=>{const c=wUnit(l);return a==null||c==null?null:a+c*l.q},0);
function profitText(p){if(!p.items.length)return'';const c=pCost(p);
  return c==null?'Zysk: uzupełnij ceny hurtowni po lewej.':`Hurtownia ${zl(c)}, zysk <b class="${pTot(p)-c<0?'neg':'pos'}">${zl(pTot(p)-c)}</b>`}

function fromServer(state){
  const rates=S.settings.rates;
  return state.orders.map((o,idx)=>{
    const m=o.meta||{};const ov=m.o||{};
    const r={};for(const k of Object.keys(TYPES))r[k]=(m.r&&m.r[k]!=null&&m.r[k]!=='')?m.r[k]:rates[k];
    return {id:o.id,name:o.nick,paid:!!m.paid,c:m.c!=null?m.c:idx,r,hasMeta:!!o.meta,source:o.source,createdAt:o.createdAt,updatedAt:o.updatedAt,
      items:(o.items||[]).map(l=>({id:l.id,n:l.n,raw:l.raw||l.n,k:l.k||'flakon',s:+l.s||0,q:Math.max(1,+l.q||1),o:ov[l.id]!=null?+ov[l.id]:null}))};
  });
}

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
function saveOrder(p){queue('o:'+p.id,()=>api('/api/admin/order',{method:'PUT',body:JSON.stringify({id:p.id,nick:p.name,items:p.items.map(({o,...l})=>l)})}))}
function saveMeta(p){p.hasMeta=true;queue('m:'+p.id,()=>api('/api/admin/meta',{method:'PUT',body:JSON.stringify({id:p.id,meta:{r:p.r,paid:p.paid,c:p.c,o:Object.fromEntries(p.items.filter(l=>l.o!=null).map(l=>[l.id,l.o]))}})}))}
function saveSettings(){queue('s',()=>api('/api/admin/settings',{method:'PUT',body:JSON.stringify(S.settings)}),800)}
window.addEventListener('beforeunload',e=>{if(pend.size){e.preventDefault();e.returnValue=''}});

async function load(first){
  const st=await api('/api/admin/state');
  if(first){S.settings=Object.assign(structuredClone(DEF_SETTINGS),st.settings||{});S.settings.rates=Object.assign({},DEF_SETTINGS.rates,(st.settings&&st.settings.rates)||{});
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
  if(ui.sel&&!person(ui.sel))ui.sel=null;
  if(!ui.sel&&first)ui.sel=S.people[0]?.id||null;
  renderAll();setSync('ok','Wszystko zapisane');
}
async function poll(){
  if(!ui.loaded||document.hidden||pend.size)return;
  const a=document.activeElement;
  if(a&&(a.closest('#personPanel')||a.closest('#msgDlg')||a.closest('.defaults'))&&a.matches('input,textarea'))return;
  if($('#msgDlg').open)return;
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
function addPerson(name){
  const p={id:newId(),name,paid:false,c:S.people.reduce((m,x)=>Math.max(m,(x.c||0)+1),0),r:Object.assign({},S.settings.rates),items:[],source:'admin',createdAt:new Date().toISOString()};
  S.people.push(p);ui.known.set(p.id,null);ui.sel=p.id;saveOrder(p);saveMeta(p);renderAll();
}
function addItem(it){const p=person(ui.sel);if(!p)return;const l=p.items.find(x=>x.id===it.id);if(l)l.q++;else p.items.push({id:it.id,n:it.name,raw:it.raw,k:it.k,s:it.s,q:1,o:null});saveOrder(p);renderAll();}
let toastT;function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('show');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('show'),3800)}
function when(iso){if(!iso)return'';const d=new Date(iso),now=new Date();const hm=d.toLocaleTimeString('pl-PL',{hour:'2-digit',minute:'2-digit'});
  if(d.toDateString()===now.toDateString())return 'dziś '+hm;const y=new Date(now);y.setDate(now.getDate()-1);if(d.toDateString()===y.toDateString())return 'wczoraj '+hm;
  return d.toLocaleDateString('pl-PL',{day:'numeric',month:'short'})+' '+hm}

/* ---------- widok ---------- */
function renderTally(){
  const tot=S.people.reduce((a,p)=>a+pTot(p),0),qty=S.people.reduce((a,p)=>a+pQty(p),0);
  const paid=S.people.filter(p=>p.paid).reduce((a,p)=>a+pTot(p),0);
  const withSum=S.people.filter(p=>pTot(p)>0);
  const costs=S.people.map(pCost);const cost=costs.every(c=>c!=null)?costs.reduce((a,c)=>a+c,0):null;
  const ship=num(S.settings.ship)||0;const profit=cost==null?null:tot-cost-ship;
  $('#tally').innerHTML=`<div class="tally-nums">
    <div class="big">${esc(zl(tot).replace(' zł',''))}<small>zł razem</small></div>
    <div class="stat"><b>${qty}</b>szt. w zamówieniu</div>
    <div class="stat paid"><b>${zl(paid)}</b>zapłacone</div>
    <div class="stat unpaid"><b>${zl(tot-paid)}</b>do odebrania</div>
    ${qty?`<div class="stat"><b>${cost==null?'?':zl(cost+ship)}</b>koszt hurtowni${ship?' z wysyłką':''}</div>
    <div class="stat profit${profit!=null&&profit<0?' neg':''}"><b>${profit==null?'?':zl(profit)}</b>${profit==null?'zysk: uzupełnij ceny hurtowni':'zysk'}</div>`:''}</div>
    ${withSum.length?`<div class="bar" role="img" aria-label="Udział osób w kwocie">${withSum.map(p=>`<span class="${p.paid?'':'unp'}" style="flex-grow:${pTot(p)};background-color:${COLORS[p.c%COLORS.length]}" title="${esc(p.name)}: ${zl(pTot(p))}${p.paid?' (zapłacone)':''}"></span>`).join('')}</div>
    <div class="legend">${withSum.map(p=>`<span><i style="background:${COLORS[p.c%COLORS.length]}"></i>${esc(p.name)} ${zl(pTot(p))}</span>`).join('')}<span>paski w kreskę = jeszcze nie zapłacili</span></div>`:''}`;
}
function renderPeople(){
  const n=S.people.length;
  $('#pcount').textContent=n?n+(n===1?' osoba':(n%10>=2&&n%10<=4&&(n%100<12||n%100>14))?' osoby':' osób'):'';
  $('#people').innerHTML=n?S.people.map(p=>`<li class="person${p.id===ui.sel?' sel':''}${ui.fresh.has(p.id)?' fresh':''}" data-id="${p.id}" tabindex="0">
    <span class="dot" style="background:${COLORS[p.c%COLORS.length]}"></span>
    <span class="nm">${esc(p.name)}</span><span class="sum">${zl(pTot(p))}</span>
    <span class="meta">${pQty(p)} szt.${p.source==='admin'?', dodane ręcznie':p.updatedAt?', '+when(p.updatedAt):''}</span>
    <span style="text-align:right"><button class="pill ${p.paid?'paid':'unpaid'}" data-paid="${p.id}" title="Zmień status płatności">${p.paid?'zapłacone':'niezapłacone'}</button></span></li>`).join('')
    :`<li class="empty" style="padding:18px 10px"><strong>Brak zamówień</strong>Wyślij znajomym link do strony albo dodaj osobę ręcznie.</li>`;
}
function rateInputs(rates,attr){return Object.keys(TYPES).map(k=>`<div class="rate"><label for="${attr}-${k}">${TYPES[k]}</label><div class="money"><input class="in" id="${attr}-${k}" ${attr}="${k}" inputmode="decimal" value="${esc(rates[k]??'')}"></div></div>`).join('')}
function renderDefaults(){$('#defRates').innerHTML=rateInputs(S.settings.rates,'data-def');
  const st=S.settings;
  $('#whRates').innerHTML=Object.keys(TYPES).map(k=>`<div class="rate"><label for="wh-${k}">${TYPES[k]}</label><div class="money"><input class="in" id="wh-${k}" data-wh="${WKEY[k]}" inputmode="decimal" value="${esc(st[WKEY[k]]??'')}"></div></div>`).join('')
    +`<div class="rate"><label for="wh-ship" title="Koszt wysyłki z hurtowni, odejmowany od zysku">Wysyłka</label><div class="money"><input class="in" id="wh-ship" data-wh="ship" inputmode="decimal" value="${esc(st.ship??'')}"></div></div>`;}
function renderPerson(){
  const el=$('#personPanel');const p=person(ui.sel);
  if(!p){el.innerHTML=`<div class="empty" style="padding:70px 24px"><strong>${S.people.length?'Wybierz osobę z listy':'Czekam na zamówienia'}</strong>Zamówienia ze strony pojawią się tu same. Możesz też dodać osobę ręcznie i klikać perfumy w katalogu.</div>`;return}
  const missing=l=>!CATMAP.has(l.id);
  el.innerHTML=`<div class="ph">
      <input class="pname" id="pname" value="${esc(p.name)}" aria-label="Nick">
      <button class="paidbtn${p.paid?' on':''}" id="ppaid"><span class="box"></span>${p.paid?'Zapłacił(a)':'Nie zapłacił(a)'}</button>
      <button class="btn ghost danger" id="pdel">Usuń</button></div>
    <div class="when">${p.source==='web'?'Zamówienie ze strony'+(p.createdAt?', złożone '+when(p.createdAt):'')+(p.updatedAt&&p.updatedAt!==p.createdAt?', zmienione '+when(p.updatedAt):''):'Dodane ręcznie w panelu'}</div>
    <div class="prates">${rateInputs(p.r,'data-rate')}</div>
    ${p.items.length?`<div class="lines-wrap"><table class="lines"><thead><tr><th>Perfumy</th><th>Ilość</th><th class="r">Cena za szt.</th><th class="r">Razem</th><th><span class="sr">Usuń</span></th></tr></thead><tbody>
    ${p.items.map((l,i)=>`<tr data-i="${i}"><td><div class="lname">${esc(l.n)}</div><div class="badges">${l.k!=='flakon'?`<span class="b ${l.k==='tester'?'t':'p'}">${TYPES[l.k]}</span>`:''}${l.s?`<span class="b s">+${l.s} zł dopłaty</span>`:''}${missing(l)?'<span class="b x">brak w obecnym katalogu</span>':''}${fragLink(l.n)}</div></td>
      <td><div class="qty"><button data-dq="-1" aria-label="Mniej">−</button><span>${l.q}</span><button data-dq="1" aria-label="Więcej">+</button></div></td>
      <td><div class="pricecell">${l.o!=null?`<button class="reset" data-reset title="Wróć do stawki osoby">auto</button>`:''}<div class="money pricein${l.o!=null?' ov':''}"><input class="in" data-ov inputmode="decimal" value="${unit(p,l)}" aria-label="Cena za sztukę" title="${l.o!=null?'Cena ręczna':'Stawka '+TYPES[l.k].toLowerCase()+(l.s?' + dopłata '+l.s+' zł':'')}"></div></div></td>
      <td class="r" data-ls>${zl(unit(p,l)*l.q)}</td>
      <td class="r"><button class="x" data-rm aria-label="Usuń pozycję">×</button></td></tr>`).join('')}
    </tbody></table></div>`:`<div class="empty" style="border-top:1px solid var(--line)"><strong>${esc(p.name)} nie ma jeszcze perfum</strong>Kliknij pozycję w katalogu, żeby ją dodać.</div>`}
    <div class="pfoot"><span class="hint">${pQty(p)} szt. Zmiana stawki przelicza wszystkie pozycje bez ręcznej ceny.<span class="pprofit" id="pprofit">${profitText(p)}</span></span><span class="tot" id="ptot">${zl(pTot(p))}</span></div>`;
}
function renderCatalog(){
  const words=ui.q.trim().toUpperCase().split(/\s+/).filter(Boolean);
  const list=CAT.filter(i=>(ui.g==='all'||i.g===ui.g)&&(ui.t==='all'||(ui.t==='T'?i.t:ui.t==='P'?i.p:!i.t))&&words.every(w=>i.key.includes(w)));
  const p=person(ui.sel);const inCart=new Map(p?p.items.map(l=>[l.id,l.q]):[]);
  $('#catInfo').textContent=`${list.length} z ${CAT.length}`;
  $('#clist').innerHTML=list.slice(0,ui.limit).map(i=>`<li class="ci"><div><div class="cn">${hl(i.name,ui.q.trim())}</div><div class="badges">${i.t?'<span class="b t">Tester</span>':''}${i.p?'<span class="b p">Sospiro promo</span>':''}${i.s?`<span class="b s">+${i.s} zł</span>`:''}<span class="cp">${GLABEL[i.g]||''}${p?`, dla ${esc(p.name)}: ${zl((num(p.r[i.k])||0)+i.s)}`:''}</span>${fragLink(i.name)}</div></div>
    <button class="addbtn${inCart.has(i.id)?' in-cart':''}" data-add="${esc(i.id)}" ${p?'':'disabled title="Najpierw wybierz osobę"'}>${inCart.has(i.id)?'+1 (×'+inCart.get(i.id)+')':'Dodaj'}</button></li>`).join('')
    +(list.length>ui.limit?`<li><button class="btn more" id="more">Pokaż więcej (${list.length-ui.limit})</button></li>`:'')
    +(!list.length?`<li class="empty"><strong>Nic nie pasuje</strong>Zmień wyszukiwanie lub filtr.</li>`:'');
}
function renderFilters(){
  const g=[['all','Wszystkie'],['D','Damskie'],['M','Męskie'],['U','Unisex'],['Z','Zestawy']];
  const t=[['all','Flakony i testery'],['F','Tylko flakony'],['T','Tylko testery'],['P','Sospiro promo']];
  $('#gf').innerHTML=g.map(([k,v])=>`<button class="chip${ui.g===k?' on':''}" data-g="${k}" aria-pressed="${ui.g===k}">${v}</button>`).join('');
  $('#tf').innerHTML=t.map(([k,v])=>`<button class="chip${ui.t===k?' on':''}" data-t="${k}" aria-pressed="${ui.t===k}">${v}</button>`).join('');
}
function renderAll(){renderTally();renderPeople();renderDefaults();renderPerson();renderFilters();renderCatalog();}
function refreshNumbers(){renderTally();renderPeople();renderCatalog();const p=person(ui.sel);if(!p)return;
  document.querySelectorAll('#personPanel tr[data-i]').forEach(tr=>{const l=p.items[+tr.dataset.i];if(!l)return;tr.querySelector('[data-ls]').textContent=zl(unit(p,l)*l.q);const inp=tr.querySelector('[data-ov]');if(l.o==null&&document.activeElement!==inp)inp.value=unit(p,l)});
  const t=$('#ptot');if(t)t.textContent=zl(pTot(p));const pr=$('#pprofit');if(pr)pr.innerHTML=profitText(p);}

/* ---------- zdarzenia ---------- */
function select(id){ui.sel=id;ui.fresh.delete(id);renderAll()}
$('#addPerson').addEventListener('submit',e=>{e.preventDefault();const n=$('#newName').value.trim();if(!n)return;$('#newName').value='';addPerson(n);});
$('#people').addEventListener('click',e=>{const pb=e.target.closest('[data-paid]');if(pb){const p=person(pb.dataset.paid);p.paid=!p.paid;saveMeta(p);renderAll();return}
  const li=e.target.closest('.person');if(li)select(li.dataset.id)});
$('#people').addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('.person'))select(e.target.dataset.id)});
$('#defRates').addEventListener('input',e=>{const k=e.target.dataset.def;if(!k)return;S.settings.rates[k]=e.target.value;
  // osoby bez własnych stawek (świeże zamówienia ze strony) idą za domyślnymi
  S.people.forEach(p=>{if(!p.hasMeta)p.r[k]=e.target.value});saveSettings();refreshNumbers()});
$('#whRates').addEventListener('input',e=>{const k=e.target.dataset.wh;if(!k)return;S.settings[k]=e.target.value;saveSettings();refreshNumbers()});
$('#clearAll').addEventListener('click',async()=>{if(!S.people.length)return;
  if(!confirm(`Usunąć wszystkie zamówienia (${S.people.length})? Tego nie da się cofnąć. Zrób to po złożeniu zamówienia w hurtowni.`))return;
  const ids=S.people.map(p=>p.id);ids.forEach(dropPending);
  try{for(const id of ids)await api('/api/admin/order?id='+id,{method:'DELETE'});S.people=[];ui.sel=null;renderAll();toast('Wszystkie zamówienia usunięte')}
  catch(e){toast('Nie wszystko udało się usunąć, odświeżam');load(false)}});

const pp=$('#personPanel');
pp.addEventListener('input',e=>{const p=person(ui.sel);if(!p)return;const t=e.target;
  if(t.id==='pname'){p.name=t.value.trim()||'Bez imienia';saveOrder(p);renderTally();renderPeople();renderCatalog();return}
  if(t.dataset.rate){p.r[t.dataset.rate]=t.value;saveMeta(p);refreshNumbers();return}
  if(t.hasAttribute('data-ov')){const tr=t.closest('tr');const l=p.items[+tr.dataset.i];const v=num(t.value);if(v==null)return;l.o=v;t.parentElement.classList.add('ov');saveMeta(p);refreshNumbers();}});
pp.addEventListener('change',e=>{if(e.target.hasAttribute('data-ov'))renderPerson();});
pp.addEventListener('click',async e=>{const p=person(ui.sel);if(!p)return;const t=e.target.closest('button');if(!t)return;
  if(t.id==='ppaid'){p.paid=!p.paid;saveMeta(p);renderAll();return}
  if(t.id==='pdel'){if(!confirm('Usunąć zamówienie '+p.name+'?'))return;dropPending(p.id);
    try{await api('/api/admin/order?id='+p.id,{method:'DELETE'})}catch(err){toast('Nie udało się usunąć');return}
    S.people=S.people.filter(x=>x!==p);ui.sel=S.people[0]?.id||null;renderAll();return}
  const tr=t.closest('tr');if(!tr)return;const i=+tr.dataset.i;const l=p.items[i];
  if(t.dataset.dq){l.q+= +t.dataset.dq;if(l.q<1){p.items.splice(i,1);if(l.o!=null)saveMeta(p)}saveOrder(p);renderAll();return}
  if(t.hasAttribute('data-rm')){p.items.splice(i,1);saveOrder(p);if(l.o!=null)saveMeta(p);renderAll();return}
  if(t.hasAttribute('data-reset')){l.o=null;saveMeta(p);renderAll();}});

$('#q').addEventListener('input',e=>{ui.q=e.target.value;ui.limit=120;renderCatalog();});
$('#gf').addEventListener('click',e=>{const b=e.target.closest('[data-g]');if(b){ui.g=b.dataset.g;ui.limit=120;renderFilters();renderCatalog()}});
$('#tf').addEventListener('click',e=>{const b=e.target.closest('[data-t]');if(b){ui.t=b.dataset.t;ui.limit=120;renderFilters();renderCatalog()}});
$('#clist').addEventListener('click',e=>{const b=e.target.closest('[data-add]');if(b){const it=CATMAP.get(b.dataset.add);if(it)addItem(it);return}
  if(e.target.id==='more'){ui.limit+=200;renderCatalog()}});

/* link, Telegram */
$('#copyLink').addEventListener('click',async()=>{const link=location.origin+'/';
  try{await navigator.clipboard.writeText(link);toast('Skopiowano: '+link)}catch(e){prompt('Skopiuj link:',link)}});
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

/* aktualizacja katalogu */
$('#updCat').addEventListener('click',()=>$('#catFile').click());
$('#catFile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
  try{const txt=await f.text();const doc=new DOMParser().parseFromString(txt,'text/html');const r=parseCatalog(doc);
    if(r.items.length<10){toast('W tym pliku nie znalazłem katalogu. Wrzuć eksport messages.html z kanału.');return}
    const oldIds=new Set(CAT.map(i=>i.id));
    const next={warehouse:r.warehouse||C.warehouse,items:r.items.map(i=>[i.raw,i.g,i.t?1:0,i.p?1:0])};
    await api('/api/admin/catalog',{method:'PUT',body:JSON.stringify(next)});
    C=next;buildCat();const added=CAT.filter(i=>!oldIds.has(i.id)).length;const gone=[...oldIds].filter(id=>!CATMAP.has(id)).length;
    renderAll();toast(`Katalog zaktualizowany (także na stronie dla klientów): ${CAT.length} pozycji, ${added} nowych, ${gone} zniknęło`);
  }catch(err){if(err.status!==401)toast('Nie udało się zaktualizować katalogu. Sprawdź, czy to eksport HTML z Telegrama.')}});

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
function regen(){const r=buildMsg();$('#msgText').value=r.text;$('#msgHint').textContent=r.total<10&&r.total>0?`Uwaga: ${r.total} szt., minimum w hurtowni to 10.`:'Możesz poprawić tekst przed skopiowaniem.';}
$('#openMsg').addEventListener('click',()=>{fillForm();regen();dlg.showModal();});
$('#closeMsg').addEventListener('click',()=>dlg.close());
dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close()});
$('#msgForm').addEventListener('input',e=>{const k=e.target.dataset.k;if(!k)return;S.settings[k]=e.target.value;saveSettings();regen();if(k in{wf:1,wt:1,ws:1}){renderDefaults();refreshNumbers()}});
$('#regen').addEventListener('click',regen);
$('#copyMsg').addEventListener('click',async()=>{const ta=$('#msgText');try{await navigator.clipboard.writeText(ta.value);toast('Skopiowano wiadomość')}catch(e){ta.select();try{document.execCommand('copy');toast('Skopiowano wiadomość')}catch(_){toast('Zaznacz tekst i skopiuj Ctrl+C')}}});

/* ---------- start ---------- */
async function start(){
  setSync('','Wczytywanie…');
  try{await load(true);ui.loaded=true}
  catch(e){if(e.status!==401)setSync('err','Nie udało się wczytać danych. Odśwież stronę.')}
}
if(KEY)start();else showLogin();
})();
