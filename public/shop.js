'use strict';
(function(){
const $=s=>document.querySelector(s);
const LS_ORDER='perfumy-moje-zamowienie', LS_DRAFT='perfumy-koszyk', LS_REF='perfumy-od';
const lsGet=k=>{try{const v=localStorage.getItem(k);return v?JSON.parse(v):null}catch(e){return null}};
const lsSet=(k,v)=>{try{v==null?localStorage.removeItem(k):localStorage.setItem(k,JSON.stringify(v))}catch(e){}};

let CAT=[],CATMAP=new Map();
let cart=[];                 // [{id,n,k,q}]
let mine=lsGet(LS_ORDER);    // {id,token,nick}
let sent=null;               // ostatnia wersja zapisana na serwerze (do porównania)
const ui={q:'',g:'all',brand:'',limit:100,busy:false};
// link od wspólnika, np. /?od=Adi: zapamiętujemy, żeby zamówienie trafiło do właściwej osoby w panelu
const refParam=(new URLSearchParams(location.search).get('od')||'').trim().slice(0,30);
if(refParam)lsSet(LS_REF,refParam);
const ref=refParam||lsGet(LS_REF)||'';

const qty=()=>cart.reduce((a,l)=>a+l.q,0);
const plural=n=>n===1?'sztuka':(n%10>=2&&n%10<=4&&(n%100<12||n%100>14))?'sztuki':'sztuk';
const sig=items=>items.map(l=>l.id+'='+l.q).sort().join('|');
const dirty=()=>!sent||sig(cart)!==sig(sent.items)||($('#nick').value.trim()!==sent.nick);

let toastT;function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('show');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('show'),3500)}
function saveDraft(){lsSet(LS_DRAFT,{cart,nick:$('#nick').value})}

async function api(path,opts={}){
  const res=await fetch(path,{...opts,headers:{'content-type':'application/json',...(opts.headers||{})}});
  let data=null;try{data=await res.json()}catch(e){}
  if(!res.ok){const err=new Error((data&&data.error)||('http_'+res.status));err.status=res.status;throw err}
  return data;
}

/* ---------- katalog ---------- */
function setCatalog(items){
  CAT=items.map(([name,g,t,n])=>({id:(t?'T:':'F:')+name.toUpperCase(),name,g,t:!!t,nw:!!n,k:t?'tester':'flakon',key:name.toUpperCase(),brand:brandOf(name)}));
  CAT.sort((a,b)=>a.brand.localeCompare(b.brand,'pl')||(a.t-b.t)||a.name.localeCompare(b.name,'pl'));
  CATMAP=new Map(CAT.map(i=>[i.id,i]));
  const brands=[...new Set(CAT.map(i=>i.brand))].sort((a,b)=>a.localeCompare(b,'pl'));
  $('#brand').innerHTML='<option value="">Wszystkie marki</option>'+brands.map(b=>`<option>${esc(b)}</option>`).join('');
}

function renderFilters(){
  const g=[['all','Wszystkie'],['D','Damskie'],['M','Męskie'],['U','Unisex'],['T','Testery']];
  if(CAT.some(i=>i.nw))g.push(['N','Nowości']);
  $('#gf').innerHTML=g.map(([k,v])=>`<button class="chip${ui.g===k?' on':''}" data-g="${k}" aria-pressed="${ui.g===k}">${v}</button>`).join('');
}
function renderCatalog(){
  const words=ui.q.trim().toUpperCase().split(/\s+/).filter(Boolean);
  const list=CAT.filter(i=>(ui.g==='all'||(ui.g==='T'?i.t:ui.g==='N'?i.nw:i.g===ui.g))&&(!ui.brand||i.brand===ui.brand)&&words.every(w=>i.key.includes(w)));
  const inCart=new Map(cart.map(l=>[l.id,l.q]));
  $('#catInfo').textContent=list.length===CAT.length?`${CAT.length} zapachów w katalogu`:`Pasuje ${list.length} z ${CAT.length}`;
  let html='',prevBrand=null;
  for(const i of list.slice(0,ui.limit)){
    if(i.brand!==prevBrand&&!words.length){html+=`<li class="bh">${esc(i.brand)}</li>`;prevBrand=i.brand}
    const q=inCart.get(i.id)||0;
    html+=`<li class="ci${q?' on':''}"><div><div class="cn">${hl(i.name,ui.q.trim())}</div><div class="badges">${i.nw?'<span class="b n">Nowość</span>':''}${i.t?'<span class="b t">Tester</span>':''}<span class="cp">${GLABEL[i.g]||''}</span>${fragLink(i.name)}</div></div>
      ${q?`<div class="qty" data-id="${esc(i.id)}"><button data-dq="-1" aria-label="Mniej">−</button><span>${q}</span><button data-dq="1" aria-label="Więcej">+</button></div>`
         :`<button class="addbtn" data-add="${esc(i.id)}">Dodaj</button>`}</li>`;
  }
  if(list.length>ui.limit)html+=`<li><button class="btn more" id="more">Pokaż więcej (${list.length-ui.limit})</button></li>`;
  if(!list.length)html+=`<li class="empty"><strong>Nic nie pasuje</strong>Spróbuj innej nazwy albo wyczyść filtry.</li>`;
  $('#clist').innerHTML=html;
}

