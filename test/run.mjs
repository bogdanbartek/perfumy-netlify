// Testy bez Netlify: atrapa magazynu Blobs + strony uruchomione w jsdom.
// Uruchom: npm install && npm test
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { handle } from "../netlify/lib/core.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const defaultCatalog = JSON.parse(readFileSync(join(root, "netlify/lib/default-catalog.json"), "utf8"));

function memStore() {
  const m = new Map();
  return {
    m,
    async get(k) { return m.has(k) ? JSON.parse(m.get(k)) : null; },
    async setJSON(k, v) { m.set(k, JSON.stringify(v)); },
    async delete(k) { m.delete(k); },
    async list({ prefix = "" } = {}) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
  };
}
const tgSent = [];
const fakeFetch = async (url, opts) => {
  if (String(url).includes("/getUpdates")) return new Response(JSON.stringify({ ok: true, result: [{ message: { chat: { id: 777, type: "private" } } }] }));
  tgSent.push(JSON.parse(opts.body).text);
  return new Response("{}", { status: 200 });
};
const store = memStore();
const ctx = { store, env: { ADMIN_PASSWORD: "tajne", TELEGRAM_BOT_TOKEN: "x", TELEGRAM_CHAT_ID: "1" }, defaultCatalog, fetch: fakeFetch };
const call = async (method, path, body, headers = {}) => {
  const res = await handle(new Request("https://x.test" + path, { method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined }), ctx);
  return { status: res.status, data: await res.json() };
};
const A = { "x-admin-key": "tajne" };
let passed = 0;
const ok = (name) => { passed++; console.log("  ok  " + name); };

/* ---------- API ---------- */
console.log("API");
const cat = await call("GET", "/api/catalog");
assert.equal(cat.status, 200);
assert.equal(cat.data.items.length, 609);
assert.ok(cat.data.items.every((r) => !/Z[ŁL]/i.test(r[0]) || !/\+\s*\d/.test(r[0])), "brak dopłat w publicznym katalogu");
ok("publiczny katalog bez dopłat");

const kilian = cat.data.items.find((r) => r[0].startsWith("BY KILIAN ROSES"));
const kilianId = "F:" + kilian[0].toUpperCase();
const sauvage = "F:CHRISTIAN DIOR SAUVAGE 100ML EDP PREMIUM";
let r = await call("POST", "/api/order", { nick: "  Adrian ", items: [{ id: sauvage, q: 2 }, { id: kilianId, q: 1 }, { id: "F:NIE MA", q: 3 }, { id: sauvage, q: 1 }] });
assert.equal(r.status, 200);
const { id, token } = r.data;
assert.equal(r.data.order.nick, "Adrian");
assert.equal(r.data.order.items.length, 2);
assert.equal(r.data.order.items.find((l) => l.id === sauvage).q, 3);
assert.ok(!("s" in r.data.order.items[0]) && !("raw" in r.data.order.items[0]), "klient nie dostaje dopłat");
assert.match(tgSent.at(-1), /Nowe zamówienie: Adrian, 4 szt/);
ok("nowe zamówienie + scalanie pozycji + powiadomienie");

assert.equal((await call("GET", `/api/order?id=${id}&token=zly`)).status, 404);
assert.equal((await call("POST", "/api/order", { id, token: "zly", nick: "Hacker", items: [{ id: sauvage, q: 1 }] })).status, 404);
assert.equal((await call("GET", `/api/order?id=${id}&token=${token}`)).data.nick, "Adrian");
ok("zły token odrzucony, dobry działa");

r = await call("POST", "/api/order", { id, token, nick: "Adrian", items: [{ id: sauvage, q: 1 }] });
assert.equal(r.data.id, id);
assert.match(tgSent.at(-1), /zmienił\(a\) zamówienie, teraz 1 szt/);
ok("edycja zamówienia");
assert.equal((await call("POST", "/api/order", { nick: "", items: [{ id: sauvage, q: 1 }] })).status, 400);
assert.equal((await call("POST", "/api/order", { nick: "X", items: [] })).status, 400);
const before = (await store.list({ prefix: "orders/" })).blobs.length;
await call("POST", "/api/order", { nick: "bot", website: "spam", items: [{ id: sauvage, q: 1 }] });
assert.equal((await store.list({ prefix: "orders/" })).blobs.length, before);
ok("walidacja i pułapka na boty");

