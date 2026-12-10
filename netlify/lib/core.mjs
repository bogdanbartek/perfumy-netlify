// Logika API: zamówienia klientów, panel admina, katalog, powiadomienia Telegram.
// Dane w Netlify Blobs (jeden magazyn "perfumy"):
//   catalog        {warehouse, items:[[nazwa_z_hurtowni, płeć D/M/U/Z, tester 0/1, sospiro 0/1]], nw:[klucze nowych perfum], updatedAt}
//   settings       ustawienia panelu (domyślne stawki, dane do wysyłki, ceny hurtowni wf/wt/ws, koszt wysyłki ship,
//                  wspólnicy partners, ostatni wspólnik lastW, tryb dostawy dlv, czat Telegrama)
//   orders/<id>    zamówienie {id, token, nick, ref (od którego wspólnika link), items:[{id,n,raw,k,s,q}], source, createdAt, updatedAt}
//   meta/<id>      dane admina dla zamówienia {r:{flakon,tester,sospiro}, paid, pa (kwota zapłacona), c, w (wspólnik),
//                  o:{idPozycji: cena}, m:{idPozycji: ile sztuk nie przyszło}}

import { randomBytes, timingSafeEqual, createHash } from "node:crypto";

const MAX_ORDERS = 1000;
const MAX_LINES = 80;
const MAX_QTY = 50;
const ID_RE = /^[a-z0-9]{8,40}$/;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
const fail = (status, error) => json({ error }, status);

const clean = (s, max) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const newId = () => randomBytes(9).toString("hex");
const newToken = () => randomBytes(24).toString("base64url");
const sameSecret = (a, b) => {
  const x = createHash("sha256").update(String(a)).digest();
  const y = createHash("sha256").update(String(b)).digest();
  return timingSafeEqual(x, y);
};

/** Rozwija wiersz katalogu do pozycji. Musi zgadzać się z public/shared.js. */
export function expand(row) {
  const [raw, g, t, p] = row;
  const sm = String(raw).toUpperCase().match(/\+\s*(\d+)\s*Z[ŁL]/);
  const name = String(raw).replace(/\+\s*\d+\s*z[łl]/i, " ").replace(/\s+/g, " ").trim();
  const k = t ? "tester" : p ? "sospiro" : "flakon";
  return { id: (t ? "T:" : "F:") + name.toUpperCase(), raw: String(raw), name, g, t: !!t, k, s: sm ? +sm[1] : 0 };
}

async function readJSON(store, key) {
  try {
    return (await store.get(key, { type: "json" })) ?? null;
  } catch {
    return null;
  }
}

async function loadCatalog(ctx) {
  const c = await readJSON(ctx.store, "catalog");
  return c && Array.isArray(c.items) ? c : ctx.defaultCatalog;
}

// Zmienne z Netlify bywają wklejone ze spacją, w cudzysłowie albo razem z nazwą ("TELEGRAM_BOT_TOKEN=..."): czyścimy to
const unquote = (x) => x.trim().replace(/^["']+|["']+$/g, "").trim();
const envVal = (v, name) => unquote(unquote(String(v ?? "")).replace(new RegExp("^" + name + "\s*=\s*", "i"), ""));
const tgToken = (ctx) => envVal(ctx.env.TELEGRAM_BOT_TOKEN, "TELEGRAM_BOT_TOKEN").replace(/^bot(?=\d)/i, "").replace(/\s+/g, "");
const tgChatEnv = (ctx) => envVal(ctx.env.TELEGRAM_CHAT_ID, "TELEGRAM_CHAT_ID").replace(/\s+/g, "");

async function telegram(ctx, text) {
  const token = tgToken(ctx);
  if (!token) return { ok: false, reason: "no_token" };
  let chat = tgChatEnv(ctx);
  if (!chat) chat = (await readJSON(ctx.store, "settings"))?.tgChat;
  if (!chat) return { ok: false, reason: "no_chat" };
  try {
    const res = await ctx.fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text: text.slice(0, 4000), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(5000),
    });
    return { ok: res.ok, reason: res.ok ? null : "telegram_" + res.status };
  } catch {
    return { ok: false, reason: "network" };
  }
}

const itemLines = (items) => items.map((l) => `${l.q} x ${l.k === "tester" ? "TESTER " : ""}${l.n}`).join("\n");
const qtySum = (items) => items.reduce((a, l) => a + l.q, 0);