/* ---------- koszyk ---------- */
function setQty(id,q){
  const i=cart.findIndex(l=>l.id===id);
  if(q<=0){if(i>=0)cart.splice(i,1)}
  else if(i>=0)cart[i].q=Math.min(50,q);
  else{const it=CATMAP.get(id);if(!it)return;cart.push({id,n:it.name,k:it.k,q:1})}
  saveDraft();renderCart();renderCatalog();
}
function renderCart(){
  const n=qty();
  $('#cartList').innerHTML=cart.length?cart.map(l=>`<li class="cl"><div class="cl-n">${esc(l.n)}${l.k==='tester'?' <span class="b t">Tester</span>':''}${CATMAP.size&&!CATMAP.has(l.id)?' <span class="b x">brak w katalogu</span>':''} ${fragLink(l.n)}</div>
      <div class="qty" data-id="${esc(l.id)}"><button data-dq="-1" aria-label="Mniej">−</button><span>${l.q}</span><button data-dq="1" aria-label="Więcej">+</button></div></li>`).join('')
    :`<li class="empty cart-empty"><strong>Pusto</strong>Kliknij „Dodaj” przy zapachu, który chcesz.</li>`;
  const existing=!!(mine&&mine.id);
  $('#sendBtn').textContent=existing?'Zapisz zmiany':'Wyślij zamówienie';
  $('#sendBtn').disabled=ui.busy||!n;
  $('#cartExtra').hidden=!existing;
  $('#sendHint').textContent=!n?'':existing&&!dirty()?'Zamówienie jest aktualne.':`${n} ${plural(n)} w zamówieniu.`;
  const bar=$('#barBottom');bar.hidden=!n&&!existing;
  $('#barText').textContent=n?`${n} ${plural(n)}`:'Twoje zamówienie';
}
function openCart(){$('#cart').classList.add('open');document.body.classList.add('sheet');$('#cartClose').focus()}
function closeCart(){$('#cart').classList.remove('open');document.body.classList.remove('sheet')}

function renderBanner(text,kind){const b=$('#banner');if(!text){b.hidden=true;return}b.hidden=false;b.className='banner'+(kind?' '+kind:'');b.textContent=text}

function showDone(order){
  $('#doneTitle').textContent=`Dzięki, ${order.nick}!`;
  const n=order.items.reduce((a,l)=>a+l.q,0);
  $('#doneText').textContent=`Zamówienie zapisane: ${n} ${plural(n)}. Odezwę się w sprawie ceny i odbioru.`;
  $('#doneList').innerHTML=order.items.map(l=>`<li class="cl"><div class="cl-n">${esc(l.n)}${l.k==='tester'?' <span class="b t">Tester</span>':''}</div><span class="cl-q">${l.q} szt.</span></li>`).join('');
  closeCart();$('#done').hidden=false;document.body.classList.add('sheet');
  $('#doneEdit').focus();
}
function hideDone(){$('#done').hidden=true;document.body.classList.remove('sheet')}

function resetForOther(){
  mine=null;sent=null;cart=[];lsSet(LS_ORDER,null);lsSet(LS_DRAFT,null);
  $('#nick').value='';renderBanner('');hideDone();closeCart();renderCart();renderCatalog();
  window.scrollTo({top:0});$('#q').focus();
}

