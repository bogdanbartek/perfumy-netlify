// Wspólne funkcje strony klienta i panelu admina.
// Parser eksportu HTML z Telegrama -> lista perfum
function parseCatalog(doc){
  const norm=s=>s.replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();
  const items=[];const promo=new Set();const seen=new Set();let warehouse='';const dropped=[];
  doc.querySelectorAll('div.text').forEach(div=>{
    const lines=[];let cur='';
    const walk=n=>{
      for(const c of n.childNodes){
        if(c.nodeType===3){cur+=c.nodeValue;}
        else if(c.nodeType===1){
          const t=c.tagName.toLowerCase();
          if(t==='br'){lines.push(cur);cur='';}
          else if(t==='blockquote'||t==='div'||t==='p'){lines.push(cur);cur='';walk(c);lines.push(cur);cur='';}
          else walk(c);
        }
      }
    };
    walk(div);lines.push(cur);
    if(/CENIE PROMOCYJNEJ/i.test(div.textContent)){lines.forEach(x=>{x=norm(x).toUpperCase();if(/\d\s*ML/.test(x))promo.add(x);});return;}
    let gender=null,tester=false;
    for(let raw of lines){
      const l=norm(raw);if(!l)continue;const u=l.toUpperCase();
      if(!warehouse){const m=u.match(/^(MAGAZYN\s+NR\.?\s*\d+)/);if(m)warehouse=m[1];}
      let m;
      if((m=u.match(/^(TESTERY\s+)?(DAMSKIE|MĘSKIE|MESKIE|UNISEX)$/))){tester=!!m[1];gender=m[2][0]==='D'?'D':m[2][0]==='U'?'U':'M';continue;}
      if(/^ZESTAW/.test(u)){gender=/KREM/.test(u)?null:'Z';tester=false;continue;}
      if(!gender)continue;
      if(/OBECNIE BRAK/.test(u))continue;
      if(/^\d+\s*ML\b/.test(u)&&items.length&&items[items.length-1]._open){const prev=items.pop();seen.delete(prev.id);raw=prev.raw+' '+l;}else if(/DEZODORANT|TOREBKA|PROMOCJ|CENIE/.test(u)||(u.match(/[A-ZĄĆĘŁŃÓŚŹŻ]/g)||[]).length<6){dropped.push(l);continue;}else raw=l;
      const R=norm(raw),U=R.toUpperCase();const sm=U.match(/\+\s*(\d+)\s*Z[ŁL]/);const surcharge=sm?+sm[1]:0;
      const name=norm(R.replace(/\+\s*\d+\s*z[łl]/i,' '));
      const id=(tester?'T:':'F:')+name.toUpperCase();
      if(seen.has(id))continue;seen.add(id);
      items.forEach(x=>delete x._open);items.push({id,raw:R,name,g:gender,t:tester,s:surcharge,_open:true});
    }
  });
  items.forEach(x=>{delete x._open;x.p=!x.t&&promo.has(x.name.toUpperCase());});
  return {warehouse,items,dropped};
}

var BRANDS_MULTI=["GIORGIO ARMANI", "PACO RABANNE", "TOM FORD", "CAROLINA HERRERA", "YVES SAINT LAURENT", "JEAN PAUL GAULTIER", "CHRISTIAN DIOR", "DOLCE & GABBANA", "MAISON FRANCIS KURKDJIAN", "HUGO BOSS", "NARCISO RODRIGUEZ", "THIERRY MUGLER", "LOUIS VUITTON", "ROBERTO CAVALLI", "PARFUMS DE MARLY", "VIKTOR & ROLF", "VIKTOR ROLF", "BY KILIAN", "CALVIN KLEIN", "MONT BLANC", "TIZIANA TERENZI", "ESTEE LAUDER", "JIMMY CHOO", "MARC JACOBS", "LE LABO", "MATIERE PREMIERE", "MIU MIU", "THOMAS KOSMALA", "BOTTEGA VENETA", "ISSEY MIYAKE", "VICTORIA SECRET", "MICHAEL KORS", "PHILIPP PLEIN", "ZADIG & VOLTAIRE", "ACQUA DI PARMA", "BYREDO PARFUMS", "COSTUME NATIONAL", "DUCCI GIARDINI", "HAUTE FRAGRANCE COMPANY", "LAMAR BY KAJAL", "JO MALONE", "ORTO PARISI"].sort((a,b)=>b.length-a.length);
function brandOf(name){const u=String(name).toUpperCase();for(const b of BRANDS_MULTI){if(u.startsWith(b+' '))return b==='VIKTOR ROLF'?'VIKTOR & ROLF':b}const w=u.split(' ')[0];return w.startsWith('PENHALIGON')?"PENHALIGON'S":w}
// Musi zgadzać się z expand() w netlify/lib/core.mjs
function expandRow(row){const [raw,g,t,p]=row;const sm=String(raw).toUpperCase().match(/\+\s*(\d+)\s*Z[ŁL]/);
  const name=String(raw).replace(/\+\s*\d+\s*z[łl]/i,' ').replace(/\s+/g,' ').trim();
  const it={id:(t?'T:':'F:')+name.toUpperCase(),raw:String(raw),name,g,t:!!t,p:!!p,s:sm?+sm[1]:0};
  it.k=it.t?'tester':it.p?'sospiro':'flakon';it.key=it.name.toUpperCase();it.brand=brandOf(it.name);return it;}
// Link do wyszukiwarki Fragrantiki: z nazwy z hurtowni wyrzucamy pojemność, stężenie i dopiski typu PREMIUM
function fragQuery(name){return String(name).toUpperCase().replace(/\d+([.,]\d+)?\s*ML/g,' ').replace(/(EDP|EDT|EDC)(?=\s|$|PREMIUM)/g,' ').replace(/\b(PREMIUM|LUX|TESTER|SPRAY)\b/g,' ').replace(/\s+/g,' ').trim().toLowerCase()}
function fragUrl(name){return 'https://www.fragrantica.com/search/?query='+encodeURIComponent(fragQuery(name))}
function fragLink(name){return `<a class="frag" href="${esc(fragUrl(name))}" target="_blank" rel="noopener noreferrer" title="Opis zapachu na Fragrantice (nowa karta)">Fragrantica ↗</a>`}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function hl(name,q){let out=esc(name);if(!q)return out;q.split(/\s+/).filter(Boolean).forEach(w=>{const re=new RegExp('('+esc(w).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+')','ig');out=out.replace(re,'<mark>$1</mark>')});return out}
var GLABEL={D:'Damskie',M:'Męskie',U:'Unisex',Z:'Zestawy'};