/** Zamienia listę [{id,q}] od klienta na pozycje z katalogu. Nieznane pozycje są pomijane. */
function resolveItems(input, catalog, previous = []) {
  if (!Array.isArray(input)) return null;
  const map = new Map(catalog.items.map(expand).map((i) => [i.id, i]));
  const prevMap = new Map(previous.map((l) => [l.id, l]));
  const out = new Map();
  for (const x of input.slice(0, MAX_LINES * 2)) {
    const id = String(x?.id ?? "");
    const q = Math.floor(Number(x?.q));
    if (!(q >= 1)) continue;
    const it = map.get(id);
    // pozycja, która zniknęła z katalogu, ale już była w zamówieniu, zostaje
    const base = it ? { id, n: it.name, raw: it.raw, k: it.k, s: it.s } : prevMap.get(id);
    if (!base) continue;
    const cur = out.get(id);
    out.set(id, { id: base.id, n: base.n, raw: base.raw, k: base.k, s: base.s, q: Math.min(MAX_QTY, (cur?.q || 0) + q) });
  }
  return [...out.values()].slice(0, MAX_LINES);
}

function publicOrder(o) {
  return { id: o.id, nick: o.nick, items: o.items.map((l) => ({ id: l.id, n: l.n, k: l.k, q: l.q })), updatedAt: o.updatedAt };
}

async function countOrders(store) {
  const { blobs } = await store.list({ prefix: "orders/" });
  return blobs.length;
}

/* ---------------- publiczne ---------------- */

/** Klucz tych samych perfum mimo drobnych zmian zapisu. Musi zgadzać się z matchKey() w public/shared.js. */
export const matchKey = (id) => String(id).slice(0, 2) + String(id).slice(2).toUpperCase().replace(/PREMIUM|PREMIU\b|\bLUX\b|PUSZKA/g, "").replace(/[^A-Z0-9&ĄĆĘŁŃÓŚŹŻ]/g, "");

async function getCatalogPublic(ctx) {
  const c = await loadCatalog(ctx);
  const nw = new Set(c.nw || []);
  // bez nazw z dopłatami: klient nie widzi cen ani dopłat; czwarte pole = nowość z ostatniej aktualizacji
  return json({ updatedAt: c.updatedAt || null, items: c.items.map((r) => { const i = expand(r); return [i.name, i.g, i.t ? 1 : 0, nw.has(matchKey(i.id)) ? 1 : 0]; }) });
}

async function getOrderPublic(ctx, url) {
  const id = url.searchParams.get("id") || "";
  const token = url.searchParams.get("token") || "";
  if (!ID_RE.test(id) || !token) return fail(404, "not_found");
  const o = await readJSON(ctx.store, "orders/" + id);
  if (!o || !o.token || !sameSecret(o.token, token)) return fail(404, "not_found");
  return json(publicOrder(o));
}

async function postOrderPublic(ctx, req) {
  let body;
  try { body = await req.json(); } catch { return fail(400, "bad_json"); }
  if (body?.website) return json({ ok: true }); // pułapka na boty
  const nick = clean(body?.nick, 40);
  if (!nick) return fail(400, "nick_required");
  const catalog = await loadCatalog(ctx);

  let existing = null;
  if (body.id) {
    if (!ID_RE.test(String(body.id))) return fail(404, "not_found");
    existing = await readJSON(ctx.store, "orders/" + body.id);
    if (!existing || !existing.token || !sameSecret(existing.token, String(body.token || ""))) return fail(404, "not_found");
  }
  const items = resolveItems(body.items, catalog, existing?.items);
  if (!items) return fail(400, "bad_items");
  if (!items.length) return fail(400, "empty");

  const now = new Date().toISOString();
  if (existing) {
    const before = existing;
    const o = { ...existing, nick, items, updatedAt: now };
    await ctx.store.setJSON("orders/" + o.id, o);
    const nickInfo = before.nick !== nick ? ` (wcześniej: ${before.nick})` : "";
    await telegram(ctx, `✏️ ${nick}${nickInfo} zmienił(a) zamówienie, teraz ${qtySum(items)} szt.:\n\n${itemLines(items)}`);
    return json({ id: o.id, token: o.token, order: publicOrder(o) });
  }

  if ((await countOrders(ctx.store)) >= MAX_ORDERS) return fail(429, "too_many_orders");
  const ref = clean(body.ref, 30);
  const o = { id: newId(), token: newToken(), nick, ...(ref ? { ref } : {}), items, source: "web", createdAt: now, updatedAt: now };
  await ctx.store.setJSON("orders/" + o.id, o);
  await telegram(ctx, `🆕 Nowe zamówienie: ${nick}${ref ? ` (link od: ${ref})` : ""}, ${qtySum(items)} szt.\n\n${itemLines(items)}`);
  return json({ id: o.id, token: o.token, order: publicOrder(o) });
}