/* ---------- zdarzenia ---------- */
$('#q').addEventListener('input',e=>{ui.q=e.target.value;ui.limit=100;renderCatalog()});
$('#brand').addEventListener('change',e=>{ui.brand=e.target.value;ui.limit=100;renderCatalog()});
$('#gf').addEventListener('click',e=>{const b=e.target.closest('[data-g]');if(b){ui.g=b.dataset.g;ui.limit=100;renderFilters();renderCatalog()}});
function qtyClick(e){
  const add=e.target.closest('[data-add]');if(add){setQty(add.dataset.add,1);return}
  const d=e.target.closest('[data-dq]');if(d){const box=d.closest('.qty');const l=cart.find(x=>x.id===box.dataset.id);setQty(box.dataset.id,(l?l.q:0)+(+d.dataset.dq));return}
  if(e.target.id==='more'){ui.limit+=200;renderCatalog()}
}
$('#clist').addEventListener('click',qtyClick);
$('#cartList').addEventListener('click',qtyClick);
$('#barOpen').addEventListener('click',openCart);
$('#cartClose').addEventListener('click',closeCart);
document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeCart()}});
$('#nick').addEventListener('input',()=>{saveDraft();renderCart()});

$('#sendForm').addEventListener('submit',async e=>{
  e.preventDefault();if(ui.busy)return;
  const nick=$('#nick').value.trim();
  if(!nick){$('#nick').focus();toast('Wpisz nick, żebym wiedział, czyje to zamówienie.');return}
  if(!cart.length)return;
  ui.busy=true;renderCart();$('#sendBtn').textContent='Wysyłanie…';
  try{
    const r=await api('/api/order',{method:'POST',body:JSON.stringify({id:mine?.id,token:mine?.token,nick,items:cart.map(l=>({id:l.id,q:l.q})),ref,website:$('#website').value})});
    if(!r||!r.id){toast('Zamówienie odrzucone.');return}
    mine={id:r.id,token:r.token,nick};lsSet(LS_ORDER,mine);
    sent=r.order;cart=r.order.items.map(l=>({...l}));lsSet(LS_DRAFT,null);
    renderBanner(`Masz zapisane zamówienie jako ${nick}. Możesz je tu zmienić w każdej chwili.`);
    showDone(r.order);
  }catch(err){
    if(err.status===404){mine=null;sent=null;lsSet(LS_ORDER,null);toast('Poprzednie zamówienie zostało usunięte. Kliknij jeszcze raz, żeby wysłać nowe.')}
    else if(err.message==='empty')toast('Koszyk jest pusty.');
    else if(err.status===429)toast('Za dużo zamówień naraz. Napisz bezpośrednio.');
    else toast('Nie udało się wysłać. Sprawdź internet i spróbuj ponownie.');
  }finally{ui.busy=false;renderCart();renderCatalog()}
});

$('#cancelOrder').addEventListener('click',async()=>{
  if(!mine||!confirm('Anulować całe zamówienie?'))return;
  try{await api('/api/order',{method:'DELETE',body:JSON.stringify({id:mine.id,token:mine.token})})}catch(err){if(err.status!==404){toast('Nie udało się anulować. Spróbuj ponownie.');return}}
  const nick=mine.nick;resetForOther();$('#nick').value=nick;toast('Zamówienie anulowane.');
});
$('#newOrder').addEventListener('click',()=>{if(dirty()&&cart.length&&!confirm('Masz niezapisane zmiany. Zacząć nowe zamówienie dla innej osoby?'))return;resetForOther()});
$('#doneNew').addEventListener('click',resetForOther);
$('#doneEdit').addEventListener('click',()=>{hideDone();openCart()});
$('#done').addEventListener('click',e=>{if(e.target.id==='done')hideDone()});

/* ---------- start ---------- */
async function boot(){
  renderFilters();
  const draft=lsGet(LS_DRAFT);
  if(draft){cart=Array.isArray(draft.cart)?draft.cart.filter(l=>l&&l.id&&l.q>0):[];$('#nick').value=draft.nick||''}
  renderCart();
  try{setCatalog((await api('/api/catalog')).items||[]);renderFilters()}
  catch(e){console.error(e);$('#catInfo').textContent='Nie udało się wczytać katalogu. Odśwież stronę.';return}
  if(mine&&mine.id){
    try{
      const o=await api(`/api/order?id=${encodeURIComponent(mine.id)}&token=${encodeURIComponent(mine.token)}`);
      sent=o;
      if(!draft||!draft.cart||!draft.cart.length){cart=o.items.map(l=>({...l}));$('#nick').value=o.nick}
      else if(!$('#nick').value)$('#nick').value=o.nick;
      renderBanner(`Masz zapisane zamówienie jako ${o.nick}. Możesz je tu zmienić w każdej chwili.`);
    }catch(err){
      if(err.status===404){mine=null;lsSet(LS_ORDER,null);renderBanner('Twoje poprzednie zamówienie zostało zamknięte. Możesz złożyć nowe.','info')}
    }
  }
  renderCart();renderCatalog();
}
boot();
})();
