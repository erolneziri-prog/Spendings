// Wallet tracker API. Cloudflare Worker -> Notion.
// Secrets: NOTION_TOKEN, APP_KEY. Vars: TX_DS, RULES_DS (Notion data source IDs).
import { match, suggestKey } from './match.js';

const NOTION = 'https://api.notion.com/v1';
const NOTION_VERSION = '2026-12-01';
const CATS = ['Lebensmittel', 'Pflege', 'Transport', 'Sonstiges'];
const TX_PROPS = ['Händler', 'Betrag', 'Kategorie', 'Pflege', 'Datum', 'Quelle', 'Regel', 'Gewollt'];
const RULE_PROPS = ['Muster', 'Kategorie', 'Beispiel'];

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type,X-App-Key', 'Access-Control-Max-Age': '86400' };
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json', ...cors } });

async function notion(env, method, path, body) {
  const r = await fetch(NOTION + path, {
    method,
    headers: { Authorization: `Bearer ${env.NOTION_TOKEN}`, 'Notion-Version': NOTION_VERSION, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const d = await r.json();
  if (!r.ok) throw Object.assign(new Error(d.message || 'Notion error'), { status: r.status });
  return d;
}
async function queryAll(env, ds, props, body = {}) {
  const qs = props.map(p => 'filter_properties[]=' + encodeURIComponent(p)).join('&');
  const out = []; let cursor;
  do {
    const d = await notion(env, 'POST', `/data_sources/${ds}/query?${qs}`, { ...body, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
    out.push(...d.results); cursor = d.has_more ? d.next_cursor : null;
  } while (cursor);
  return out;
}

const txt = p => (p?.title || p?.rich_text || []).map(t => t.plain_text).join('');
const sel = p => p?.select?.name || '';
function toTx(pg) {
  const p = pg.properties;
  return { id: pg.id, merchant: txt(p['Händler']), amount: p['Betrag']?.number || 0, cat: sel(p['Kategorie']), pflege: p['Pflege']?.number || 0, ts: p['Datum']?.date?.start || pg.created_time, src: sel(p['Quelle']), rule: txt(p['Regel']), gewollt: p['Gewollt']?.checkbox === true };
}
function toRule(pg) { const p = pg.properties; return { id: pg.id, key: txt(p['Muster']), category: sel(p['Kategorie']), example: txt(p['Beispiel']) }; }
function txProps(b) {
  const o = {};
  if (b.merchant !== undefined) o['Händler'] = { title: [{ text: { content: String(b.merchant).slice(0, 200) } }] };
  if (b.amount !== undefined) o['Betrag'] = { number: Math.round(Number(b.amount) * 100) / 100 };
  if (b.cat !== undefined) o['Kategorie'] = { select: CATS.includes(b.cat) ? { name: b.cat } : null };
  if (b.pflege !== undefined) o['Pflege'] = { number: Math.round(Number(b.pflege) * 100) / 100 };
  if (b.ts !== undefined) o['Datum'] = { date: { start: new Date(b.ts).toISOString() } };
  if (b.src !== undefined) o['Quelle'] = { select: { name: b.src } };
  if (b.rule !== undefined) o['Regel'] = { rich_text: [{ text: { content: b.rule } }] };
  if (b.gewollt !== undefined) o['Gewollt'] = { checkbox: b.gewollt === true };
  return o;
}
export function parseAmount(raw) {
  const m = String(raw ?? '').replace(/['’\u00a0\u202f ](?=\d{3}\b)/g, '').match(/\d[\d.,]*/);
  if (!m) return NaN;
  let s = m[0].replace(/[.,]$/, '');
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else s = s.replace(',', '.');
  return Math.abs(parseFloat(s));
}
const getRules = async env => (await queryAll(env, env.RULES_DS, RULE_PROPS)).map(toRule);

async function route(req, env) {
  const url = new URL(req.url);
  const [, a, id] = url.pathname.split('/');
  const m = req.method;
  const body = ['POST', 'PATCH', 'PUT'].includes(m) ? await req.json().catch(() => ({})) : {};

  if (a === 'tx' && m === 'POST') {
    const amount = parseAmount(body.amount);
    if (!(amount > 0)) return json({ error: 'amount' }, 400);
    const merchant = String(body.merchant || '').trim();
    const ts = body.date && !isNaN(new Date(body.date)) ? new Date(body.date).toISOString() : new Date().toISOString();
    // double-fire guard: same amount+merchant in the last 2 minutes
    const since = new Date(Date.now() - 120000).toISOString();
    const recent = (await queryAll(env, env.TX_DS, TX_PROPS, { filter: { and: [{ property: 'Betrag', number: { equals: amount } }, { timestamp: 'created_time', created_time: { on_or_after: since } }] } })).map(toTx);
    const dup = recent.find(t => t.merchant === merchant);
    if (dup) return json({ ...dup, duplicate: true });
    const r = match(merchant, await getRules(env));
    const pg = await notion(env, 'POST', '/pages', { parent: { type: 'data_source_id', data_source_id: env.TX_DS }, properties: txProps({ merchant, amount, ts, cat: r ? r.category : '', pflege: 0, src: body.src || 'shortcut', rule: r ? r.key : '' }) });
    return json({ ...toTx(pg), suggestKey: r ? r.key : suggestKey(merchant) }, 201);
  }
  if (a === 'tx' && m === 'GET' && id) return json(toTx(await notion(env, 'GET', `/pages/${id}`)));
  if (a === 'tx' && m === 'GET') {
    const from = url.searchParams.get('from');
    const filter = from ? { filter: { property: 'Datum', date: { on_or_after: from } } } : {};
    return json((await queryAll(env, env.TX_DS, TX_PROPS, { ...filter, sorts: [{ property: 'Datum', direction: 'descending' }] })).map(toTx));
  }
  if (a === 'tx' && m === 'PATCH' && id) return json(toTx(await notion(env, 'PATCH', `/pages/${id}`, { properties: txProps(body) })));
  if (a === 'tx' && m === 'DELETE' && id) { await notion(env, 'PATCH', `/pages/${id}`, { in_trash: true }); return json({ ok: true }); }

  if (a === 'rules' && m === 'GET') return json(await getRules(env));
  if (a === 'rules' && m === 'PUT') {
    const key = String(body.key || '').trim().toLowerCase();
    if (!key || !CATS.includes(body.category)) return json({ error: 'rule' }, 400);
    const props = { 'Muster': { title: [{ text: { content: key } }] }, 'Kategorie': { select: { name: body.category } }, 'Beispiel': { rich_text: [{ text: { content: String(body.example || '').slice(0, 200) } }] } };
    const existing = (await getRules(env)).find(r => r.key === key);
    const pg = existing ? await notion(env, 'PATCH', `/pages/${existing.id}`, { properties: props })
      : await notion(env, 'POST', '/pages', { parent: { type: 'data_source_id', data_source_id: env.RULES_DS }, properties: props });
    return json(toRule(pg));
  }
  if (a === 'rules' && m === 'DELETE' && id) { await notion(env, 'PATCH', `/pages/${id}`, { in_trash: true }); return json({ ok: true }); }
  if (a === 'match' && m === 'GET') { const r = match(url.searchParams.get('merchant'), await getRules(env)); return json({ rule: r, suggestKey: suggestKey(url.searchParams.get('merchant')) }); }
  return json({ error: 'not found' }, 404);
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (!env.APP_KEY || req.headers.get('X-App-Key') !== env.APP_KEY) return json({ error: 'unauthorized' }, 401);
    try { return await route(req, env); }
    catch (e) { return json({ error: e.message }, e.status || 500); }
  }
};