async function deleteOrderPublic(ctx, req) {
  let body;
  try { body = await req.json(); } catch { return fail(400, "bad_json"); }
  const id = String(body?.id || "");
  if (!ID_RE.test(id)) return fail(404, "not_found");
  const o = await readJSON(ctx.store, "orders/" + id);
  if (!o || !o.token || !sameSecret(o.token, String(body.token || ""))) return fail(404, "not_found");
  await ctx.store.delete("orders/" + id);
  await ctx.store.delete("meta/" + id);
  await telegram(ctx, `❌ ${o.nick} anulował(a) zamówienie (${qtySum(o.items)} szt.)`);
  return json({ ok: true });
}

/* ---------------- admin ---------------- */

function isAdmin(ctx, req) {
  const pass = ctx.env.ADMIN_PASSWORD;
  if (!pass) return null;
  return sameSecret(req.headers.get("x-admin-key") || "", pass);
}

async function adminState(ctx) {
  const [catalog, settings, list] = await Promise.all([
    loadCatalog(ctx),
    readJSON(ctx.store, "settings"),
    ctx.store.list({ prefix: "orders/" }),
  ]);
  const orders = (
    await Promise.all(
      list.blobs.map(async ({ key }) => {
        const id = key.slice(7);
        const [o, meta] = await Promise.all([readJSON(ctx.store, key), readJSON(ctx.store, "meta/" + id)]);
        if (!o) return null;
        const { token, ...rest } = o;
        return { ...rest, meta: meta || null };
      })
    )
  ).filter(Boolean);
  orders.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  return json({
    catalog,
    settings: settings || {},
    orders,
    telegram: { token: !!tgToken(ctx), chat: !!(tgChatEnv(ctx) || settings?.tgChat) },
  });
}

async function adminPutOrder(ctx, req) {
  const b = await req.json().catch(() => null);
  if (!b) return fail(400, "bad_json");
  const id = String(b.id || "");
  if (!ID_RE.test(id)) return fail(400, "bad_id");
  const items = Array.isArray(b.items)
    ? b.items.slice(0, 200).map((l) => ({
        id: clean(l.id, 300), n: clean(l.n, 300), raw: clean(l.raw || l.n, 300),
        k: ["flakon", "tester", "sospiro"].includes(l.k) ? l.k : "flakon",
        s: Math.max(0, Number(l.s) || 0), q: Math.min(999, Math.max(1, Math.floor(Number(l.q)) || 1)),
      })).filter((l) => l.id)
    : [];
  const prev = await readJSON(ctx.store, "orders/" + id);
  if (!prev && (await countOrders(ctx.store)) >= MAX_ORDERS) return fail(429, "too_many_orders");
  const now = new Date().toISOString();
  const o = prev
    ? { ...prev, nick: clean(b.nick, 40) || prev.nick, items, updatedAt: now }
    : { id, token: newToken(), nick: clean(b.nick, 40) || "Bez imienia", items, source: "admin", createdAt: now, updatedAt: now };
  await ctx.store.setJSON("orders/" + id, o);
  return json({ ok: true, updatedAt: now });
}

async function adminPutMeta(ctx, req) {
  const b = await req.json().catch(() => null);
  if (!b || !ID_RE.test(String(b.id || ""))) return fail(400, "bad_id");
  const m = b.meta || {};
  const nums = (obj, f) => Object.fromEntries(Object.entries(obj && typeof obj === "object" ? obj : {}).slice(0, 300)
    .filter(([, v]) => v !== null && v !== "" && Number.isFinite(Number(v))).map(([k, v]) => [clean(k, 300), f(Number(v))]));
  const meta = {
    r: Object.fromEntries(["flakon", "tester", "sospiro"].map((k) => [k, clean(m.r?.[k], 12)])),
    paid: !!m.paid,
    pa: m.paid && m.pa != null && Number.isFinite(Number(m.pa)) ? Math.round(Number(m.pa) * 100) / 100 : null,
    c: Math.max(0, Math.floor(Number(m.c) || 0)),
    w: m.w == null || m.w === "" ? null : Math.min(19, Math.max(0, Math.floor(Number(m.w)) || 0)),
    o: nums(m.o, (v) => v),
    m: nums(m.m, (v) => Math.min(999, Math.max(0, Math.floor(v)))),
  };
  await ctx.store.setJSON("meta/" + b.id, meta);
  return json({ ok: true });
}

async function adminDeleteOrder(ctx, url) {
  const id = url.searchParams.get("id") || "";
  if (!ID_RE.test(id)) return fail(400, "bad_id");
  await ctx.store.delete("orders/" + id);
  await ctx.store.delete("meta/" + id);
  return json({ ok: true });
}