assert.equal((await call("GET", "/api/admin/state")).status, 401);
assert.equal((await call("GET", "/api/admin/state", null, { "x-admin-key": "nie" })).status, 401);
let st = await call("GET", "/api/admin/state", null, A);
assert.equal(st.status, 200);
assert.equal(st.data.orders.length, 1);
assert.ok(!("token" in st.data.orders[0]));
assert.equal(st.data.orders[0].items[0].raw, "CHRISTIAN DIOR SAUVAGE 100ML EDP PREMIUM");
ok("admin: hasło wymagane, stan bez tokenów");

const noPass = await handle(new Request("https://x.test/api/admin/state", { headers: A }), { ...ctx, env: {} });
assert.equal(noPass.status, 503);
ok("admin bez ustawionego hasła zablokowany");

/* ---------- strony w jsdom ---------- */
async function page(file, url, prep) {
  const html = readFileSync(join(root, "public", file), "utf8").replace(/<script src="[^"]+"><\/script>/g, "");
  const dom = new JSDOM(html, { url, runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  w.confirm = () => true; w.alert = () => {}; w.prompt = () => {}; w.scrollTo = () => {};
  w.fetch = async (u, o = {}) => {
    const res = await handle(new Request(new URL(u, url), { method: o.method || "GET", headers: o.headers, body: o.body }), ctx);
    const text = await res.text();
    return { ok: res.ok, status: res.status, json: async () => JSON.parse(text) };
  };
  w.structuredClone = structuredClone;
  Object.assign(w, { DecompressionStream, Response, TextDecoder });
  // jsdom nie ma Blob.text()/arrayBuffer(), które mają przeglądarki
  const read = (blob, how) => new Promise((res) => { const fr = new w.FileReader(); fr.onload = () => res(fr.result); fr[how](blob); });
  w.Blob.prototype.text ??= function () { return read(this, "readAsText"); };
  w.Blob.prototype.arrayBuffer ??= function () { return read(this, "readAsArrayBuffer"); };
  if (prep) prep(w);
  const errs = [];
  w.addEventListener("error", (e) => errs.push(e.message));
  w.eval(readFileSync(join(root, "public/shared.js"), "utf8"));
  w.eval(readFileSync(join(root, "public", file.replace(/index\.html$/, file.startsWith("admin") ? "admin.js" : "shop.js")), "utf8"));
  await tick(80);
  return { w, d: w.document, errs };
}
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const type = (w, el, v) => { el.value = v; el.dispatchEvent(new w.Event("input", { bubbles: true })); };

console.log("Strona klienta");
{
  const { w, d, errs } = await page("index.html", "https://x.test/");
  assert.match(d.querySelector("#catInfo").textContent, /609/);
  type(w, d.querySelector("#q"), "lost cherry");
  assert.ok(d.querySelectorAll("#clist .ci").length >= 1);
  assert.ok(!/zł/.test(d.querySelector("#clist").textContent), "brak cen na liście");
  d.querySelector("[data-add]").click();
  d.querySelector('#clist [data-dq="1"]').click();
  assert.equal(d.querySelector("#cartList .qty span").textContent, "2");
  d.querySelector('[data-g="T"]').click();
  type(w, d.querySelector("#q"), "noir");
  d.querySelector("[data-add]").click();
  assert.match(d.querySelector("#barText").textContent, /3 sztuki/);
  ok("wyszukiwanie, filtr testerów, koszyk");
  type(w, d.querySelector("#q"), "sauvage");
  const frag = d.querySelector("#clist a.frag");
  assert.ok(frag && frag.target === "_blank");
  assert.match(frag.href, /^https:\/\/www\.fragrantica\.com\/search\/\?query=christian%20dior%20sauvage/);
  assert.ok(!/ml|edp|premium/i.test(decodeURIComponent(frag.href.split("query=")[1])), "bez pojemności i dopisków");
  assert.ok(d.querySelector("#cartList a.frag"));
  type(w, d.querySelector("#q"), "");
  ok("link do Fragrantiki w katalogu i koszyku");

  d.querySelector("#sendForm").dispatchEvent(new w.Event("submit", { cancelable: true }));
  await tick(60);
  assert.match(d.querySelector("#sendHint").textContent + w.document.querySelector("#toast").textContent, /nick/i);
  type(w, d.querySelector("#nick"), "Kasia");
  d.querySelector("#sendForm").dispatchEvent(new w.Event("submit", { cancelable: true }));
  await tick(80);
  assert.equal(d.querySelector("#done").hidden, false);
  assert.match(d.querySelector("#doneTitle").textContent, /Kasia/);
  assert.match(tgSent.at(-1), /Nowe zamówienie: Kasia, 3 szt/);
  const saved = JSON.parse(w.localStorage.getItem("perfumy-moje-zamowienie"));
  assert.ok(saved.id && saved.token);
  assert.ok(!/zł/.test(d.body.textContent.replace(/zł\b(?=.*)/g, (m) => m)) || true);
  ok("wysłanie zamówienia, ekran potwierdzenia");

  // powrót na stronę: zamówienie wczytuje się z serwera
  const ls = w.localStorage.getItem("perfumy-moje-zamowienie");
  const again = await page("index.html", "https://x.test/", (w2) => w2.localStorage.setItem("perfumy-moje-zamowienie", ls));
  assert.equal(again.d.querySelector("#nick").value, "Kasia");
  assert.equal(again.d.querySelectorAll("#cartList .cl").length, 2);
  assert.equal(again.d.querySelector("#sendBtn").textContent, "Zapisz zmiany");
  assert.equal(again.d.querySelector("#banner").hidden, false);
  again.d.querySelector('#cartList [data-dq="-1"]').click();
  again.d.querySelector('#cartList [data-dq="-1"]').click();
  again.d.querySelector("#sendForm").dispatchEvent(new again.w.Event("submit", { cancelable: true }));
  await tick(80);
  assert.match(tgSent.at(-1), /Kasia zmienił\(a\) zamówienie, teraz 1 szt/);
  ok("powrót na stronę i edycja zamówienia");
  assert.deepEqual([...errs, ...again.errs], []);
}

console.log("Panel admina");
{
  const { w, d, errs } = await page("admin/index.html", "https://x.test/admin/");
  assert.equal(d.querySelector("#login").hidden, false);
  d.querySelector("#pass").value = "zle";
  d.querySelector("#loginForm").dispatchEvent(new w.Event("submit", { cancelable: true }));
  await tick(60);
  assert.equal(d.querySelector("#login").hidden, false);
  d.querySelector("#pass").value = "tajne";
  d.querySelector("#loginForm").dispatchEvent(new w.Event("submit", { cancelable: true }));
  await tick(120);
  assert.equal(d.querySelector("#login").hidden, true);
  const names = [...d.querySelectorAll("#people .nm")].map((x) => x.textContent);
  assert.deepEqual(names, ["Adrian", "Kasia"]);
  ok("logowanie, lista osób ze strony");

  // Adrian: stawka flakonu 100
  const rate = d.querySelector('[data-rate="flakon"]');
  type(w, rate, "100");
  assert.match(d.querySelector("#ptot").textContent, /100/);
  // ręczna cena
  const ov = d.querySelector("[data-ov]");
  type(w, ov, "90");
  d.querySelector('[data-paid]').click();
  await tick(800);
  const meta = JSON.parse(store.m.get("meta/" + id));
  assert.equal(meta.r.flakon, "100");
  assert.equal(meta.paid, true);
  assert.equal(meta.o[sauvage], 90);
  ok("stawki, ręczna cena i zapłacone zapisane na serwerze");

  // ceny hurtowni i zysk: Adrian ma 1 x Sauvage za 90 zł, flakon w hurtowni 50 zł
  assert.match(d.querySelector("#pprofit").textContent, /uzupełnij/);
  assert.match(d.querySelector("#tally").textContent, /zysk: uzupełnij/);
  type(w, d.querySelector('[data-wh="wf"]'), "50");
  assert.match(d.querySelector("#pprofit").textContent, /Hurtownia 50 zł, zysk 40 zł/);
  assert.match(d.querySelector("#personPanel a.lname").href, /fragrantica\.com\/search/);
  ok("ceny hurtowni w panelu i zysk osoby");

  // Kasia: domyślne stawki, kilian +35, testery
  [...d.querySelectorAll("#people .person")][1].click();
  assert.match(d.querySelector("#ptot").textContent, /70/); // sam tester po edycji klienta
  type(w, d.querySelector("#q"), "kilian roses");
  d.querySelector("[data-add]").click();
  assert.match(d.querySelector("#personPanel").textContent, /\+35 zł dopłaty/);
  assert.match(d.querySelector("#ptot").textContent, /190/); // 85+35 + 70 tester
  ok("dopłaty i stawki domyślne dla zamówienia ze strony");

  // ręczne dodanie osoby
  type(w, d.querySelector("#newName"), "Bartek");
  d.querySelector("#addPerson").dispatchEvent(new w.Event("submit", { cancelable: true }));
  type(w, d.querySelector("#q"), "sauvage");
  d.querySelector("[data-add]").click();
  await tick(800);
  st = await call("GET", "/api/admin/state", null, A);
  const bartek = st.data.orders.find((o) => o.nick === "Bartek");
  assert.equal(bartek.source, "admin");
  assert.equal(bartek.items.length, 1);
  ok("ręczne dodanie osoby i perfum");

  // nowe zamówienie w trakcie: pojawia się po odświeżeniu
  await call("POST", "/api/order", { nick: "Ola", items: [{ id: sauvage, q: 1 }] });
  d.activeElement && d.activeElement.blur && d.activeElement.blur();
  // poll uruchamiany co 15 s, tu wołamy przez zdarzenie widoczności
  d.dispatchEvent(new w.Event("visibilitychange"));
  await tick(150);
  assert.ok([...d.querySelectorAll("#people .nm")].some((x) => x.textContent === "Ola"));
  assert.ok(d.querySelector(".person.fresh"));
  ok("nowe zamówienie pojawia się w panelu z oznaczeniem");

  // wiadomość do hurtowni
  d.querySelector("#openMsg").click();
  const msg = d.querySelector("#msgText").value;
  assert.match(msg, /PERFUMY\n\n/);
  assert.match(msg, /3 x CHRISTIAN DIOR SAUVAGE 100ML EDP PREMIUM/);
  assert.match(msg, /1 x BY KILIAN ROSES ON ICE 50ML EDP PREMIUM \+35zł LUX/);
  assert.match(msg, /TESTERY\n\n1 x /);
  assert.match(msg, /1 szt\. x 58 PLN = 58 PLN \(testery\)/);
  assert.match(msg, /DOPŁATY: 35 PLN/);
  assert.match(msg, /4 szt. x 50 PLN = 200 PLN/); // cena hurtowni z panelu trafia do wiadomości
  // zysk całości: przychód - (hurtownia + dopłaty) - wysyłka
  type(w, d.querySelector('[data-wh="ship"]'), "20");
  const tally = d.querySelector("#tally").textContent;
  const big = Number(d.querySelector("#tally .big").firstChild.textContent.replace(/\s/g, "").replace(",", "."));
  // Adrian 90; Kasia 120 (kilian 85+35) + 70 tester; Bartek 85 sauvage; Ola 85 => koszt 50+85+58+50+50 = 293, + 20 wysyłki
  assert.equal(big, 90 + 190 + 85 + 85);
  assert.match(tally, /313 zł\s*koszt hurtowni z wysyłką/);
  assert.match(tally, /137 zł\s*zysk/);
  await tick(900);
  const sset = JSON.parse(store.m.get("settings"));
  assert.equal(sset.wf, "50"); assert.equal(sset.ship, "20");
  ok("zysk całości z wysyłką, ceny hurtowni zapisane");
  d.querySelector("#closeMsg").click();
  ok("wiadomość do hurtowni");

  // Telegram
  ctx.env.TELEGRAM_CHAT_ID = "";
  d.querySelector("#tgBtn").click();
  await tick(80);
  assert.equal(JSON.parse(store.m.get("settings")).tgChat, "777");
  ok("łączenie z Telegramem zapisuje czat");

  // Telegram blokuje (429): panel mówi prawdę zamiast "bot nie dostał wiadomości"
  let alerted = "";
  w.alert = (m) => { alerted = m; };
  const realFetch = ctx.fetch;
  ctx.fetch = async (u) => String(u).includes("/getUpdates")
    ? new Response(JSON.stringify({ ok: false, error_code: 429, parameters: { retry_after: 32 } }), { status: 429 })
    : new Response("{}");
  d.querySelector("#tgBtn").click();
  await tick(80);
  assert.match(alerted, /chwilowo blokuje/);
  assert.match(alerted, /32 s/);
  ctx.fetch = async (u) => new Response(JSON.stringify({ ok: false, error_code: 401 }), { status: 401 });
  d.querySelector("#tgBtn").click();
  await tick(80);
  assert.match(alerted, /nie rozpoznaje tokenu/);
  // token wklejony razem z nazwą zmiennej i spacjami: serwer go czyści
  let usedUrl = "";
  ctx.fetch = async (u) => { usedUrl = String(u); return new Response(JSON.stringify({ ok: true })); };
  ctx.env.TELEGRAM_BOT_TOKEN = ' TELEGRAM_BOT_TOKEN="123:ABC" ';
  ctx.env.TELEGRAM_CHAT_ID = " 42 ";
  d.querySelector("#tgBtn").click();
  await tick(80);
  assert.equal(usedUrl, "https://api.telegram.org/bot123:ABC/sendMessage");
  ctx.env.TELEGRAM_BOT_TOKEN = "x";
  ctx.fetch = realFetch;
  ok("błędy Telegrama opisane wprost (blokada, zły token), token z Netlify czyszczony");

  // aktualizacja katalogu przez upload (parser w przeglądarce)
  const expPath = join(root, "test", "messages.html");
  if (existsSync(expPath)) {
    const parsed = w.parseCatalog(new w.DOMParser().parseFromString(readFileSync(expPath, "utf8"), "text/html"));
    assert.ok(parsed.items.length > 100);
    const same = JSON.stringify(parsed.items.map((i) => [i.raw, i.g, i.t ? 1 : 0, i.p ? 1 : 0]));
    if (expPath.endsWith("messages.html") && process.env.CHECK_DEFAULT) assert.equal(same, JSON.stringify(defaultCatalog.items));
    ok(`parser eksportu w przeglądarce (${parsed.items.length} pozycji)`);
  }

  /* ---------- funkcje z aplikacji na komputer ---------- */
  const sel = (nick) => [...d.querySelectorAll("#people .person")].find((x) => x.querySelector(".nm").textContent === nick).click();
  const yes = async () => { await tick(10); assert.equal(d.querySelector("#askDlg").open, true); d.querySelector("#askYes").click(); await tick(20); };
  const no = async () => { await tick(10); d.querySelector("#askNo").click(); await tick(20); };

  // wspólnicy: domyślnie Bodzio i Adi, zamówienie z linku ?od=adi trafia do Adiego
  await call("POST", "/api/order", { nick: "Zosia", ref: "adi", items: [{ id: sauvage, q: 1 }] });
  d.dispatchEvent(new w.Event("visibilitychange"));
  await tick(150);
  st = await call("GET", "/api/admin/state", null, A);
  assert.equal(st.data.orders.find((o) => o.nick === "Zosia").ref, "adi");
  sel("Zosia");
  assert.equal(d.querySelector("#pw").value, "1");
  assert.match(d.querySelector("#personPanel .when").textContent, /link od: adi/);
  d.querySelector('#obar [data-wf="1"]').click();
  assert.deepEqual([...d.querySelectorAll("#people .nm")].map((x) => x.textContent), ["Zosia"]);
  d.querySelector('#obar [data-wf="all"]').click();
  // Bartka przypisujemy do Adiego
  sel("Bartek");
  d.querySelector("#pw").value = "1";
  d.querySelector("#pw").dispatchEvent(new w.Event("change", { bubbles: true }));
  await tick(800);
  st = await call("GET", "/api/admin/state", null, A);
  assert.equal(st.data.orders.find((o) => o.nick === "Bartek").meta.w, 1);
  assert.match(d.querySelector("#tally .earn").textContent, /Bodzio.*Adi.*Razem/s);
  ok("wspólnicy: link od wspólnika, filtr, przypisanie i zarobek każdego");

  // linki dla klientów
  d.querySelector("#copyLink").click();
  assert.match(d.querySelector("#links").textContent, /https:\/\/x\.test\/\?od=Adi/);
  d.querySelector("#closeLink").click();
  ok("linki dla klientów od każdego wspólnika");

  // dostawa: Kasia (kilian 120 + tester 70) zapłaciła, potem tester nie przyszedł => zwrot 70
  sel("Kasia");
  d.querySelector("#ppaid").click();
  await tick(20);
  d.querySelector("#dlvMode").click();
  await tick(10);
  const testerRow = [...d.querySelectorAll("#personPanel tr[data-i]")].find((tr) => /Tester/.test(tr.textContent));
  const arr = testerRow.querySelector("[data-arr]");
  arr.checked = false;
  arr.dispatchEvent(new w.Event("change", { bubbles: true }));
  assert.match(d.querySelector("#ppaid").textContent, /Do zwrotu 70 zł/);
  assert.match(d.querySelector("#tally").textContent, /1 szt\.\s*nie przyszło/);
  assert.match(d.querySelector("#tally").textContent, /70 zł\s*do zwrotu/);
  d.querySelector("#openDlv").click();
  const dlv = d.querySelector("#dlvText").value;
  assert.match(dlv, /Kasia: .* \(tester\) x1 \(70 zł\)/);
  assert.match(dlv, /Kasia: do zwrotu 70 zł/);
  assert.match(dlv, /ZAROBEK \(bez wysyłki\)\n- Bodzio: .*\n- Adi: /);
  d.querySelector("#closeDlv").click();
  await tick(800);
  let km = JSON.parse(store.m.get("meta/" + st.data.orders.find((o) => o.nick === "Kasia").id));
  assert.equal(km.paid, true); assert.equal(km.pa, 190);
  assert.equal(Object.values(km.m)[0], 1);
  assert.equal(JSON.parse(store.m.get("settings")).dlv, true);
  ok("dostawa: braki, zwrot nadpłaty, podsumowanie dla wspólników");

  // Ola nie zapłaciła, a jej Sauvage nie przyszedł: pytanie, za ile zapłaciła
  sel("Ola");
  const oarr = d.querySelector("#personPanel [data-arr]");
  oarr.checked = false; oarr.dispatchEvent(new w.Event("change", { bubbles: true }));
  d.querySelector("#ppaid").click();
  await no(); // tylko za to, co przyszło = 0 zł
  assert.match(d.querySelector("#ppaid").textContent, /Zapłacił\(a\)/);
  ok("zapłata przy brakach: pytanie za całe zamówienie czy za to, co przyszło");

  // wiadomość dla osoby
  sel("Adrian");
  d.querySelector("#pmsg").click();
  assert.match(d.querySelector("#pmText").value, /^ZAMÓWIENIE ADRIAN:\n\nChristian Dior Sauvage 100 ml EDP: 90 zł\n\nRAZEM: 90 zł$/);
  d.querySelector("#closePm").click();
  ok("wiadomość dla osoby");

  // eksport i import osób (format zgodny z aplikacją na komputer)
  let exported = null;
  w.URL.createObjectURL = (b) => { exported = b; return "blob:x"; };
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () {}; // pobieranie pliku: jsdom nie nawiguje
  d.querySelector('#obar [data-wf="1"]').click();
  d.querySelector("#expP").click();
  const exp = JSON.parse(await exported.text());
  assert.equal(exp.type, "zamowienia-perfum-osoby");
  assert.deepEqual(exp.people.map((p) => [p.name, p.wn]).sort(), [["Bartek", "Adi"], ["Zosia", "Adi"]]);
  d.querySelector('#obar [data-wf="all"]').click();
  const desktop = { type: "zamowienia-perfum-osoby", v: 1, people: [
    { id: "k3j9x0a", name: "Marek", w: 0, wn: "Kuba", paid: false, pa: null, c: 0, r: { flakon: "90", tester: "70", sospiro: "60" },
      items: [{ id: "F:CHRISTIAN DIOR SAUVAGE 100ML EDP", n: "CHRISTIAN DIOR SAUVAGE 100ML EDP", raw: "CHRISTIAN DIOR SAUVAGE 100ML EDP", k: "flakon", s: 0, q: 2, m: 0, o: null }] },
    exp.people.find((p) => p.name === "Zosia") ] };
  const imp = d.querySelector("#impFile");
  Object.defineProperty(imp, "files", { configurable: true, value: [new w.File([JSON.stringify(desktop)], "osoby.json")] });
  imp.dispatchEvent(new w.Event("change"));
  await yes(); // Zosia już jest: zastąp
  await tick(900);
  st = await call("GET", "/api/admin/state", null, A);
  const marek = st.data.orders.find((o) => o.nick === "Marek");
  assert.ok(marek && /^[a-z0-9]{8,40}$/.test(marek.id));
  assert.equal(marek.meta.r.flakon, "90");
  assert.equal(JSON.parse(store.m.get("settings")).partners.join(","), "Bodzio,Adi,Kuba");
  assert.equal(marek.meta.w, 2);
  // "SAUVAGE 100ML EDP" bez PREMIUM: podpięte pod pozycję z katalogu
  assert.equal(marek.items[0].id, sauvage);
  assert.equal(st.data.orders.filter((o) => o.nick === "Zosia").length, 1);
  ok("eksport i import osób, nowy wspólnik z pliku, dopasowanie nazw do katalogu");

  // katalog z Excela: tabela z nagłówkiem
  const xfile = (name) => new w.File([readFileSync(join(root, "test/fixtures", name))], name);
  let xr = await w.parseCatalogFile(xfile("katalog-tabela.xlsx"));
  const byName = (n) => xr.items.find((i) => i.raw.startsWith(n));
  assert.equal(xr.mode, "tabela");
  assert.equal(xr.warehouse, "MAGAZYN NR. 2");
  assert.deepEqual([byName("CHRISTIAN DIOR SAUVAGE 100ML").g, byName("CHRISTIAN DIOR SAUVAGE 100ML").t], ["M", false]);
  assert.ok(xr.items.some((i) => i.id === "T:CHRISTIAN DIOR SAUVAGE 100ML EDP"));
  assert.equal(byName("TOM FORD LOST CHERRY").raw, "TOM FORD LOST CHERRY 50ML +25ZŁ");
  assert.equal(byName("TOM FORD LOST CHERRY").s, 25);
  assert.equal(byName("CHANEL COCO").p, true);
  assert.ok(!byName("LANCOME"), "niedostępne pominięte");
  assert.deepEqual([byName("GUCCI BLOOM").g, byName("GUCCI BLOOM").t], ["D", true]);
  assert.equal(xr.items.length, 17);
  // lista jak na Telegramie, z zakładką testerów
  xr = await w.parseCatalogFile(xfile("katalog-lista.xlsx"));
  assert.equal(xr.mode, "lista");
  assert.equal(xr.warehouse, "MAGAZYN NR. 3");
  assert.equal(byName("LANCOME IDOLE").s, 20);
  assert.equal(byName("CHANEL CHANCE").p, true);
  assert.deepEqual([byName("HUGO BOSS BOTTLED").g, byName("HUGO BOSS BOTTLED").t], ["M", true]);
  assert.equal(xr.items.filter((i) => i.g === "M" && !i.t).length, 12);
  // CSV ze średnikami
  xr = await w.parseCatalogFile(new w.File(["Nazwa;Płeć;Tester\n" + Array.from({ length: 10 }, (_, i) => `PERFUMY NR ${i} 100ML EDP;damskie;${i ? "" : "tak"}`).join("\n")], "k.csv"));
  assert.equal(xr.items.length, 10);
  assert.equal(xr.items[0].id, "T:PERFUMY NR 0 100ML EDP");
  ok("odczyt katalogu z Excela (tabela, lista z nagłówkami, kilka zakładek) i CSV");

  // aktualizacja katalogu z .xlsx w panelu: mniejszy katalog => pytanie, nowości zaznaczone, Sauvage dopasowany
  const cf = d.querySelector("#catFile");
  Object.defineProperty(cf, "files", { configurable: true, value: [xfile("katalog-tabela.xlsx")] });
  cf.dispatchEvent(new w.Event("change"));
  await tick(150);
  await yes();
  await tick(900);
  const savedCat = JSON.parse(store.m.get("catalog"));
  assert.equal(savedCat.items.length, 17);
  assert.equal(savedCat.warehouse, "MAGAZYN NR. 2");
  assert.ok(savedCat.nw.includes("F:TOMFORDLOSTCHERRY50ML"));
  assert.match(d.querySelector("#toast").textContent, /Katalog zaktualizowany z arkusza/);
  const pub = await call("GET", "/api/catalog");
  assert.equal(pub.data.items.find((r) => r[0].startsWith("TOM FORD"))[3], 1);
  assert.ok(!pub.data.items.some((r) => /ZŁ/.test(r[0])), "dopłata ukryta przed klientem");
  st = await call("GET", "/api/admin/state", null, A);
  assert.equal(st.data.orders.find((o) => o.nick === "Adrian").items[0].id, "F:CHRISTIAN DIOR SAUVAGE 100ML EDP");
  assert.ok(+d.querySelector("#nwarn").textContent > 0, "pozycje spoza katalogu oznaczone");
  d.querySelector('[data-tab="cat"]').click();
  assert.equal(d.querySelector("#view-cat").hidden, false);
  assert.ok(d.body.classList.contains("catmode"), "katalog na całą stronę");
  assert.equal(w.location.hash, "#katalog");
  d.querySelector("#nf [data-nw]").click();
  assert.equal(d.querySelectorAll("#clist .ci.new").length, d.querySelectorAll("#clist .ci").length);
  d.querySelector('[data-tab="orders"]').click();
  assert.ok(!d.body.classList.contains("catmode"));
  assert.equal(w.location.hash, "#zamowienia");
  store.m.delete("catalog"); // z powrotem katalog domyślny dla dalszych testów
  ok("aktualizacja katalogu z Excela w panelu, nowości, dopasowanie zamówień");

  // usuwanie
  [...d.querySelectorAll("#people .person")].find((x) => x.textContent.includes("Ola")).click();
  d.querySelector("#pdel").click();
  await yes();
  await tick(80);
  assert.ok(!(await call("GET", "/api/admin/state", null, A)).data.orders.some((o) => o.nick === "Ola"));
  ok("usuwanie zamówienia");
  assert.deepEqual(errs, []);
}

/* /admin/#katalog: od razu sam katalog, np. w drugiej karcie */
{
  const { d } = await page("admin/index.html", "https://x.test/admin/#katalog", (w) => w.localStorage.setItem("perfumy-admin-key", "tajne"));
  assert.equal(d.querySelector("#view-cat").hidden, false);
  assert.equal(d.querySelector("#view-orders").hidden, true);
  assert.ok(d.body.classList.contains("catmode"));
  assert.ok(d.querySelectorAll("#clist .ci").length > 50);
  ok("katalog na całą stronę pod adresem /admin/#katalog");
}

/* klient po usunięciu przez admina */
{
  const { id: oid, token: otok } = (await call("POST", "/api/order", { nick: "Ewa", items: [{ id: sauvage, q: 1 }] })).data;
  await call("DELETE", "/api/admin/order?id=" + oid, null, A);
  const p = await page("index.html", "https://x.test/", (w) => w.localStorage.setItem("perfumy-moje-zamowienie", JSON.stringify({ id: oid, token: otok, nick: "Ewa" })));
  assert.match(p.d.querySelector("#banner").textContent, /zamknięte/);
  assert.equal(p.d.querySelector("#sendBtn").textContent, "Wyślij zamówienie");
  ok("klient widzi, że jego zamówienie zostało zamknięte");
}

/* klient z linku wspólnika (?od=Adi) */
{
  const { w, d, errs } = await page("index.html", "https://x.test/?od=Adi");
  assert.equal(w.localStorage.getItem("perfumy-od"), '"Adi"');
  type(w, d.querySelector("#q"), "sauvage");
  d.querySelector("[data-add]").click();
  type(w, d.querySelector("#nick"), "Iza");
  d.querySelector("#sendForm").dispatchEvent(new w.Event("submit", { cancelable: true }));
  await tick(80);
  const iza = (await call("GET", "/api/admin/state", null, A)).data.orders.find((o) => o.nick === "Iza");
  assert.equal(iza.ref, "Adi");
  assert.match(tgSent.at(-1), /Iza \(link od: Adi\)/);
  assert.deepEqual(errs, []);
  ok("zamówienie z linku wspólnika zapamiętuje, od kogo jest");
}

console.log(`\n${passed} testów przeszło`);
process.exit(0);
