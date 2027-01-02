/**
 * A number first, the design after it (/reserve, then /design?tok=), with Shopify and Dropbox answered in this process.
 * Run with: node tests/customReserve.test.mjs
 */
import { createRequire } from 'node:module';
import { AsyncLocalStorage } from 'node:async_hooks';
import path from 'node:path';
const require = createRequire(import.meta.url), here = path.dirname(new URL(import.meta.url).pathname);
Object.assign(process.env, { DROPBOX_REFRESH_TOKEN: 'x', DROPBOX_APP_KEY: 'x', DROPBOX_APP_SECRET: 'x', PIPELINE_KEY: 'owner-key' });
const express = require('express'), sharp = require('sharp'), axios = require('axios');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const D = { api: 60, up: 150, ready: 700, box: 2500, boxFails: false };
let n = 1000, stamp = 0, files = {}, box = [], created = 0;
const fake = (f, exports) => { const id = require.resolve(f); require.cache[id] = { id, filename: id, loaded: true, exports }; };
fake('../src/shopify.js', { graphqlRequest: async (q, v) => {
    await wait(D.api); if (D.shopDown) throw new Error('shopify is down');
    if (q.includes('metafieldsSet')) {
        const m = v.m[0]; if (String(m.compareDigest) !== String(stamp)) return { metafieldsSet: { userErrors: [{ code: 'STALE', message: 'taken' }] } };
        stamp++; n = JSON.parse(m.value).n; return { metafieldsSet: { userErrors: [] } };
    }
    if (q.includes('sku_counter')) return { shop: { id: 's', metafield: { value: JSON.stringify({ n }), compareDigest: String(stamp) } } };
    if (q.includes('stagedUploadsCreate')) return { stagedUploadsCreate: { userErrors: [], stagedTargets: [{ url: 'up', resourceUrl: v.input[0].filename, parameters: [] }] } };
    if (q.includes('fileCreate')) { let f = v.files[0].filename; created++; if (files[f].at) { const g = f.replace('.', '_uuid.'); files[g] = { ...files[f] }; f = g; } files[f].at = Date.now(); return { fileCreate: { userErrors: [], files: [{ id: f }] } }; }
    if (q.includes('files(first')) return { files: { nodes: Object.keys(files).filter((f) => f.startsWith(v.q.slice(9))).map((f) => ({ id: f, fileStatus: 'READY', url: 'https://cdn.shopify.com/' + f + '?v=1' })) } };
    const f = files[v.ids[0]], ok = Date.now() - f.at > D.ready;
    return { nodes: [ok ? { id: v.ids[0], url: 'https://cdn.shopify.com/' + v.ids[0], fileStatus: 'READY' } : { id: v.ids[0], fileStatus: 'PROCESSING' }] };
} });
fake('../src/dropbox.js', { getAccessToken: async () => { await wait(20); if (D.boxFails) throw new Error('dropbox is down'); return 't'; },
    uploadFile: async (t, p, b) => { await wait(D.box); box.push([p, b.length]); } });
axios.post = async (url, form) => {
    await wait(D.up); const b = form.getBuffer(), name = /filename="([^"]+)"/.exec(b.toString('latin1'))[1];
    const i = b.indexOf('\r\n\r\n', b.indexOf('filename=')) + 4, j = b.lastIndexOf('\r\n--'); files[name] = { ...files[name], buf: b.subarray(i, j) }; return { status: 204 };
};
const store = new Map(); let blobFails = false;
const quiet = () => {}; const real = console.log; console.warn = console.error = quiet;
const { mountCustomCase } = require(process.env.SAVE_FILE || path.join(here, '../src/custom_case.js'));

/* the live server: Vercel offers waitUntil inside each request */
const als = new AsyncLocalStorage(); let tasks = [], hasWait = true;
globalThis[Symbol.for('@vercel/request-context')] = { get: () => hasWait ? als.getStore() : undefined };
const app = express(); app.use((q, r, next) => als.run({ waitUntil: (p) => tasks.push(p) }, next)); app.use(express.json({ limit: '50mb' })); mountCustomCase(app);
const srv = app.listen(0); await new Promise((r) => srv.on('listening', r)); const base = 'http://127.0.0.1:' + srv.address().port + '/api/custom/design';

let ip = 1; const save = async (body, headers = {}) => { const t = Date.now(); console.log = quiet;
    const r = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.' + ip++, ...headers }, body: JSON.stringify({ model: 'iPhone 17 Pro', caseType: 'Double Armoured', ...body }) });
    const j = await r.json(); console.log = real; return { status: r.status, ms: Date.now() - t, ...j }; };