async function adminPutSettings(ctx, req) {
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object") return fail(400, "bad_json");
  const prev = (await readJSON(ctx.store, "settings")) || {};
  const s = {};
  for (const k of ["warehouse", "delivery", "locker", "name", "phone", "email", "street", "city", "wf", "wt", "ws", "ship"]) s[k] = clean(b[k], 200);
  s.rates = Object.fromEntries(["flakon", "tester", "sospiro"].map((k) => [k, clean(b.rates?.[k], 12)]));
  const partners = Array.isArray(b.partners) ? b.partners.map((x) => clean(x, 30)).filter(Boolean).slice(0, 20) : [];
  if (partners.length) s.partners = partners;
  s.lastW = Math.min(19, Math.max(0, Math.floor(Number(b.lastW)) || 0));
  s.dlv = !!b.dlv;
  s.tgChat = prev.tgChat || null; // ustawiane tylko przez "Połącz Telegram"
  await ctx.store.setJSON("settings", s);
  return json({ ok: true });
}

async function adminPutCatalog(ctx, req) {
  const b = await req.json().catch(() => null);
  if (!b || !Array.isArray(b.items) || b.items.length < 10 || b.items.length > 5000) return fail(400, "bad_catalog");
  const items = b.items
    .filter((r) => Array.isArray(r) && typeof r[0] === "string")
    .map((r) => [clean(r[0], 300), ["D", "M", "U", "Z"].includes(r[1]) ? r[1] : "U", r[2] ? 1 : 0, r[3] ? 1 : 0]);
  const nw = Array.isArray(b.nw) ? b.nw.slice(0, 5000).map((x) => clean(x, 300)).filter(Boolean) : [];
  const c = { warehouse: clean(b.warehouse, 80), items, nw, updatedAt: new Date().toISOString() };
  await ctx.store.setJSON("catalog", c);
  return json({ ok: true, count: items.length, updatedAt: c.updatedAt });
}

async function adminTelegramConnect(ctx) {
  const token = tgToken(ctx);
  if (!token) return fail(400, "no_token");
  let chat = tgChatEnv(ctx) || null;
  if (!chat) {
    let res, data;
    try {
      res = await ctx.fetch(`https://api.telegram.org/bot${token}/getUpdates?limit=100`, { signal: AbortSignal.timeout(6000) });
      data = await res.json().catch(() => null);
    } catch {
      return fail(502, "telegram_unreachable");
    }
    // błąd Telegrama to nie to samo co "brak wiadomości": mówimy, co naprawdę się stało
    if (!res.ok || !data?.ok) {
      if (res.status === 429) return json({ error: "telegram_rate_limited", retryAfter: data?.parameters?.retry_after ?? null }, 429);
      if (res.status === 401 || res.status === 404) return fail(400, "telegram_bad_token");
      if (res.status === 409) return fail(409, "telegram_webhook");
      return fail(502, "telegram_" + res.status);
    }
    const msgs = (data.result || []).map((u) => u.message || u.edited_message).filter((m) => m && m.chat?.type === "private");
    chat = msgs.length ? String(msgs[msgs.length - 1].chat.id) : null;
    if (!chat) return fail(404, "no_chat");
    const s = (await readJSON(ctx.store, "settings")) || {};
    await ctx.store.setJSON("settings", { ...s, tgChat: chat });
  }
  const r = await telegram(ctx, "✅ Powiadomienia o zamówieniach perfum są włączone.");
  if (r.ok) return json({ ok: true });
  if (r.reason === "telegram_401" || r.reason === "telegram_404") return fail(400, "telegram_bad_token");
  return fail(502, r.reason || "send_failed");
}

/* ---------------- router ---------------- */

export async function handle(req, ctx) {
  ctx = { fetch: globalThis.fetch, ...ctx };
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");
  const m = req.method;
  try {
    if (path === "/api/catalog" && m === "GET") return await getCatalogPublic(ctx);
    if (path === "/api/order") {
      if (m === "GET") return await getOrderPublic(ctx, url);
      if (m === "POST") return await postOrderPublic(ctx, req);
      if (m === "DELETE") return await deleteOrderPublic(ctx, req);
    }
    if (path.startsWith("/api/admin/")) {
      const ok = isAdmin(ctx, req);
      if (ok === null) return fail(503, "admin_password_not_set");
      if (!ok) return fail(401, "unauthorized");
      const r = path.slice(11);
      if (r === "check" && m === "POST") return json({ ok: true });
      if (r === "state" && m === "GET") return await adminState(ctx);
      if (r === "order" && m === "PUT") return await adminPutOrder(ctx, req);
      if (r === "order" && m === "DELETE") return await adminDeleteOrder(ctx, url);
      if (r === "meta" && m === "PUT") return await adminPutMeta(ctx, req);
      if (r === "settings" && m === "PUT") return await adminPutSettings(ctx, req);
      if (r === "catalog" && m === "PUT") return await adminPutCatalog(ctx, req);
      if (r === "telegram" && m === "POST") return await adminTelegramConnect(ctx);
    }
    return fail(404, "not_found");
  } catch (e) {
    console.error(e);
    return fail(500, "server_error");
  }
}
