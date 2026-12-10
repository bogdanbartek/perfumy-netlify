// Wspólne funkcje strony klienta i panelu admina.

/* ---------- katalog: z linii tekstu (Telegram, Excel) do listy perfum ---------- */
const GENDER_RE=/^(TESTERY\s+)?(DAMSKIE|MĘSKIE|MESKIE|UNISEX)$/;
// bloki: [{lines:[...], promo:bool}]; promo = lista perfum "w cenie promocyjnej" (Sospiro), oznacza flakony o tej samej nazwie
function parseBlocks(blocks,defGender){
  const norm=s=>String(s).replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();
  const items=[];const promo=new Set();const seen=new Set();let warehouse='';const dropped=[];
  blocks.forEach(b=>{
    if(b.promo){b.lines.forEach(x=>{x=norm(x).toUpperCase();if(/\d\s*ML/.test(x))promo.add(x);});return;}
    let gender=defGender||null,tester=false;
    for(let raw of b.lines){
      const l=norm(raw);if(!l)continue;const u=l.toUpperCase();
      if(!warehouse){const m=u.match(/^(MAGAZYN\s+NR\.?\s*\d+)/);if(m)warehouse=m[1];}
      let m;
      if((m=u.match(GENDER_RE))){tester=!!m[1];gender=m[2][0]==='D'?'D':m[2][0]==='U'?'U':'M';continue;}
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
// Parser eksportu HTML z Telegrama -> lista perfum
function parseCatalog(doc){
  const blocks=[];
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
    blocks.push({lines,promo:/CENIE PROMOCYJNEJ/i.test(div.textContent)});
  });
  return parseBlocks(blocks);
}

/* ---------- katalog z Excela (.xlsx) albo CSV ---------- */
// Czytnik .xlsx bez bibliotek: plik to ZIP z XML-ami, rozpakowujemy go wbudowanym DecompressionStream.
async function unzip(buf,want){
  const v=new DataView(buf),u8=new Uint8Array(buf),out={};
  let e=-1;for(let i=buf.byteLength-22;i>=Math.max(0,buf.byteLength-66000);i--){if(v.getUint32(i,true)===0x06054b50){e=i;break}}
  if(e<0)throw new Error('not_zip');
  const n=v.getUint16(e+10,true);let p=v.getUint32(e+16,true);const dec=new TextDecoder();
  for(let k=0;k<n;k++){
    if(v.getUint32(p,true)!==0x02014b50)throw new Error('bad_zip');
    const method=v.getUint16(p+10,true),csize=v.getUint32(p+20,true),nl=v.getUint16(p+28,true),xl=v.getUint16(p+30,true),cl=v.getUint16(p+32,true),off=v.getUint32(p+42,true);
    const name=dec.decode(u8.subarray(p+46,p+46+nl));p+=46+nl+xl+cl;
    if(!want(name))continue;
    const start=off+30+v.getUint16(off+26,true)+v.getUint16(off+28,true);const data=u8.subarray(start,start+csize);
    if(method===0)out[name]=dec.decode(data);
    else if(method===8){const ds=new DecompressionStream('deflate-raw');const w=ds.writable.getWriter();w.write(data);w.close();out[name]=dec.decode(await new Response(ds.readable).arrayBuffer())}
  }
  return out;
}
// -> [{name, rows:[[tekst komórki,...]]}]
async function readXlsx(buf){
  const f=await unzip(buf,n=>/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(n));
  const xml=s=>new DOMParser().parseFromString(s,'application/xml');
  const all=(el,tag)=>[...el.getElementsByTagNameNS('*',tag)];
  const txt=el=>all(el,'t').filter(t=>!t.parentNode||t.parentNode.localName!=='rPh').map(t=>t.textContent).join('');
  if(!f['xl/workbook.xml'])throw new Error('not_xlsx');
  const shared=f['xl/sharedStrings.xml']?all(xml(f['xl/sharedStrings.xml']),'si').map(txt):[];
  const rels={};if(f['xl/_rels/workbook.xml.rels'])all(xml(f['xl/_rels/workbook.xml.rels']),'Relationship').forEach(r=>{rels[r.getAttribute('Id')]=r.getAttribute('Target')});
  const col=ref=>{const m=/^([A-Z]+)/.exec(ref||'');if(!m)return -1;let c=0;for(const ch of m[1])c=c*26+ch.charCodeAt(0)-64;return c-1};
  return all(xml(f['xl/workbook.xml']),'sheet').map(s=>{
    const rid=s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id')||s.getAttribute('r:id');
    let tg=rels[rid]||'';tg=tg.replace(/^\/?xl\//,'').replace(/^\//,'');const doc=f['xl/'+tg];
    const rows=[];if(doc)all(xml(doc),'row').forEach(r=>{const row=[];let next=0;
      all(r,'c').forEach(c=>{let i=col(c.getAttribute('r'));if(i<0)i=next;next=i+1;const t=c.getAttribute('t');const vEl=all(c,'v')[0];const v=vEl?vEl.textContent:'';
        row[i]=t==='s'?(shared[+v]??''):t==='inlineStr'?txt(c):t==='b'?(v==='1'?'TAK':''):v});
      rows.push(Array.from(row,x=>x==null?'':String(x).trim()))});
    return {name:s.getAttribute('name')||'',rows};
  });
}
function parseCsv(text){
  text=text.replace(/^\ufeff/,'');const first=text.split(/\r?\n/)[0]||'';
  const sep=(first.match(/;/g)||[]).length>(first.match(/,/g)||[]).length?';':first.includes('\t')?'\t':',';
  const rows=[];let row=[],cur='',q=false;
  for(let i=0;i<text.length;i++){const ch=text[i];
    if(q){if(ch==='"'){if(text[i+1]==='"'){cur+='"';i++}else q=false}else cur+=ch;continue}
    if(ch==='"')q=true;else if(ch===sep){row.push(cur.trim());cur=''}else if(ch==='\n'||ch==='\r'){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(cur.trim());rows.push(row);row=[];cur=''}else cur+=ch}
  if(cur||row.length){row.push(cur.trim());rows.push(row)}
  return [{name:'',rows}];
}
// Arkusz -> katalog. Dwa układy:
//  1) tabela z nagłówkiem (Nazwa / Marka / Płeć / Tester / Sospiro / Dopłata / Pojemność / Dostępność...)
//  2) lista jak na Telegramie: w jednej kolumnie nagłówki DAMSKIE, MĘSKIE, TESTERY MĘSKIE... i pod nimi perfumy
function catalogFromSheets(sheets){
  const genderOf=v=>{const u=String(v||'').toUpperCase();
    if(/ZESTAW|\bSET\b/.test(u))return 'Z';if(/UNISEX|\bU\b/.test(u))return 'U';
    if(/DAMSK|KOBIE|WOMEN|FEMALE|\bDLA NIEJ\b|^D$|^K$|^W$/.test(u))return 'D';if(/MĘSK|MESK|MĘŻCZ|MEZCZ|\bMEN\b|\bMALE\b|\bDLA NIEGO\b|^M$/.test(u))return 'M';return null};
  const yes=v=>/^(TAK|T|X|1|YES|Y|TRUE|PRAWDA|✓|✔|V)$/i.test(String(v||'').trim());
  const H={name:/^(NAZWA|PRODUKT|PERFUM|ZAPACH|NAME|PRODUCT|TOWAR|ARTYKU|ASORTYMENT|MODEL)/,brand:/^(MARKA|BRAND|PRODUCENT)/,gender:/^(PŁEĆ|PLEC|DLA|KATEGORIA|GENDER|SEKCJA|GRUPA)/,
    tester:/TESTER/,promo:/SOSPIRO|PROMO/,sur:/DOPŁ|DOPL|SURCHARGE|NADP/,vol:/POJEMN|OBJĘT|OBJET|^ML$|VOLUME/,conc:/STĘŻ|STEZ|KONCENTR|^RODZAJ$|^TYP$/,stock:/DOSTĘPN|DOSTEPN|STAN|ILOŚĆ|ILOSC|^MAGAZYN$|STOCK/};
  const all={warehouse:'',items:[],dropped:[],mode:''};const seen=new Set();
  const push=it=>{if(seen.has(it.id))return;seen.add(it.id);all.items.push(it)};
  for(const sh of sheets){
    const rows=sh.rows.filter(r=>r.some(Boolean));if(!rows.length)continue;
    const shU=sh.name.toUpperCase().trim();const shG=genderOf(shU),shT=/TESTER/.test(shU);
    // szukamy wiersza nagłówka w pierwszych 15 wierszach
    let hi=-1,cols=null;
    for(let i=0;i<Math.min(15,rows.length)&&hi<0;i++){const c={};rows[i].forEach((v,j)=>{const u=String(v).toUpperCase().trim();if(!u||u.length>40)return;for(const k in H)if(c[k]==null&&H[k].test(u)){c[k]=j;break}});
      if(c.name!=null&&Object.keys(c).length>=2||c.name!=null&&/^(NAZWA|NAME|PRODUKT|PRODUCT)/.test(String(rows[i][c.name]).toUpperCase().trim()))hi=i,cols=c}
    if(cols){
      all.mode=all.mode||'tabela';let secG=null,secT=false;
      if(!all.warehouse)rows.slice(0,hi).some(r=>r.some(v=>{const m=String(v).toUpperCase().match(/MAGAZYN\s+NR\.?\s*\d+/);if(m)all.warehouse=m[0];return !!m}));
      for(const r of rows.slice(hi+1)){
        const cell=k=>cols[k]==null?'':String(r[cols[k]]??'').trim();
        const filled=r.filter(Boolean);
        let name=cell('name');
        // wiersz-nagłówek sekcji w środku tabeli, np. "TESTERY DAMSKIE"
        if(filled.length===1){const u=filled[0].toUpperCase().trim();const m=u.match(GENDER_RE);if(m){secG=m[2][0]==='D'?'D':m[2][0]==='U'?'U':'M';secT=!!m[1];continue}if(/^ZESTAW/.test(u)){secG='Z';secT=false;continue}}
        if(!name){if(filled.length)all.dropped.push(filled.join(' '));continue}
        const st=cell('stock');if(cols.stock!=null&&st&&(/^(0|BRAK|NIE|NIEDOSTĘPN|NIEDOSTEPN)/i.test(st)))continue;
        const U=name.toUpperCase();
        const br=cell('brand');if(br&&!U.startsWith(br.toUpperCase()))name=br+' '+name;
        const vol=cell('vol');if(vol&&!/\d\s*ML/i.test(name))name+=' '+(/^\d+([.,]\d+)?$/.test(vol)?vol+'ML':vol);
        const conc=cell('conc');if(conc&&!/TESTER|SOSPIRO|PROMO/i.test(conc)&&!genderOf(conc)&&!new RegExp('\\b'+conc.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\b','i').test(name))name+=' '+conc;
        const gv=cell('gender'),tv=cell('tester'),pv=cell('promo'),cv=cell('conc');
        const g=genderOf(gv)||secG||shG||(/ZESTAW/.test(U)?'Z':'U');
        const t=(cols.tester!=null&&(yes(tv)||/TESTER/i.test(tv)))||/TESTER/i.test(gv+' '+cv)||secT||shT;
        const p=!t&&((cols.promo!=null&&(yes(pv)||/SOSPIRO|PROMO/i.test(pv)))||/SOSPIRO|PROMO/i.test(gv+' '+cv));
        const sv=cell('sur').replace(',','.').match(/\d+(\.\d+)?/);const s=sv?Math.round(+sv[0]):0;
        let raw=name.replace(/\s+/g,' ').trim().toUpperCase();const sm=raw.toUpperCase().match(/\+\s*(\d+)\s*Z[ŁL]/);
        if(s&&!sm)raw+=` +${s}ZŁ`;
        const surcharge=sm?+sm[1]:s;const nm=raw.replace(/\+\s*\d+\s*z[łl]/i,' ').replace(/\s+/g,' ').trim();
        push({id:(t?'T:':'F:')+nm.toUpperCase(),raw,name:nm,g,t,s:surcharge,p});
      }
      continue;
    }
    // układ jak na Telegramie: każdy wiersz to jedna linia, nazwa arkusza może być nagłówkiem sekcji
    const lines=rows.map(r=>r.filter(Boolean).join(' '));
    const blocks=[];let cur={lines:[],promo:false};const flush=()=>{if(cur.lines.length)blocks.push(cur)};
    if(shG&&GENDER_RE.test(shU))cur.lines.push(shU);
    for(const l of lines){const u=l.toUpperCase().trim();
      if(/CENIE PROMOCYJNEJ/.test(u)){flush();cur={lines:[l],promo:true};continue}
      if(GENDER_RE.test(u)||/^ZESTAW/.test(u)){flush();cur={lines:[l],promo:false};continue}
      cur.lines.push(l)}
    flush();
    let r=parseBlocks(blocks);
    // brak nagłówków sekcji: sama lista nazw, płeć z nazwy arkusza albo unisex
    if(!r.items.length)r=parseBlocks([{lines:(shT?['TESTERY '+({D:'DAMSKIE',M:'MĘSKIE'}[shG]||'UNISEX')]:[]).concat(lines),promo:false}],shG||'U');
    all.mode=all.mode||'lista';all.warehouse=all.warehouse||r.warehouse;all.dropped.push(...r.dropped);r.items.forEach(push);
  }
  return all;
}
// Plik z dysku (File) -> {warehouse, items, dropped, mode}
async function parseCatalogFile(file){
  const n=(file.name||'').toLowerCase();
  if(/\.xlsx$|\.xlsm$/.test(n))return catalogFromSheets(await readXlsx(await file.arrayBuffer()));
  if(/\.xls$/.test(n))throw new Error('xls_old');
  const text=await file.text();
  if(/\.csv$|\.tsv$|\.txt$/.test(n))return catalogFromSheets(parseCsv(text));
  return Object.assign(parseCatalog(new DOMParser().parseFromString(text,'text/html')),{mode:'telegram'});
}

/* ---------- nazwy perfum ---------- */
// Marki z więcej niż jednym słowem (reszta: marka = pierwsze słowo)
var BRANDS_MULTI=['ACQUA DI PARMA','BOTTEGA VENETA','BY KILIAN','BYREDO PARFUMS','CALVIN KLEIN','CAROLINA HERRERA','CHRISTIAN DIOR','COSTUME NATIONAL','DOLCE & GABBANA','DUCCI GIARDINI','ESTEE LAUDER','GIORGIO ARMANI','HAUTE FRAGRANCE COMPANY','HUGO BOSS','ISSEY MIYAKE','ISSEAY MIYAKE','JEAN PAUL GAULTIER','JIMMY CHOO','JO MALONE LONDON','JO MALONE','LAMAR BY KAJAL','LE LABO','LOUIS VUITTON','MAISON FRANCIS KURKDJIAN','MARC JACOBS','MATIERE PREMIERE','MICHAEL KORS','MIU MIU','MONT BLANC','NARCISO RODRIGUEZ','ORTO PARISI','PACO RABANNE','PARFUMS DE MARLY',"PENHALIGON'S",'PHILIPP PLEIN','ROBERTO CAVALLI','THIERRY MUGLER','THOMAS KOSMALA','TIZIANA TERENZI','TOM FORD','VICTORIA SECRET',"VICTORIA'S SECRET",'VIKTOR & ROLF','VIKTOR ROLF','YVES SAINT LAURENT','ZADIG & VOLTAIRE'].sort((a,b)=>b.length-a.length);
var BALIAS={'ISSEAY MIYAKE':'ISSEY MIYAKE','VIKTOR ROLF':'VIKTOR & ROLF','VICTORIA SECRET':"VICTORIA'S SECRET"};
function brandOf(name){const u=String(name).toUpperCase().replace(/[’‘`]/g,"'");for(const b of BRANDS_MULTI){if(u===b||u.startsWith(b+' ')||(b.endsWith("'S")&&u.startsWith(b)))return BALIAS[b]||b}const w=u.split(' ')[0];return w.startsWith('PENHALIGON')?"PENHALIGON'S":w}
const KEEP_UP=new Set(['CK','DKNY','YSL','II','III','IV','VIP','NYC','XS']),LOW_W=new Set(['DE','DI','DU','DES','OF','AND']);
const titleCase=s=>s.split(' ').map((w,i)=>KEEP_UP.has(w)||w.length===1?w:i&&LOW_W.has(w)?w.toLowerCase():w.toLowerCase().replace(/^([^\p{L}\d]*)((?:[ld]')?\p{L})/u,(m,a,b)=>a+b.toUpperCase())).join(' ');
// "CHRISTIAN DIOR SAUVAGE 100ML EDP PREMIUM" -> marka, model, pojemność, rodzaj, dopisek
function splitName(name){
  const u=String(name).toUpperCase().replace(/[’‘`]/g,"'").replace(/\s+/g,' ').trim();
  const br=BRANDS_MULTI.find(b=>u===b||u.startsWith(b+' ')||(b.endsWith("'S")&&u.startsWith(b)))||u.split(' ')[0];
  const rest=u.slice(br.length).trim();let mo=rest,tail='';
  const vm=rest.match(/(\d+(?:[.,]\d+)?)\s*ML\b/),cm=rest.match(/(^|[^A-Z])(ED[PTC]|EXTRAIT|EAU DE (PARFUM|TOILETTE))/);
  if(vm){mo=rest.slice(0,vm.index);tail=rest.slice(vm.index+vm[0].length)}else if(cm){mo=rest.slice(0,cm.index);tail=rest.slice(cm.index)}
  const sq=tail.replace(/\(PUSZKA\)/g,'').replace(/[^A-Z]/g,'');
  const conc=/EXTRAIT/.test(sq)?'Extrait':/EAUDEPARFUM|EDP/.test(sq)?'EDP':/EAUDETOILETTE|EDT/.test(sq)?'EDT':/EDC/.test(sq)?'EDC':/PARFUM/.test(sq)?'Parfum':'';
  const ex=tail.replace(/\bED\s*(\(PUSZKA\))\s*T\b/,'$1').replace(/EAU DE (PARFUM|TOILETTE)|EXTRAIT( DE PARFUM)?|(^|[^A-Z])ED[PTC]/g,'$3 ').replace(/\(\s*/g,' (').replace(/\s+/g,' ').trim();
  mo=mo.replace(/(\s+ML)?[\s,(-]*$/,'').trim();const b=BALIAS[br]||br;
  return {br:titleCase(b),mo:titleCase(mo),vol:vm?vm[1].replace(',','.')+' ml':'',conc,ex:ex&&titleCase(ex),fq:(b+' '+mo).trim()};
}
// klucz do rozpoznania tych samych perfum mimo drobnych zmian zapisu (spacje, PREMIUM, PUSZKA...)
function matchKey(id){return String(id).slice(0,2)+String(id).slice(2).toUpperCase().replace(/PREMIUM|PREMIU\b|\bLUX\b|PUSZKA/g,'').replace(/[^A-Z0-9&ĄĆĘŁŃÓŚŹŻ]/g,'')}
// Musi zgadzać się z expand() w netlify/lib/core.mjs
function expandRow(row){const [raw,g,t,p]=row;const sm=String(raw).toUpperCase().match(/\+\s*(\d+)\s*Z[ŁL]/);
  const name=String(raw).replace(/\+\s*\d+\s*z[łl]/i,' ').replace(/\s+/g,' ').trim();
  const it={id:(t?'T:':'F:')+name.toUpperCase(),raw:String(raw),name,g,t:!!t,p:!!p,s:sm?+sm[1]:0};
  it.k=it.t?'tester':it.p?'sospiro':'flakon';it.brand=brandOf(it.name);return it;}
// Link do wyszukiwarki Fragrantiki: z nazwy z hurtowni wyrzucamy pojemność, stężenie i dopiski typu PREMIUM
function fragQuery(name){return String(name).toUpperCase().replace(/\d+([.,]\d+)?\s*ML/g,' ').replace(/(EDP|EDT|EDC)(?=\s|$|PREMIUM)/g,' ').replace(/\b(PREMIUM|LUX|TESTER|SPRAY)\b/g,' ').replace(/\s+/g,' ').trim().toLowerCase()}
function fragUrl(name){return 'https://www.fragrantica.com/search/?query='+encodeURIComponent(fragQuery(name))}
function fragLink(name){return `<a class="frag" href="${esc(fragUrl(name))}" target="_blank" rel="noopener noreferrer" title="Opis zapachu na Fragrantice (nowa karta)">Fragrantica ↗</a>`}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function hl(name,q){let out=esc(name);if(!q)return out;q.split(/\s+/).filter(Boolean).forEach(w=>{const re=new RegExp('('+esc(w).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+')','ig');out=out.replace(re,'<mark>$1</mark>')});return out}
var GLABEL={D:'Damskie',M:'Męskie',U:'Unisex',Z:'Zestawy'};