const url = (mime, b) => `data:${mime};base64,` + b.toString('base64');
const W = 500, H = 870, px = Buffer.alloc(W * H * 3); for (let i = 0; i < px.length; i++) px[i] = (i * 7 + (i >> 9)) & 255;
const jpg = await sharp(px, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 90 }).toBuffer();
const alpha = await sharp(Buffer.alloc(W * H, 128), { raw: { width: W, height: H, channels: 1 } }).png().toBuffer();
const pic = await sharp(jpg).resize(200).webp().toBuffer();
const stored = (u) => files[u.split('/').pop()].buf, raw = (b) => sharp(b).raw().toBuffer();
let bad = 0; const t = (name, ok, more = '') => { if (!ok) bad++; real((ok ? 'ok   ' : 'FAIL ') + name, more); };

import { gzipSync } from 'node:zlib';
const api = base.replace('/design', '');
const reserve = async (body) => { const s = Date.now(); console.log = quiet; const r = await fetch(api + '/reserve', { method: 'POST', headers: { 'Content-Type': 'text/plain', 'X-Forwarded-For': '10.1.0.1' }, body: JSON.stringify(body) }); const j = await r.json(); console.log = real; return { status: r.status, ms: Date.now() - s, ...j }; };
const send = async (r, body, gz = true) => { const s = Date.now(); console.log = quiet; const b = JSON.stringify({ model: 'iPhone 17 Pro', caseType: 'Double Armoured', ...body });
    const a = await fetch(base + '?tok=' + r.tok, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.2.0.' + ip++, ...(gz ? { 'Content-Encoding': 'gzip' } : {}) }, body: gz ? gzipSync(b) : b }); const j = await a.json(); console.log = real; return { status: a.status, ms: Date.now() - s, ...j }; };
const settle = async () => { while (tasks.length) await tasks.shift(); };
const good = { print: url('image/jpeg', jpg), preview: url('image/webp', pic) }, name = (u) => u.split('?')[0].split('/').pop();

const a = await reserve({});
t('a number comes at once, with the final addresses', a.ok && a.sku === 'C1001' && /\/C1001_\w{10}_PRINT\.png$/.test(a.print) && /\/C1001_\w{10}_PREVIEW\.webp$/.test(a.preview) && a.left === 14 && !!a.dt, `${a.ms} ms`);
let c = await send(a, good); await settle();
t('the design follows under that number', c.ok && c.sku === a.sku && name(c.print) === name(a.print) && name(c.preview) === name(a.preview), c.error || `${c.ms} ms`);
t('the print lies at exactly the promised address, same pixels', !!files[name(a.print)] && Buffer.compare(await raw(files[name(a.print)].buf), await raw(jpg)) === 0);
t('the picture too', !!files[name(a.preview)] && Buffer.compare(files[name(a.preview)].buf, pic) === 0);
t('Dropbox has its copy', box.length === 3);
let m = created; c = await send(a, good); await settle(); t('sent again because the answer got lost: nothing made twice', c.ok && c.sku === a.sku && created === m && box.length === 3);
const b = await reserve({ dt: [a.dt] }); t('the next number, one design less left', b.sku === 'C1002' && b.left === 13);
const two = await Promise.all([send(b, { ...good, rid: 'samerequest1234' }, false), send(b, { ...good, rid: 'samerequest1234' }, false)]); await settle();
t('sent twice at the same time: one good file', two.every((x) => x.ok) && !!files[name(b.print)]);
const d = await reserve({}); D.shopDown = true; c = await send(d, good); t('Shopify down: the phone hears it and keeps the design', !c.ok && (c.status === 400 || c.status >= 500), c.status + ' ' + c.error); D.shopDown = false;
c = await send(d, good); await settle(); t('... and the next try is through', c.ok && name(c.print) === name(d.print));
c = await send({ tok: a.tok.slice(0, -3) + 'abc' }, good); t('a forged number is refused', c.status === 422);
c = await send({ tok: 'x' }, good); t('nonsense is refused', c.status === 422);
const j1 = await reserve({}); await send(j1, { ...good, preview: url('image/jpeg', await sharp(pic).jpeg().toBuffer()) }); await settle();
t('a JPEG picture (older iPhones) still lies at its .webp address', !!files[name(j1.preview)] && (await sharp(files[name(j1.preview)].buf).metadata()).format === 'webp');
const j2 = await reserve({}); await send(j2, { print: good.print, preview: '' }); await settle(); t('no picture: one is made', !!files[name(j2.preview)]);
const cl = await reserve({}); await send(cl, { ...good, caseType: 'Silicone Clear Case', printAlpha: url('image/png', alpha) }); await settle();
t('Clear Case keeps its transparency', (await sharp(files[name(cl.print)].buf).metadata()).channels === 4);
const old = await save(good); await settle(); t('the old way still works', old.ok && /^C\d+$/.test(old.sku) && !!old.dt, old.error || '');
let dt; for (let i = 0; i < 15; i++) dt = (await reserve({ dt: dt ? [dt] : [] })).dt;
c = await reserve({ dt: [dt] }); t('the 15 design limit still holds', c.limit === true && !c.sku);
c = await send(d, { ...good, dt: [dt] }); t('... but a design that has its number always gets through', c.ok);
srv.close(); real(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
