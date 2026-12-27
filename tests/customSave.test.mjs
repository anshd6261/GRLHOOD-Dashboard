/**
 * Saving a Case Designer design, with Shopify, Dropbox and the file upload answered in this process.
 * Run with: node tests/customSave.test.mjs     (SAVE_FILE=<path> tests another copy of custom_case.js)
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
    await wait(D.api);
    if (q.includes('metafieldsSet')) {
        const m = v.m[0]; if (String(m.compareDigest) !== String(stamp)) return { metafieldsSet: { userErrors: [{ code: 'STALE', message: 'taken' }] } };
        stamp++; n = JSON.parse(m.value).n; return { metafieldsSet: { userErrors: [] } };
    }
    if (q.includes('sku_counter')) return { shop: { id: 's', metafield: { value: JSON.stringify({ n }), compareDigest: String(stamp) } } };
    if (q.includes('stagedUploadsCreate')) return { stagedUploadsCreate: { userErrors: [], stagedTargets: [{ url: 'up', resourceUrl: v.input[0].filename, parameters: [] }] } };
    if (q.includes('fileCreate')) { const f = v.files[0].filename; created++; files[f].at = Date.now(); return { fileCreate: { userErrors: [], files: [{ id: f }] } }; }
    const f = files[v.ids[0]], ok = Date.now() - f.at > D.ready;
    return { nodes: [ok ? { id: v.ids[0], url: 'https://cdn.shopify.com/' + v.ids[0], fileStatus: 'READY' } : { id: v.ids[0], fileStatus: 'PROCESSING' }] };
} });
fake('../src/dropbox.js', { getAccessToken: async () => { await wait(20); if (D.boxFails) throw new Error('dropbox is down'); return 't'; },
    uploadFile: async (t, p, b) => { await wait(D.box); box.push([p, b.length]); } });
axios.post = async (url, form) => {
    await wait(D.up); const b = form.getBuffer(), name = /filename="([^"]+)"/.exec(b.toString('latin1'))[1];
    const i = b.indexOf('\r\n\r\n', b.indexOf('filename=')) + 4, j = b.lastIndexOf('\r\n--'); files[name] = { buf: b.subarray(i, j) }; return { status: 204 };
};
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

const a = await save({ print: url('image/jpeg', jpg), preview: url('image/webp', pic) });
t('a normal save works', a.ok && a.sku === 'C1001' && a.left === 14 && !!a.dt, `${a.ms} ms`);
t('the print is a PNG with exactly the same pixels', (await sharp(stored(a.print)).metadata()).format === 'png' && Buffer.compare(await raw(stored(a.print)), await raw(jpg)) === 0);
t('the picture is kept as sent', Buffer.compare(stored(a.preview), pic) === 0);
t('names keep the number and the secret tail', /C1001_[A-Za-z0-9]{6,10}_PRINT\.png$/.test(a.print) && /C1001_[A-Za-z0-9]{6,10}_PREVIEW\.webp$/.test(a.preview));
t('she does not wait for Dropbox', a.ms < D.box, `${a.ms} ms, Dropbox takes ${D.box}`);
await Promise.all(tasks);
t('all three files still reach Dropbox', box.length === 3 && box.every(([p]) => /\/0 AUTOMATIC\/CUSTOM CASES\/.+\/C1001 - iPhone 17 Pro - Double Armoured\//.test(p)) && ['_PRINT.png', '_PREVIEW.webp', ' details.txt'].every((e) => box.some(([p]) => p.endsWith('C1001' + e))));

box = []; tasks = []; hasWait = false; const b = await save({ print: url('image/jpeg', jpg), preview: url('image/webp', pic) }); hasWait = true;
t('without waitUntil the save waits, so the copy is never lost', b.ok && box.length === 3 && !!b.dropbox, `${b.ms} ms`);
box = []; const o = await save({ print: url('image/jpeg', jpg), preview: url('image/webp', pic) }, { 'X-Pipeline-Key': 'owner-key' });
t('our own tools still get the Dropbox folder', o.ok && /CUSTOM CASES/.test(o.dropbox || '') && box.length === 3);

D.box = 30; for (const [w, p] of [['empty', ''], ['blank canvas', 'data:,'], ['absent', undefined]]) {
    const r = await save({ print: url('image/jpeg', jpg), preview: p }); const m = r.ok ? await sharp(stored(r.preview)).metadata() : {};
    t(`no picture (${w}): saved with one made from the print`, r.ok && m.format === 'webp' && m.width === 600, r.error || ''); }
const c = await save({ caseType: 'Silicone Clear Case', print: url('image/jpeg', jpg), printAlpha: url('image/png', alpha), preview: url('image/webp', pic) }), cm = c.ok ? await sharp(stored(c.print)).metadata() : {};
t('Clear Case keeps its transparency', cm.channels === 4 && (await raw(stored(c.print)))[3] === 128);
D.boxFails = true; const f = await save({ print: url('image/jpeg', jpg), preview: url('image/webp', pic) }); await Promise.all(tasks); D.boxFails = false;
t('Dropbox being down never stops a save', f.ok);
const before = n, made = created;
for (const [w, body] of [['no print', { preview: url('image/webp', pic) }], ['a WebP print', { print: url('image/webp', pic), preview: url('image/webp', pic) }], ['a text file', { print: url('image/jpeg', Buffer.from('this is not a picture at all')), preview: url('image/webp', pic) }], ['a picture that is not one', { print: url('image/jpeg', jpg), preview: url('image/webp', Buffer.from('this is not a picture at all')) }]]) {
    const r = await save(body); t(`refused as before: ${w}`, r.status === 400 && !r.ok, r.error); }
t('a refused save uses up no number and no file', n === before && created === made);
const many = await Promise.all(Array.from({ length: 4 }, () => save({ print: url('image/jpeg', jpg), preview: url('image/webp', pic) })));
t('four shoppers at once get four numbers', new Set(many.map((x) => x.sku)).size === 4 && many.every((x) => x.ok), many.map((x) => x.sku).join(' '));
let dt = [], last; for (let i = 0; i < 16; i++) { last = await save({ print: url('image/jpeg', jpg), preview: url('image/webp', pic), dt }); if (last.dt) dt = [last.dt]; }
t('the 15 design limit still holds', last.status === 429 && last.limit === true);
srv.close(); real(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
